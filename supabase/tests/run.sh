#!/usr/bin/env bash
# Runs the PTC database tests against a local Postgres (15 or newer).
#
# Connection: standard libpq variables. PGUSER must be a superuser
# (the runner creates roles and databases). Example:
#   PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres supabase/tests/run.sh
# Optional: PGPASSWORD, PGDATABASE (maintenance db, default postgres),
#   PTC_TEST_DB_PREFIX (default ptc_test), PTC_TEST_KEEP=1 keeps the dbs.
#
# Steps: two fresh databases each get shim.sql plus every migration in
# order (DB1), applied as the non-superuser role ptc_migrator, one file
# per transaction. The first becomes a template with helpers.sql and
# fixtures.sql; every *_test.sql then runs in its own copy of it.
# Exit code is non-zero if anything fails.

set -uo pipefail
shopt -s nullglob

here="$(cd "$(dirname "$0")" && pwd)"
migrations="$(cd "$here/../migrations" && pwd)"
prefix="${PTC_TEST_DB_PREFIX:-ptc_test}"
maint="${PGDATABASE:-postgres}"
psql_base=(psql -X -q -v ON_ERROR_STOP=1)

pass=0
fail=0
errors=0

say_ok()  { echo "ok - $1"; pass=$((pass + 1)); }
say_bad() { echo "not ok - $1"; fail=$((fail + 1)); }

sql_maint() { "${psql_base[@]}" -d "$maint" -c 'set client_min_messages = warning' -c "$1" >/dev/null; }

drop_db()   { sql_maint "drop database if exists \"$1\" with (force)"; }
create_db() { drop_db "$1" && sql_maint "create database \"$1\" ${2:-}"; }

# Apply shim and all migrations to a fresh database. Prints errors.
build_base() {
  local db="$1" f out
  create_db "$db" || return 1
  out="$("${psql_base[@]}" -d "$db" -1 -f "$here/shim.sql" 2>&1)" \
    || { echo "$out"; return 1; }
  for f in "$migrations"/*.sql; do
    out="$("${psql_base[@]}" -d "$db" -1 -c 'set role ptc_migrator' -f "$f" 2>&1)" \
      || { echo "migration $(basename "$f") failed:"; echo "$out"; return 1; }
    if grep -q 'WARNING' <<<"$out"; then
      echo "migration $(basename "$f") warned:"; echo "$out"; return 1
    fi
  done
}

echo "# DB1: shim + migrations on fresh databases"
files=("$migrations"/*.sql)
if [ "${#files[@]}" -eq 0 ]; then echo "not ok - no migrations found in $migrations"; exit 1; fi
for run in 1 2; do
  if msg="$(build_base "${prefix}_fresh_$run")"; then
    say_ok "DB1 migrations apply cleanly as non-superuser on fresh database (run $run)"
  else
    echo "$msg"
    say_bad "DB1 migrations apply cleanly as non-superuser on fresh database (run $run)"
  fi
done
if [ "$fail" -gt 0 ]; then
  echo "# migrations failed; skipping tests"
  exit 1
fi

template="${prefix}_template"
create_db "$template" "template \"${prefix}_fresh_1\"" || exit 1
for f in helpers.sql fixtures.sql; do
  out="$("${psql_base[@]}" -d "$template" -1 -f "$here/$f" 2>&1)" \
    || { echo "$f failed:"; echo "$out"; exit 1; }
done

for t in "$here"/*_test.sql; do
  name="$(basename "$t" .sql)"
  db="${prefix}_${name}"
  echo "# $name"
  create_db "$db" "template \"$template\"" || { errors=$((errors + 1)); continue; }
  out="$("${psql_base[@]}" -d "$db" -f "$t" 2>&1)"
  rc=$?
  while IFS= read -r line; do
    case "$line" in
      "ok - "*) echo "$line"; pass=$((pass + 1)) ;;
      "not ok - "*) echo "$line"; fail=$((fail + 1)) ;;
    esac
  done < <(sed -nE 's/.*NOTICE:  ((not )?ok - .*)$/\1/p' <<<"$out")
  if [ "$rc" -ne 0 ] || grep -q 'ERROR:' <<<"$out"; then
    echo "# $name stopped with an error:"
    grep -E 'ERROR|DETAIL|CONTEXT' <<<"$out" | sed 's/^/#   /'
    errors=$((errors + 1))
  fi
  [ "${PTC_TEST_KEEP:-0}" = 1 ] || drop_db "$db"
done

if [ "${PTC_TEST_KEEP:-0}" != 1 ]; then
  drop_db "$template"; drop_db "${prefix}_fresh_1"; drop_db "${prefix}_fresh_2"
fi

echo "# passed: $pass  failed: $fail  files with errors: $errors"
[ "$fail" -eq 0 ] && [ "$errors" -eq 0 ]
