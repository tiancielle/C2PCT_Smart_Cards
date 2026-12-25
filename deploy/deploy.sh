#!/usr/bin/env bash
# Deploy one image tag (commit SHA) on this server, with an automatic rollback.
#
#   deploy/deploy.sh <TAG>                      images already public, or registry login done
#   deploy/deploy.sh <TAG> --registry-user USER  registry password/token read on stdin
#
# Called over SSH by .github/workflows/deploy.yml; can be run by hand (README_DEPLOIEMENT.md).
#
#   1. pg_dump of the database into backups/ (kept: the last PREDEPLOY_KEEP)
#   2. docker compose pull + up -d with TAG=<new tag>
#   3. health check for HEALTH_TIMEOUT seconds (60): backend /health and the frontend
#   4. success: TAG=<new tag> is written to .env
#      failure: back to the previous TAG; if the new version had already changed the
#      database schema (Alembic revision), the database is first put back from the
#      dump of step 1, since the old code cannot start on a newer schema.
set -Eeuo pipefail

# shellcheck source=deploy/common.sh
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-60}"
PREDEPLOY_KEEP="${PREDEPLOY_KEEP:-10}"
BACKUP_DIR="$APP_DIR/backups"

usage() { sed -n '2,7p' "$0" >&2; exit 2; }

NEW_TAG="${1:-}"
[[ -n "$NEW_TAG" ]] || usage
shift
REGISTRY_USER=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --registry-user) REGISTRY_USER="${2:-}"; shift 2 ;;
    *) usage ;;
  esac
done
[[ "$NEW_TAG" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]] || die "invalid tag: $NEW_TAG"

require_env_file
cd "$APP_DIR"

PREV_TAG="$(env_get TAG)"
REGISTRY="$(env_get IMAGE_REGISTRY)"; REGISTRY="${REGISTRY:-ghcr.io}"
log "Deploying $NEW_TAG (current: ${PREV_TAG:-none})"

if [[ -n "$REGISTRY_USER" ]]; then
  docker login "$REGISTRY" -u "$REGISTRY_USER" --password-stdin >/dev/null
  trap 'docker logout "$REGISTRY" >/dev/null 2>&1 || true' EXIT
fi

# ── 1. Backup ────────────────────────────────────────────────────────────────
DUMP=""
PREV_REV=""
if db_running; then
  mkdir -p "$BACKUP_DIR"
  chmod 700 "$BACKUP_DIR"
  DUMP="$BACKUP_DIR/predeploy-$(date -u +%Y%m%dT%H%M%SZ)-${PREV_TAG:-none}.dump"
  log "Backup: $DUMP"
  (umask 077; db_dump > "$DUMP") || { rm -f "$DUMP"; die "pg_dump failed, nothing was changed"; }
  PREV_REV="$(db_revision)"
  log "Database schema revision before deploy: ${PREV_REV:-none}"
  # Keep the newest PREDEPLOY_KEEP dumps
  # Names start with the UTC date, so name order is date order
  find "$BACKUP_DIR" -maxdepth 1 -name 'predeploy-*.dump' | sort -r \
    | tail -n +"$((PREDEPLOY_KEEP + 1))" | xargs -r rm -f
else
  log "Database not running yet (first deploy?): no backup"
fi

# ── 2. Pull, then start the new version ──────────────────────────────────────
log "Pulling images"
TAG="$NEW_TAG" compose pull --quiet || die "pull failed for $NEW_TAG, nothing was changed"

log "Starting $NEW_TAG"
# Not fatal: if the new backend never gets healthy, up -d itself fails (the worker
# waits for it); the health check below then decides, and rolls back.
TAG="$NEW_TAG" compose up -d --remove-orphans || log "WARNING: docker compose up reported an error"
# The Caddyfile is a mounted file: a new version needs a reload (an invalid one is refused,
# Caddy then keeps serving with the previous configuration)
TAG="$NEW_TAG" compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 \
  || log "WARNING: Caddy did not reload the Caddyfile (check: docker compose -f docker-compose.prod.yml logs caddy)"

# ── 3. Health check ──────────────────────────────────────────────────────────
healthy() {
  compose exec -T backend python -c \
    "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=3)" \
    >/dev/null 2>&1 \
  && compose exec -T frontend wget -q -O /dev/null -T 3 http://127.0.0.1:3000/ >/dev/null 2>&1
}

wait_healthy() {
  local deadline=$((SECONDS + HEALTH_TIMEOUT))
  while (( SECONDS < deadline )); do
    if healthy; then return 0; fi
    sleep 3
  done
  return 1
}

if wait_healthy; then
  env_set TAG "$NEW_TAG"
  log "Deploy OK: $NEW_TAG is live"
  # Unused images older than a week; a rollback can still pull an older tag
  docker image prune -af --filter "until=168h" >/dev/null 2>&1 || true
  exit 0
fi

# ── 4. Rollback ──────────────────────────────────────────────────────────────
log "Health check failed after ${HEALTH_TIMEOUT}s. Last logs:"
compose logs --tail 40 backend frontend >&2 || true

[[ -n "$PREV_TAG" && "$PREV_TAG" != "$NEW_TAG" ]] || die "no previous version to roll back to"

NEW_REV="$(db_revision)"
if [[ -n "$DUMP" && "$NEW_REV" != "$PREV_REV" ]]; then
  log "Schema changed ($PREV_REV -> $NEW_REV): restoring the database from $DUMP"
  compose stop backend worker
  db_replace_from_dump < "$DUMP" || die "database restore failed; restore by hand: deploy/restore.sh $DUMP"
fi

log "Rolling back to $PREV_TAG"
TAG="$PREV_TAG" compose up -d --remove-orphans || log "WARNING: docker compose up reported an error"
if wait_healthy; then
  log "Rolled back to $PREV_TAG. The deploy of $NEW_TAG FAILED."
else
  log "Rollback to $PREV_TAG is not healthy either: check 'docker compose -f docker-compose.prod.yml logs'"
fi
exit 1
