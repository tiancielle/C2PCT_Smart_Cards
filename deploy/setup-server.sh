#!/usr/bin/env bash
# One-time preparation of a fresh server (Debian 12, Ubuntu 22.04 or 24.04), as root:
#
#   bash setup-server.sh
#
# The new user gets the SSH keys already on the server (the key you gave the hosting
# provider, for root or for the user you ran sudo from). To give another key instead:
#   DEPLOY_PUBKEY="ssh-ed25519 AAAA... name" bash setup-server.sh
#
# Optional: DEPLOY_USER (default "deploy"), APP_DIR (default /opt/c2pct),
#           BACKUP_TIME (cron "minute hour", default "15 3" = 03:15 UTC).
#
# What it does (it can be run again safely):
#   - non-root user DEPLOY_USER, in the docker and sudo groups, SSH key login only
#   - SSH: no root login, no passwords (checked before reloading sshd)
#   - firewall ufw: only 22, 80, 443 (tcp, and udp 443 for HTTP/3) are open
#   - fail2ban on SSH
#   - unattended-upgrades (automatic security updates)
#   - Docker Engine + compose plugin (official repository), log rotation
#   - age (backup encryption), APP_DIR owned by DEPLOY_USER, nightly backup cron
#
# Keep your current SSH session open until you have logged in again as DEPLOY_USER
# in a second terminal.
set -Eeuo pipefail

DEPLOY_USER="${DEPLOY_USER:-deploy}"
APP_DIR="${APP_DIR:-/opt/c2pct}"
BACKUP_TIME="${BACKUP_TIME:-15 3}"

log() { printf '\n==> %s\n' "$*"; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "run as root"
[[ -r /etc/os-release ]] || die "unknown system"
# shellcheck source=/dev/null
. /etc/os-release
[[ "$ID" == debian || "$ID" == ubuntu ]] || die "only Debian and Ubuntu are supported (found $ID)"
[[ "$DEPLOY_USER" =~ ^[a-z_][a-z0-9_-]{0,31}$ ]] || die "invalid DEPLOY_USER"

export DEBIAN_FRONTEND=noninteractive

# ── Packages ─────────────────────────────────────────────────────────────────
log "System update and base packages"
apt-get update -q
apt-get upgrade -yq
apt-get install -yq ca-certificates curl gnupg sudo ufw fail2ban python3-systemd \
  unattended-upgrades apt-listchanges age cron

# ── User ─────────────────────────────────────────────────────────────────────
log "User $DEPLOY_USER"
if ! id "$DEPLOY_USER" >/dev/null 2>&1; then
  adduser --disabled-password --gecos "" "$DEPLOY_USER"
fi
usermod -aG sudo "$DEPLOY_USER"

home="$(getent passwd "$DEPLOY_USER" | cut -d: -f6)"
install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$home/.ssh"
keys="$home/.ssh/authorized_keys"
touch "$keys"
if [[ -n "${DEPLOY_PUBKEY:-}" ]]; then
  grep -qxF "$DEPLOY_PUBKEY" "$keys" || printf '%s\n' "$DEPLOY_PUBKEY" >> "$keys"
else
  # No key given: reuse the keys the hosting provider installed, for root or for
  # the user who ran `sudo` (e.g. "debian" or "ubuntu"). Lines with options are skipped.
  sources=(/root/.ssh/authorized_keys)
  if [[ -n "${SUDO_USER:-}" && "$SUDO_USER" != root ]]; then
    sources+=("$(getent passwd "$SUDO_USER" | cut -d: -f6)/.ssh/authorized_keys")
  fi
  for src in "${sources[@]}"; do
    [[ -s "$src" ]] || continue
    while IFS= read -r key || [[ -n "$key" ]]; do
      [[ "$key" =~ ^(ssh-(ed25519|rsa)|ecdsa-sha2-|sk-) ]] || continue
      grep -qxF "$key" "$keys" || printf '%s\n' "$key" >> "$keys"
    done < "$src"
  done
fi
chown "$DEPLOY_USER:$DEPLOY_USER" "$keys"
chmod 600 "$keys"
grep -qE '^(ssh-(ed25519|rsa)|ecdsa-sha2-|sk-)' "$keys" \
  || die "no SSH public key for $DEPLOY_USER (none found on the server either): set DEPLOY_PUBKEY (refusing to disable password login)"

if ! passwd -S "$DEPLOY_USER" | awk '{exit ($2 == "P") ? 0 : 1}'; then
  if [[ -t 0 ]]; then
    echo "Choose a password for $DEPLOY_USER (used only by sudo, never for SSH):"
    passwd "$DEPLOY_USER"
  else
    echo "NOTE: $DEPLOY_USER has no password yet, so sudo will not work. Run: passwd $DEPLOY_USER"
  fi
fi

# ── SSH ──────────────────────────────────────────────────────────────────────
log "SSH: key login only, no root"
install -d /etc/ssh/sshd_config.d
cat > /etc/ssh/sshd_config.d/10-c2pct.conf <<'EOF'
# Written by deploy/setup-server.sh
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
MaxAuthTries 3
X11Forwarding no
EOF
grep -qE '^\s*Include\s+/etc/ssh/sshd_config\.d/\*\.conf' /etc/ssh/sshd_config \
  || sed -i '1i Include /etc/ssh/sshd_config.d/*.conf' /etc/ssh/sshd_config
sshd -t || die "sshd configuration is invalid; nothing reloaded"
systemctl reload ssh 2>/dev/null || systemctl restart ssh

# ── Firewall ─────────────────────────────────────────────────────────────────
# Docker publishes ports itself (iptables) and ufw does not see them: only Caddy
# publishes ports (80, 443) in docker-compose.prod.yml, the database publishes none.
log "Firewall (ufw): 22, 80, 443"
ufw default deny incoming
ufw default allow outgoing
ufw limit 22/tcp comment 'SSH'
ufw allow 80/tcp comment 'HTTP (Caddy)'
ufw allow 443/tcp comment 'HTTPS (Caddy)'
ufw allow 443/udp comment 'HTTP/3 (Caddy)'
ufw --force enable

# ── fail2ban ─────────────────────────────────────────────────────────────────
log "fail2ban (SSH)"
cat > /etc/fail2ban/jail.d/c2pct.local <<'EOF'
# Written by deploy/setup-server.sh
[DEFAULT]
bantime = 1h
findtime = 10m
maxretry = 5
backend = systemd

[sshd]
enabled = true
EOF
systemctl enable fail2ban
systemctl restart fail2ban

# ── Automatic security updates ───────────────────────────────────────────────
log "unattended-upgrades"
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF
systemctl enable --now unattended-upgrades

# ── Docker ───────────────────────────────────────────────────────────────────
log "Docker Engine"
if ! command -v docker >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$ID ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -q
  apt-get install -yq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
# Container logs are rotated, so they cannot fill the disk
if [[ ! -f /etc/docker/daemon.json ]]; then
  cat > /etc/docker/daemon.json <<'EOF'
{
  "log-driver": "local",
  "log-opts": { "max-size": "20m", "max-file": "5" }
}
EOF
  systemctl restart docker
fi
systemctl enable --now docker
# Note: the docker group is equivalent to root on this machine
usermod -aG docker "$DEPLOY_USER"

# ── Application folder and backups ───────────────────────────────────────────
log "Application folder $APP_DIR"
install -d -m 750 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$APP_DIR" "$APP_DIR/deploy"
install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$APP_DIR/backups"
touch /var/log/c2pct-backup.log
chown "$DEPLOY_USER:$DEPLOY_USER" /var/log/c2pct-backup.log

cat > /etc/cron.d/c2pct-backup <<EOF
# Written by deploy/setup-server.sh: nightly encrypted database backup to S3
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
$BACKUP_TIME * * * $DEPLOY_USER [ -x $APP_DIR/deploy/backup.sh ] && $APP_DIR/deploy/backup.sh >> /var/log/c2pct-backup.log 2>&1
EOF
chmod 644 /etc/cron.d/c2pct-backup

cat > /etc/logrotate.d/c2pct-backup <<'EOF'
/var/log/c2pct-backup.log {
  monthly
  rotate 6
  compress
  missingok
  notifempty
}
EOF

log "Done"
cat <<EOF
Next steps (README_DEPLOIEMENT.md, "Premier déploiement"):
  1. In a NEW terminal, check: ssh $DEPLOY_USER@<server>   (keep this session open until it works)
  2. As $DEPLOY_USER, create $APP_DIR/.env from .env.example (chmod 600)
  3. Run the GitHub "Deploy" workflow; it copies the compose file, Caddyfile and deploy/ scripts here.
EOF
