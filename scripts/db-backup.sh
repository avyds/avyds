#!/usr/bin/env bash
# Logical Postgres backup for the SaaS stack (T63).
#
# Only the application database is dumped: Redis, infra/.env and TLS
# certificates are intentionally out of scope. The archive is written with
# pg_dump custom format so it can be inspected with `pg_restore --list` and
# restored with scripts/db-restore.sh.
#
# Secrets are sourced from infra/.env, passed into the Postgres container via
# its own environment, and never printed or placed on a host command line.
set -euo pipefail

script_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
repo_root="$(CDPATH= cd -- "$script_dir/.." && pwd)"
cd "$repo_root"

env_file="${ENV_FILE:-infra/.env}"
compose_file="${COMPOSE_FILE:-infra/compose.yml}"
backup_dir="${BACKUP_DIR:-backups}"

if [[ ! -f "$env_file" ]]; then
  echo "error: missing $env_file; run 'make env' first" >&2
  exit 1
fi

# shellcheck disable=SC1090
set -a
. "$env_file"
set +a

: "${POSTGRES_USER:?POSTGRES_USER is required}"
: "${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is required}"
: "${POSTGRES_DB:?POSTGRES_DB is required}"

backup_database="${BACKUP_DATABASE:-$POSTGRES_DB}"

if [[ ! "$backup_database" =~ ^[A-Za-z0-9_]+$ ]]; then
  echo "error: BACKUP_DATABASE must match ^[A-Za-z0-9_]+\$" >&2
  exit 1
fi

# Keep relative paths stable regardless of the caller's working directory.
case "$backup_dir" in
  /*) ;;
  *) backup_dir="$repo_root/$backup_dir" ;;
esac

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
if [[ "$backup_database" == "signalo" ]]; then
  dump_name="signalo-${timestamp}.dump"
else
  dump_name="signalo-${backup_database}-${timestamp}.dump"
fi
final_path="$backup_dir/$dump_name"

compose_cmd=(
  docker compose
  --env-file "$env_file"
  -f "$compose_file"
)

umask 077
mkdir -p "$backup_dir"
chmod 700 "$backup_dir"

tmp_file=""
cleanup() {
  if [[ -n "$tmp_file" && -f "$tmp_file" ]]; then
    rm -f "$tmp_file"
  fi
}
trap cleanup EXIT

tmp_file="$(mktemp "$backup_dir/.signalo-backup.XXXXXX.dump")"

fail() {
  printf 'BACKUP_FAILED: %s\n' "$*" >&2
  exit 1
}

started_at="$(date +%s)"

# POSTGRES_PASSWORD and POSTGRES_USER come from the container environment.
# The database name is passed as a positional argument, never interpolated
# into a shell command.
if ! "${compose_cmd[@]}" exec -T postgres sh -c '
  PGPASSWORD="$POSTGRES_PASSWORD" exec pg_dump \
    -Fc -U "$POSTGRES_USER" -d "$1"
' sh "$backup_database" >"$tmp_file"; then
  fail "pg_dump failed for database $backup_database"
fi

if [[ ! -s "$tmp_file" ]]; then
  fail "pg_dump produced an empty archive for database $backup_database"
fi

# Read-only TOC check; listing output is intentionally discarded.
if ! "${compose_cmd[@]}" exec -T postgres sh -c '
  PGPASSWORD="$POSTGRES_PASSWORD" pg_restore --list >/dev/null
' <"$tmp_file"; then
  fail "the generated archive is not a readable pg_dump custom-format dump"
fi

chmod 600 "$tmp_file"
mv -f "$tmp_file" "$final_path"
tmp_file=""
chmod 600 "$final_path"

finished_at="$(date +%s)"
duration_seconds="$((finished_at - started_at))"
size_bytes="$(wc -c <"$final_path" | tr -d ' ')"
size_human="$(du -h "$final_path" | cut -f1)"

printf 'BACKUP_OK\n'
printf '  database: %s\n' "$backup_database"
printf '  file: %s\n' "$final_path"
printf '  size: %s bytes (%s)\n' "$size_bytes" "$size_human"
printf '  duration: %ss\n' "$duration_seconds"
