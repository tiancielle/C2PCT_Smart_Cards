#!/usr/bin/env bash
# Daily encrypted database backup to S3-compatible storage, with rotation.
#
#   deploy/backup.sh            (cron, every night: see setup-server.sh)
#
# 1. pg_dump (custom format) of the db container, streamed into `age`: the dump is
#    encrypted for BACKUP_AGE_RECIPIENT (a public key, "age1..."). It never touches
#    the disk unencrypted. The matching private key is NOT on the server: the team
#    keeps it offline; it is only needed to restore (deploy/restore.sh).
# 2. Upload to s3://S3_BUCKET/BACKUP_S3_PREFIX/daily/  every day,
#                                          weekly/  on Sundays,
#                                          monthly/ on the 1st of the month.
# 3. Rotation: keep the newest BACKUP_KEEP_DAILY (7), BACKUP_KEEP_WEEKLY (4)
#    and BACKUP_KEEP_MONTHLY (3) files of each folder; older ones are deleted.
#
# Settings come from .env: S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID,
# S3_SECRET_ACCESS_KEY, S3_REGION, BACKUP_AGE_RECIPIENT, optional BACKUP_S3_PREFIX
# and BACKUP_KEEP_*. Needs `age` on the server (setup-server.sh installs it);
# the S3 client runs in a container (amazon/aws-cli).
set -Eeuo pipefail

# shellcheck source=deploy/common.sh
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
require_env_file
cd "$APP_DIR"

BUCKET="$(env_get S3_BUCKET)"
RECIPIENT="$(env_get BACKUP_AGE_RECIPIENT)"
PREFIX="$(env_get BACKUP_S3_PREFIX)"; PREFIX="${PREFIX:-c2pct}"; PREFIX="${PREFIX%/}"
KEEP_DAILY="$(env_get BACKUP_KEEP_DAILY)";     KEEP_DAILY="${KEEP_DAILY:-7}"
KEEP_WEEKLY="$(env_get BACKUP_KEEP_WEEKLY)";   KEEP_WEEKLY="${KEEP_WEEKLY:-4}"
KEEP_MONTHLY="$(env_get BACKUP_KEEP_MONTHLY)"; KEEP_MONTHLY="${KEEP_MONTHLY:-3}"
# For tests only: pretend today is another day (YYYY-MM-DD)
TODAY="${BACKUP_DATE:-$(date -u +%Y-%m-%d)}"

[[ -n "$BUCKET" ]] || die "S3_BUCKET is empty in .env"
[[ -n "$(env_get S3_ENDPOINT)" ]] || die "S3_ENDPOINT is empty in .env"
[[ "$RECIPIENT" == age1* ]] || die "BACKUP_AGE_RECIPIENT must be an age public key (age1...)"
command -v age >/dev/null || die "age is not installed (apt install age)"
db_running || die "the db container is not running"

STAMP="$(date -u -d "$TODAY" +%Y%m%d)T$(date -u +%H%M%SZ)"
NAME="c2pct-db-$STAMP.dump.age"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

log "Dumping and encrypting the database"
db_dump | age --encrypt --recipient "$RECIPIENT" > "$WORK/$NAME"
SIZE="$(stat -c %s "$WORK/$NAME")"
(( SIZE > 100 )) || die "backup is suspiciously small ($SIZE bytes)"
log "Encrypted dump: $NAME ($SIZE bytes)"

folders=(daily)
[[ "$(date -u -d "$TODAY" +%u)" == 7 ]] && folders+=(weekly)
[[ "$(date -u -d "$TODAY" +%d)" == 01 ]] && folders+=(monthly)

for folder in "${folders[@]}"; do
  key="$PREFIX/$folder/$NAME"
  log "Upload s3://$BUCKET/$key"
  s3 s3 cp - "s3://$BUCKET/$key" --only-show-errors < "$WORK/$NAME"
done

# Keep the newest N objects of a folder. Names sort by date (c2pct-db-YYYYmmddTHHMMSSZ).
rotate() {
  local folder="$1" keep="$2" keys
  keys="$(s3 s3api list-objects-v2 --bucket "$BUCKET" --prefix "$PREFIX/$folder/" \
            --query 'Contents[].Key' --output text < /dev/null)"
  [[ -z "$keys" || "$keys" == "None" ]] && return 0
  tr '\t' '\n' <<< "$keys" | { grep -E '/c2pct-db-[0-9]{8}T[0-9]{6}Z\.dump\.age$' || true; } | sort -r \
    | tail -n +"$((keep + 1))" | while read -r old; do
        log "Rotation: delete s3://$BUCKET/$old"
        s3 s3 rm "s3://$BUCKET/$old" --only-show-errors < /dev/null  # keep the loop's stdin
      done
}
rotate daily   "$KEEP_DAILY"
rotate weekly  "$KEEP_WEEKLY"
rotate monthly "$KEEP_MONTHLY"

log "Backup done: ${folders[*]}"
