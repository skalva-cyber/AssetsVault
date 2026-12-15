#!/usr/bin/env bash
# Spins up a throwaway Postgres 16, applies the real migration and runs the RLS tests.
set -euo pipefail
cd "$(dirname "$0")/.."
PGBIN=${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin | tail -1)}
DIR=$(mktemp -d)
PORT=${PORT:-55432}
RUN_AS=""
if [ "$(id -u)" = "0" ]; then chown -R postgres "$DIR"; RUN_AS="runuser -u postgres --"; fi
$RUN_AS "$PGBIN/initdb" -D "$DIR/data" -U postgres -A trust >/dev/null
$RUN_AS "$PGBIN/pg_ctl" -D "$DIR/data" -o "-p $PORT -k $DIR" -l "$DIR/log" -w start >/dev/null
trap '$RUN_AS "$PGBIN/pg_ctl" -D "$DIR/data" -m fast stop >/dev/null; rm -rf "$DIR"' EXIT
PSQL="psql -X -q -v ON_ERROR_STOP=1 -h $DIR -p $PORT -U postgres -d postgres"
$PSQL -f tests/00_stub_supabase.sql
$PSQL -f migrations/20261128000000_familyvault.sql
$PSQL -f tests/rls_test.sql
$PSQL -f migrations/20261201000000_mfa_required.sql
$PSQL -f tests/rls_mfa_test.sql
$PSQL -f migrations/20261215000000_inbound_statements.sql
$PSQL -f tests/rls_inbound_test.sql
