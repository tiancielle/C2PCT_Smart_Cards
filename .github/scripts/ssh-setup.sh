#!/usr/bin/env bash
# Deploy workflow: SSH key and known_hosts for DEPLOY_HOST (values from environment secrets).
set -euo pipefail

: "${DEPLOY_HOST:?secret DEPLOY_HOST is not set in this environment}"
: "${DEPLOY_SSH_KEY:?secret DEPLOY_SSH_KEY is not set in this environment}"

install -m 700 -d ~/.ssh
printf '%s\n' "$DEPLOY_SSH_KEY" > ~/.ssh/deploy_key
chmod 600 ~/.ssh/deploy_key

if [[ -n "${DEPLOY_KNOWN_HOSTS:-}" ]]; then
  printf '%s\n' "$DEPLOY_KNOWN_HOSTS" > ~/.ssh/known_hosts
else
  echo "::warning::DEPLOY_KNOWN_HOSTS is not set: trusting the host key on first use (ssh-keyscan)"
  # One key type = one connection (see the ufw note below)
  ssh-keyscan -T 15 -t ed25519 "$DEPLOY_HOST" > ~/.ssh/known_hosts 2>/dev/null
  [[ -s ~/.ssh/known_hosts ]] || { echo "::error::cannot reach $DEPLOY_HOST on port 22"; exit 1; }
fi
chmod 600 ~/.ssh/known_hosts

# The server's firewall (setup-server.sh: ufw limit 22/tcp) blocks an IP that opens
# 6 SSH connections within 30 s. ssh-deploy.sh runs several ssh/scp commands, so
# they all share ONE connection (ControlMaster), kept open for 10 minutes.
cat > ~/.ssh/config <<CONF
Host deploy-target
  HostName $DEPLOY_HOST
  IdentityFile ~/.ssh/deploy_key
  IdentitiesOnly yes
  BatchMode yes
  StrictHostKeyChecking yes
  ServerAliveInterval 30
  ControlMaster auto
  ControlPath ~/.ssh/cm-%C
  ControlPersist 10m
CONF
chmod 600 ~/.ssh/config
