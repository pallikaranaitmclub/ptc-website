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
# Stage checks: shim plus only the first migration (DB0), the
# retention schedule with and without pg_cron (DB10), and the two-step
# migration applied by a role that cannot see auth.mfa_factors rows (DB36).
# Local Postgres has no pg_cron, so the runner sets
# ptc.allow_missing_cron = 'on' for the normal builds. Never set it on
# a real project.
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

# Run one SQL file as the superuser in one transaction. Prints errors.
apply_super() {
  local out
  out="$("${psql_base[@]}" -d "$1" -1 -f "$2" 2>&1)" || { echo "$(basename "$2") failed:"; echo "$out"; return 1; }
}

# apply_migrations DB ALLOW_MISSING_CRON FILE...: apply migrations as
# ptc_migrator, one file per transaction. Prints errors.
apply_migrations() {
  local db="$1" allow="$2" f out
  shift 2
  local extra=()
  [ "$allow" = 1 ] && extra=(-c "set ptc.allow_missing_cron = 'on'")
  for f in "$@"; do
    out="$("${psql_base[@]}" -d "$db" -1 -c 'set role ptc_migrator' "${extra[@]}" -f "$f" 2>&1)" \
      || { echo "migration $(basename "$f") failed:"; echo "$out"; return 1; }
    if grep -q 'WARNING' <<<"$out"; then
      echo "migration $(basename "$f") warned:"; echo "$out"; return 1
    fi
  done
}

# Apply shim and all migrations to a fresh database. Prints errors.
build_base() {
  create_db "$1" || return 1
  apply_super "$1" "$here/shim.sql" || return 1
  apply_migrations "$1" 1 "$migrations"/*.sql
}

# run_checks DB FILE: run a check file, count its ok / not ok lines.
run_checks() {
  local db="$1" t="$2" out rc line
  out="$("${psql_base[@]}" -d "$db" -f "$t" 2>&1)"
  rc=$?
  while IFS= read -r line; do
    case "$line" in
      "ok - "*) echo "$line"; pass=$((pass + 1)) ;;
      "not ok - "*) echo "$line"; fail=$((fail + 1)) ;;
    esac
  done < <(sed -nE 's/.*NOTICE:  ((not )?ok - .*)$/\1/p' <<<"$out")
  if [ "$rc" -ne 0 ] || grep -q 'ERROR:' <<<"$out"; then
    echo "# $(basename "$t") stopped with an error:"
    grep -E 'ERROR|DETAIL|CONTEXT' <<<"$out" | sed 's/^/#   /'
    errors=$((errors + 1))
  fi
}

keep_or_drop() { [ "${PTC_TEST_KEEP:-0}" = 1 ] || drop_db "$1"; }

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

echo "# DB0: shim + only the first migration"
db="${prefix}_first_only"
if msg="$(create_db "$db" && apply_super "$db" "$here/shim.sql" \
          && apply_migrations "$db" 1 "${files[0]}" && apply_super "$db" "$here/helpers.sql")"; then
  run_checks "$db" "$here/first_migration_only.sql"
else
  echo "$msg"; say_bad "DB0 shim + first migration apply"
fi
keep_or_drop "$db"

echo "# DB10: retention schedule"
db="${prefix}_no_cron"
if create_db "$db" && apply_super "$db" "$here/shim.sql" >/dev/null; then
  if msg="$(apply_migrations "$db" 0 "${files[@]}")"; then
    say_bad "DB10 without pg_cron and without ptc.allow_missing_cron the migrations fail: they applied"
  elif grep -q 'pg_cron_unavailable' <<<"$msg"; then
    say_ok "DB10 without pg_cron and without ptc.allow_missing_cron the migrations fail (pg_cron_unavailable)"
  else
    echo "$msg" | sed 's/^/#   /'
    say_bad "DB10 without pg_cron and without ptc.allow_missing_cron the migrations fail: wrong error"
  fi
else
  say_bad "DB10 could not prepare the no-cron database"
fi
keep_or_drop "$db"

db="${prefix}_cron_stub"
if msg="$(create_db "$db" && apply_super "$db" "$here/shim.sql" && apply_super "$db" "$here/cron_stub.sql" \
          && apply_migrations "$db" 0 "${files[@]}")"; then
  n="$("${psql_base[@]}" -d "$db" -Atc "select count(*) from cron.job where jobname = 'ptc-retention'
          and schedule = '30 21 * * *' and command = 'select private.run_retention()'")"
  if [ "$n" = 1 ]; then
    say_ok "DB10 with pg_cron the retention job is scheduled daily at 21:30 UTC"
  else
    say_bad "DB10 with pg_cron the retention job is scheduled daily at 21:30 UTC: $n matching jobs"
  fi
else
  echo "$msg" | sed 's/^/#   /'
  say_bad "DB10 with pg_cron the retention job is scheduled daily at 21:30 UTC: migrations failed"
fi
keep_or_drop "$db"

echo "# DB36: two-step migration needs to see rows of auth.mfa_factors"
db="${prefix}_no_rows"
new_migration="$migrations/20270102090000_admin_second_step.sql"
if create_db "$db" && apply_super "$db" "$here/shim.sql" >/dev/null \
   && "${psql_base[@]}" -d "$db" -c 'set client_min_messages = warning' \
        -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname = 'ptc_plain_reader') then
              create role ptc_plain_reader nologin nosuperuser nobypassrls; end if; end \$\$" \
        -c 'grant usage on schema auth to ptc_plain_reader' \
        -c 'grant select on auth.mfa_factors to ptc_plain_reader' >/dev/null; then
  if msg="$("${psql_base[@]}" -d "$db" -1 -c 'set role ptc_plain_reader' -f "$new_migration" 2>&1)"; then
    say_bad "DB36 a role that row level security hides auth.mfa_factors from cannot apply the two-step migration: it applied"
  elif grep -q 'cannot see rows of auth.mfa_factors' <<<"$msg"; then
    say_ok "DB36 a role that row level security hides auth.mfa_factors from cannot apply the two-step migration"
  else
    echo "$msg" | sed 's/^/#   /'
    say_bad "DB36 a role that row level security hides auth.mfa_factors from cannot apply the two-step migration: wrong error"
  fi
else
  say_bad "DB36 could not prepare the database"
fi
keep_or_drop "$db"

template="${prefix}_template"
create_db "$template" "template \"${prefix}_fresh_1\"" || exit 1
for f in helpers.sql fixtures.sql; do
  apply_super "$template" "$here/$f" || exit 1
done

for t in "$here"/*_test.sql; do
  name="$(basename "$t" .sql)"
  db="${prefix}_${name}"
  echo "# $name"
  create_db "$db" "template \"$template\"" || { errors=$((errors + 1)); continue; }
  run_checks "$db" "$t"
  keep_or_drop "$db"
done

if [ "${PTC_TEST_KEEP:-0}" != 1 ]; then
  drop_db "$template"; drop_db "${prefix}_fresh_1"; drop_db "${prefix}_fresh_2"
fi

echo "# passed: $pass  failed: $fail  files with errors: $errors"
[ "$fail" -eq 0 ] && [ "$errors" -eq 0 ]
