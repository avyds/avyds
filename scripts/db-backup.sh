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
#
# Every successful dump gets a <dump>.sha256 sidecar (verified by
# scripts/db-restore.sh before it drops or restores anything). Afterwards the
# directory is pruned by scripts/db-backup-prune.sh to the documented
# 7 daily / 4 weekly / 12 monthly set (issue #33), so the per-deploy snapshots
# taken by scripts/deploy-staging.sh cannot grow without bound. Disable the
# prune with BACKUP_PRUNE_DISABLED=1 or tune it with BACKUP_RETENTION_*.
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

# SHA-256 sidecar for scripts/db-restore.sh. Written atomically after the dump
# rename and verified immediately, so a half-written sidecar never survives.
sidecar="$final_path.sha256"
sidecar_tmp="$sidecar.tmp"
cleanup_sidecar() { rm -f -- "$sidecar_tmp"; }
trap 'cleanup; cleanup_sidecar' EXIT
if ! (cd "$backup_dir" && sha256sum "$dump_name" >"$dump_name.sha256.tmp"); then
  fail "could not compute the SHA-256 checksum for $final_path"
fi
chmod 600 "$backup_dir/$dump_name.sha256.tmp"
mv -f -- "$backup_dir/$dump_name.sha256.tmp" "$sidecar"
chmod 600 "$sidecar"
if ! (cd "$backup_dir" && sha256sum -c --quiet "$dump_name.sha256"); then
  fail "the SHA-256 sidecar does not match the dump: $sidecar"
fi

# Keep the directory bounded (7/4/12 by default). A prune failure must not
# invalidate a good dump, so it is reported but does not fail the backup.
if [[ "${BACKUP_PRUNE_DISABLED:-0}" != "1" && -x "$script_dir/db-backup-prune.sh" ]]; then
  if ! BACKUP_DIR="$backup_dir" "$script_dir/db-backup-prune.sh"; then
    printf 'warning: retention pruning failed; the backup itself is intact\n' >&2
  fi
fi

finished_at="$(date +%s)"
duration_seconds="$((finished_at - started_at))"
size_bytes="$(wc -c <"$final_path" | tr -d ' ')"
size_human="$(du -h "$final_path" | cut -f1)"

printf 'BACKUP_OK\n'
printf '  database: %s\n' "$backup_database"
printf '  file: %s\n' "$final_path"
printf '  checksum: %s\n' "$sidecar"
printf '  size: %s bytes (%s)\n' "$size_bytes" "$size_human"
printf '  duration: %ss\n' "$duration_seconds"
