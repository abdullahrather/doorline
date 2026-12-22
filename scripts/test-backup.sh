#!/usr/bin/env bash
# Backs up and restores a throwaway copy of the stack, and checks that what was lost is back.
# It has its own containers, volumes and folder, and no ports, so it leaves a running Doorline alone.
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
export COMPOSE_PROJECT_NAME=doorline-backup-test COMPOSE_FILE="compose.yaml:$work/override.yaml" COMPOSE_PROFILES=
cat > "$work/override.yaml" <<YAML
services:
  server: { ports: !reset [] }
  postgres: { ports: !reset [] }
  redis: { ports: !reset [] }
  mailpit: { ports: !reset [] }
  backup:
    volumes: !override
      - $work:/backups
      - ./scripts/backup.sh:/backup.sh:ro
YAML
trap 'docker compose --profile backups down -v --rmi local > /dev/null 2>&1; rm -rf "${work:?}"' EXIT
fail() { echo "FAILED: $1" >&2; exit 1; }
sql() { docker compose exec -T postgres psql -U doorline -v ON_ERROR_STOP=1 -qAt "$@"; }
backup() { docker compose --profile backups run --rm -T backup once; }
# Waits until the server has started for the nth time.
started() {
  for _ in $(seq 60); do [ "$(docker compose logs server 2>&1 | grep -c '"listening"')" -ge "$1" ] && return; sleep 0.5; done
  docker compose logs server; fail "the server didn't start"
}
export BACKUP_USER="$(id -u):$(id -g)"

docker compose up -d --build --wait postgres redis > /dev/null
docker compose up -d server > /dev/null
started 1 # the tables exist now
slug=$(sql -v tickets=50 -v admit_per_minute=NULL < load/seed.sql)

touch -d '15 days ago' "$work/doorline-20200101T000000Z.dump"
touch -d '13 days ago' "$work/doorline-20200103T000000Z.dump"
backup
[ ! -e "$work/doorline-20200101T000000Z.dump" ] || fail "a backup older than 14 days was kept"
[ -e "$work/doorline-20200103T000000Z.dump" ] || fail "a backup younger than 14 days was deleted"
file=$(find "$work" -name 'doorline-*.dump' -size +0 | head -1)
[ -n "$file" ] || fail "no backup was written"
[ "$(stat -c %a "$file")" = 600 ] || fail "others can read the backup"

before=$(sql -c "SELECT md5(string_agg(e::text, '' ORDER BY id)) FROM events e")
sql -c "UPDATE events SET name = 'Changed after the backup'"

head -c 2000 "$file" > "$work/broken.dump"
! scripts/restore.sh "$work/broken.dump" > /dev/null 2>&1 || fail "half a backup was restored"
[ "$(sql -c "SELECT name FROM events WHERE slug = '$slug'")" = 'Changed after the backup' ] || fail "a failed restore touched the database"

scripts/restore.sh "$file"
started 2
[ "$(sql -c "SELECT md5(string_agg(e::text, '' ORDER BY id)) FROM events e")" = "$before" ] || fail "the restored events differ"
[ "$(sql -d postgres -c "SELECT count(*) FROM pg_database WHERE datname LIKE 'doorline_before_%'")" = 1 ] || fail "the database from before is gone"

docker compose stop postgres > /dev/null 2>&1
! docker compose --profile backups run --rm -T --no-deps backup once > /dev/null 2>&1 || fail "a backup without a database reported success"
[ -s "$file" ] && [ -z "$(find "$work" -name '*.part')" ] || fail "a failed backup left a mess"
echo "Backup and restore work."
