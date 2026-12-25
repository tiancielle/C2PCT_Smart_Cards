# shellcheck shell=bash
# Shared helpers for deploy.sh, backup.sh and restore.sh (sourced, not run).
# Everything runs from APP_DIR, the folder that holds docker-compose.prod.yml,
# Caddyfile and .env on the server (default /opt/c2pct, see setup-server.sh).

APP_DIR="${APP_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
ENV_FILE="$APP_DIR/.env"
COMPOSE_FILE="$APP_DIR/docker-compose.prod.yml"

log()  { printf '%s [%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "${0##*/}" "$*"; }
die()  { log "ERROR: $*" >&2; exit 1; }

# docker-compose.prod.yml requires TAG: use the caller's TAG, else the one in .env,
# else a placeholder (enough for ps / exec / logs / stop, which pull nothing).
compose() {
  local tag="${TAG:-$(env_get TAG)}"
  TAG="${tag:-none}" docker compose --project-directory "$APP_DIR" -f "$COMPOSE_FILE" "$@"
}

# Value of KEY in .env (last occurrence, surrounding quotes removed); empty if absent.
# .env is never sourced: a password with $ or spaces must not be run as shell code.
env_get() {
  local line
  line="$(grep -E "^[[:space:]]*$1=" "$ENV_FILE" 2>/dev/null | tail -n 1)" || true
  line="${line#*=}"
  line="${line%$'\r'}"
  if [[ ${#line} -ge 2 && ( ${line:0:1} == '"' && ${line: -1} == '"' || ${line:0:1} == "'" && ${line: -1} == "'" ) ]]; then
    line="${line:1:${#line}-2}"
  fi
  printf '%s' "$line"
}

# Set KEY=VALUE in .env (replace the line, or append it).
env_set() {
  local key="$1" value="$2" tmp
  tmp="$(mktemp "$APP_DIR/.env.XXXXXX")"
  if grep -qE "^[[:space:]]*$key=" "$ENV_FILE"; then
    awk -v k="$key" -v v="$value" 'BEGIN{re="^[[:space:]]*" k "="} $0 ~ re {print k "=" v; next} {print}' "$ENV_FILE" > "$tmp"
  else
    cat "$ENV_FILE" > "$tmp"
    printf '%s=%s\n' "$key" "$value" >> "$tmp"
  fi
  chmod --reference="$ENV_FILE" "$tmp" 2>/dev/null || chmod 600 "$tmp"
  mv "$tmp" "$ENV_FILE"
}

require_env_file() {
  [[ -f "$ENV_FILE" ]] || die "$ENV_FILE not found (copy .env.example and fill it in)"
  [[ -f "$COMPOSE_FILE" ]] || die "$COMPOSE_FILE not found"
}

db_running() { [[ -n "$(compose ps --status running -q db 2>/dev/null)" ]]; }

# psql / pg_dump run inside the db container, with its own POSTGRES_* variables.
# Callers pass single-quoted scripts on purpose: $POSTGRES_* must expand in the
# container, not here (hence the SC2016 exceptions below).
db_sh() { compose exec -T db sh -c "$1"; }

# Current Alembic revision, empty if the table does not exist yet
db_revision() {
  # shellcheck disable=SC2016
  db_sh 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT version_num FROM alembic_version" 2>/dev/null' | tr -d '[:space:]' || true
}

# Custom-format dump of the whole database on stdout
# shellcheck disable=SC2016
db_dump() { db_sh 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner'; }

# Replace the whole database with the dump read on stdin.
# backend and worker must be stopped first (no open connections).
db_replace_from_dump() {
  # shellcheck disable=SC2016
  db_sh 'set -e
    dropdb -U "$POSTGRES_USER" --if-exists --force "$POSTGRES_DB"
    createdb -U "$POSTGRES_USER" "$POSTGRES_DB"
    pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --exit-on-error'
}

# Run an AWS CLI command in a container (nothing to install on the server).
# Works with any S3-compatible storage (S3_ENDPOINT). Files go through stdin/stdout.
s3() {
  # Keys are exported, then passed by name (-e NAME): they never appear in `ps`
  (
    export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_DEFAULT_REGION
    AWS_ACCESS_KEY_ID="$(env_get S3_ACCESS_KEY_ID)"
    AWS_SECRET_ACCESS_KEY="$(env_get S3_SECRET_ACCESS_KEY)"
    AWS_DEFAULT_REGION="$(env_get S3_REGION)"
    docker run --rm -i \
      -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY -e AWS_DEFAULT_REGION \
      -e AWS_REQUEST_CHECKSUM_CALCULATION=when_required \
      -e AWS_RESPONSE_CHECKSUM_VALIDATION=when_required \
      ${S3_DOCKER_NETWORK:+--network "$S3_DOCKER_NETWORK"} \
      "${AWS_CLI_IMAGE:-amazon/aws-cli:2.22.35}" \
      --endpoint-url "$(env_get S3_ENDPOINT)" "$@"
  )
}
