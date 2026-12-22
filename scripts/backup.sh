#!/bin/sh
# Backs the database up. Runs in the backup service of compose.yaml:
#   backup.sh once    one backup now
#   backup.sh loop    one now and then every BACKUP_EVERY_HOURS
# Backups older than BACKUP_KEEP_DAYS are deleted, but only after a new one is complete.
set -eu
umask 077
dir=/backups
keep_days=${BACKUP_KEEP_DAYS:-14}
every_hours=${BACKUP_EVERY_HOURS:-24}

backup() {
  file="$dir/doorline-$(date -u +%Y%m%dT%H%M%SZ).dump"
  # Under another name until it is whole and readable, so a broken one is never taken for a backup.
  if pg_dump --format=custom --file="$file.part" && pg_restore --list "$file.part" > /dev/null; then
    mv "$file.part" "$file"
    echo "backed up to $(basename "$file"), $(du -h "$file" | cut -f1)"
    find "$dir" -maxdepth 1 -name 'doorline-*.dump' -mmin "+$((keep_days * 1440))" -print -delete | sed 's/^/deleted old backup /'
  else
    rm -f "$file.part"
    echo "BACKUP FAILED; earlier backups are kept" >&2
    return 1
  fi
}

case "${1:-}" in
  once) backup ;;
  loop) while :; do backup || true; sleep "$((every_hours * 3600))"; done ;;
  *) echo "usage: backup.sh once|loop" >&2; exit 2 ;;
esac
