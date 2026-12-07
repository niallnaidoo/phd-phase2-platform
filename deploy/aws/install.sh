#!/bin/bash
# Run by phase2-deploy as root, from inside a release folder. Safe to run again: it only puts files in place and restarts.
set -euo pipefail
dir=${1:?release folder}
src=$dir/deploy/aws
[ -f /etc/phase2/env ] || { echo "/etc/phase2/env is missing: the first-boot setup has not finished"; exit 1; }
for f in phase2.service phase2-backup.service phase2-backup.timer; do install -m 644 "$src/$f" /etc/systemd/system/; done
install -m 644 "$src/Caddyfile" /etc/caddy/Caddyfile
# Caddy reads the web address from the study's settings
install -d /etc/systemd/system/caddy.service.d
printf '[Service]\nEnvironmentFile=/etc/phase2/env\n' > /etc/systemd/system/caddy.service.d/phase2.conf
# A helper for console users: sudo phase2-users add <name> <assistant|researcher|supervisor>
cat > /usr/local/bin/phase2-users <<'EOT'
#!/bin/bash
cd /opt/phase2/current && exec sudo -u phase2 env $(grep -v '^#' /etc/phase2/env | xargs) /usr/local/bin/node --disable-warning=ExperimentalWarning server/users.mjs "$@"
EOT
chmod 755 /usr/local/bin/phase2-users
ln -sfn "$dir" /opt/phase2/current
systemctl daemon-reload
systemctl enable --now phase2.service phase2-backup.timer
systemctl restart phase2.service
systemctl enable caddy && systemctl restart caddy
for i in $(seq 1 20); do curl -fsS http://127.0.0.1:4824/healthz -H "Host: $(grep '^PHASE2_DOMAIN=' /etc/phase2/env | cut -d= -f2)" >/dev/null 2>&1 && { echo "Phase 2 is running: $(basename "$dir")"; exit 0; }; sleep 1; done
echo "The study server did not answer. See: journalctl -u phase2 -n 50"; exit 1
