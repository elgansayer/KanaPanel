#!/usr/bin/env bash
# Copies the server's data folder (comics, credits and the upload secret) to this computer.
# `npm run backup` runs it once; `npm run backup -- --install` also runs it every night.
# See deploy/README.md.
set -euo pipefail
. "$(dirname "$0")/deploy-common.sh"
load_server
KEEP=30
dir="${KANAPANEL_BACKUP_DIR:-$HOME/kanapanel-backups}"

if [ "${1:-}" = --install ]; then
  # The timer uses its own copy, so it does not depend on this checkout or its branch.
  bin="$HOME/.local/share/kanapanel-backup/scripts"
  units="$HOME/.config/systemd/user"
  mkdir -p "$bin" "$units"
  install -m 700 scripts/backup.sh scripts/deploy-common.sh "$bin/"
  printf '[Unit]\nDescription=Back up kanapanel.com data\n\n[Service]\nType=oneshot\nExecStart=%s/backup.sh\n' "$bin" \
    > "$units/kanapanel-backup.service"
  # Persistent: a night when this computer was off is made up at the next start.
  printf '[Unit]\nDescription=Nightly backup of kanapanel.com data\n\n[Timer]\nOnCalendar=*-*-* 03:30\nPersistent=true\nRandomizedDelaySec=10min\n\n[Install]\nWantedBy=timers.target\n' \
    > "$units/kanapanel-backup.timer"
  systemctl --user daemon-reload
  systemctl --user enable --now kanapanel-backup.timer
fi

umask 077
mkdir -p "$dir"
file="$dir/data-$(date +%Y%m%d-%H%M%S).tar.gz"
trap 'rm -f "$file.part"' EXIT
# The page and speech caches are made again when needed. Cut panels are not, so they are kept.
remote "cd $REMOTE_DIR && tar -czf - --exclude=data/cache/tts --exclude=data/cache/pages --exclude=data/cache/episodes data || [ \$? = 1 ]" \
  > "$file.part"
# A backup counts only if it opens and holds the one file that can never be made again.
tar -tzf "$file.part" | grep -x data/private/upload-secret >/dev/null || fail "the backup is incomplete; kept the earlier ones"
mv "$file.part" "$file"
ls -1t "$dir"/data-*.tar.gz | tail -n +$((KEEP + 1)) | xargs -r rm -f --
echo "Saved $file ($(du -h "$file" | cut -f1)), $(ls -1 "$dir"/data-*.tar.gz | wc -l) kept"
