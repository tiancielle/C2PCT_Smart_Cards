#!/usr/bin/env bash
# Restore the database from a backup. REPLACES the whole current database.
#
#   deploy/restore.sh --list                         list the backups on S3
#   deploy/restore.sh <s3 key> --identity KEYFILE    an encrypted backup from S3
#                     e.g. c2pct/daily/c2pct-db-20261214T031500Z.dump.age
#   deploy/restore.sh <file.dump.age> --identity KEYFILE   an encrypted file on disk
#   deploy/restore.sh <file.dump>                    a plain dump on disk (backups/predeploy-*)
#   add --yes to skip the confirmation question
#
# KEYFILE is the age private key ("AGE-SECRET-KEY-1..."), kept offline by the team.
# Copy it to the server only for the restore, and delete it afterwards
# (e.g. scp it to /dev/shm, which is in memory, then `shred -u`).
#
# Steps: backend and worker are stopped, the database is dropped and recreated,
# the dump is loaded, then the whole stack is started again; at startup the backend
# runs `alembic upgrade head`, which brings an older dump up to the current schema.
set -Eeuo pipefail

# shellcheck source=deploy/common.sh
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
require_env_file
cd "$APP_DIR"

BUCKET="$(env_get S3_BUCKET)"
PREFIX="$(env_get BACKUP_S3_PREFIX)"; PREFIX="${PREFIX:-c2pct}"; PREFIX="${PREFIX%/}"

usage() { sed -n '2,9p' "$0" >&2; exit 2; }

SOURCE="${1:-}"
[[ -n "$SOURCE" ]] || usage
shift
IDENTITY=""
ASSUME_YES=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --identity) IDENTITY="${2:-}"; shift 2 ;;
    --yes) ASSUME_YES=1; shift ;;
    *) usage ;;
  esac
done

if [[ "$SOURCE" == "--list" ]]; then
  s3 s3 ls --recursive "s3://$BUCKET/$PREFIX/" < /dev/null
  exit 0
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
chmod 700 "$WORK"

# ── Get the dump ─────────────────────────────────────────────────────────────
if [[ -f "$SOURCE" ]]; then
  FILE="$SOURCE"
else
  log "Downloading s3://$BUCKET/$SOURCE"
  FILE="$WORK/${SOURCE##*/}"
  s3 s3 cp "s3://$BUCKET/$SOURCE" - --only-show-errors < /dev/null > "$FILE" \
    || die "download failed (list the backups with: deploy/restore.sh --list)"
fi

if [[ "$FILE" == *.age ]]; then
  [[ -n "$IDENTITY" && -f "$IDENTITY" ]] || die "encrypted backup: give the private key with --identity KEYFILE"
  command -v age >/dev/null || die "age is not installed (apt install age)"
  log "Decrypting"
  age --decrypt --identity "$IDENTITY" --output "$WORK/restore.dump" "$FILE"
  FILE="$WORK/restore.dump"
fi

# A custom-format pg_dump starts with "PGDMP"
[[ "$(head -c 5 "$FILE")" == "PGDMP" ]] || die "$FILE is not a pg_dump custom-format file"

# ── Confirm ──────────────────────────────────────────────────────────────────
if (( ! ASSUME_YES )); then
  printf 'This REPLACES the whole database with %s.\nType "restore" to continue: ' "$SOURCE"
  read -r answer
  [[ "$answer" == "restore" ]] || die "cancelled"
fi

# ── Restore ──────────────────────────────────────────────────────────────────
db_running || compose up -d db
for _ in $(seq 1 30); do
  # $POSTGRES_USER expands in the db container, not here
  # shellcheck disable=SC2016
  db_sh 'pg_isready -U "$POSTGRES_USER" -d postgres' >/dev/null 2>&1 && break
  sleep 2
done

log "Stopping backend and worker"
compose stop backend worker

log "Replacing the database"
db_replace_from_dump < "$FILE"
log "Database restored (schema revision: $(db_revision))"

log "Starting the stack (the backend applies any newer migrations)"
compose up -d
log "Done. Check: docker compose -f docker-compose.prod.yml ps"
