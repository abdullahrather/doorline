#!/usr/bin/env bash
# Puts a backup back: scripts/restore.sh backups/doorline-20260101T030000Z.dump
#
# The backup goes into a new database first. Only when all of it is there does it take the place of
# the current one, which stays under another name until you delete it.
set -euo pipefail
file=${1:?usage: scripts/restore.sh <backup file>}
[ -s "$file" ] || { echo "$file is not there or empty" >&2; exit 1; }
file=$(realpath "$file")
cd "$(dirname "$0")/.."

postgres() { docker compose exec -T postgres "$@"; }
# Renaming a database needs a connection to another one.
sql() { postgres psql -U doorline -d postgres -v ON_ERROR_STOP=1 -qAtc "$1"; }
aside=doorline_before_$(date -u +%Y%m%d_%H%M%S)

docker compose up -d --wait postgres
sql 'DROP DATABASE IF EXISTS doorline_restoring'
sql 'CREATE DATABASE doorline_restoring'
if ! postgres pg_restore -U doorline -d doorline_restoring --exit-on-error --no-owner < "$file"; then
  sql 'DROP DATABASE doorline_restoring'
  echo "The backup could not be restored. The current database is unchanged." >&2
  exit 1
fi

docker compose stop server
sql "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'doorline'" > /dev/null
# Both renames or neither.
postgres psql -U doorline -d postgres -v ON_ERROR_STOP=1 -q <<SQL
BEGIN;
ALTER DATABASE doorline RENAME TO $aside;
ALTER DATABASE doorline_restoring RENAME TO doorline;
COMMIT;
SQL
docker compose up -d server
echo "Restored. The database from before is still there as $aside; once you don't need it:"
echo "  docker compose exec postgres dropdb -U doorline $aside"
