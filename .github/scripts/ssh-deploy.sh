#!/usr/bin/env bash
# The remote commands below are built here, on the runner, on purpose (APP_DIR,
# TAG, GITHUB_ACTOR are runner values; TAG is a checked 40-hex SHA).
# shellcheck disable=SC2029
# Deploy workflow: copy the stack files to APP_DIR on the server, then run
# deploy/deploy.sh there (backup, pull, up -d, health check, rollback).
# The registry token goes through stdin, never on a command line.
set -euo pipefail

: "${TAG:?}" "${DEPLOY_USER:?secret DEPLOY_USER is not set in this environment}" "${APP_DIR:?}"
target="$DEPLOY_USER@deploy-target"

# .env stays on the server and is never copied or overwritten
ssh "$target" "mkdir -p '$APP_DIR/deploy'"
scp -q docker-compose.prod.yml Caddyfile "$target:$APP_DIR/"
scp -q deploy/common.sh deploy/deploy.sh deploy/backup.sh deploy/restore.sh deploy/setup-server.sh \
  "$target:$APP_DIR/deploy/"
ssh "$target" "chmod 755 '$APP_DIR'/deploy/*.sh"

printf '%s' "${REGISTRY_TOKEN:-}" | ssh "$target" \
  "'$APP_DIR/deploy/deploy.sh' '$TAG' --registry-user '$GITHUB_ACTOR'"
