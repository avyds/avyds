#!/usr/bin/env bash
# Restore a Postgres custom-format dump into the SaaS stack (T63).
#
# The default path is a disposable database such as signalo_restore_test.
# Restoring the primary database requires RESTORE_PRIMARY=1 and requires the
# API and worker containers to be stopped first.
#
# Secrets are sourced from infra/.env, passed into the Postgres container via
# its own environment, and never printed or placed on a host command line.
set -euo pipefail

script_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
repo_root="$(CDPATH= cd -- "$script_dir/.." && pwd)"

usage() {
  cat <<'EOF'
Usage: scripts/db-restore.sh <dump-file> --target-db <name> [options]

Options:
  --target-db <name>  Destination database (required; ^[A-Za-z0-9_]+$)
  --create            Create the target database if it does not exist
  --recreate          Drop and re-create the target database before restoring
  --yes, -y           Do not prompt for confirmation
  --help, -h          Show this help

Environment:
  ENV_FILE            Default: infra/.env
  COMPOSE_FILE        Default: infra/compose.yml
  RESTORE_PRIMARY     Must be 1 to restore POSTGRES_DB itself
  RESTORE_TEST_DB     Used by `make restore-test` (default signalo_restore_test)
  RESTORE_SKIP_CHECKSUM  Set to 1 to restore a dump without a .sha256 sidecar
                      (last resort for pre-#33 dumps; tampered dumps are still
                      rejected when a sidecar exists)
EOF
}

dump_file=""
target_db=""
create=0
recreate=0
assume_yes=0

while (($# > 0)); do
  case "$1" in
    --target-db)
      if (($# < 2)); then
        echo "error: --target-db requires a value" >&2
        exit 1
      fi
      target_db="$2"
      shift 2
      ;;
    --target-db=*)
      target_db="${1#*=}"
      shift
      ;;
    --create)
      create=1
      shift
      ;;
    --recreate)
      recreate=1
      shift
      ;;
    --yes | -y)
      assume_yes=1
      shift
      ;;
    --help | -h)
      usage
      exit 0
      ;;
    -*)
      echo "error: unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
    *)
      if [[ -n "$dump_file" ]]; then
        echo "error: only one dump file may be supplied" >&2
        exit 1
      fi
      dump_file="$1"
      shift
      ;;
  esac
done

if [[ -z "$dump_file" ]]; then
  echo "error: missing dump file" >&2
  usage >&2
  exit 1
fi

if [[ -z "$target_db" ]]; then
  echo "error: --target-db is required" >&2
  usage >&2
  exit 1
fi

if [[ ! "$target_db" =~ ^[A-Za-z0-9_]+$ ]]; then
  echo "error: target database must match ^[A-Za-z0-9_]+\$" >&2
  exit 1
fi

if [[ "$target_db" == "postgres" || "$target_db" == "template0" || "$target_db" == "template1" ]]; then
  echo "error: refusing to restore a Postgres system database: $target_db" >&2
  exit 1
fi

# Resolve a relative dump path against the caller's directory before changing
# into the repository root.
if [[ "$dump_file" != /* ]]; then
  dump_file="$PWD/$dump_file"
fi

cd "$repo_root"

fail() {
  printf 'RESTORE_FAILED: %s\n' "$*" >&2
  exit 1
}

env_file="${ENV_FILE:-infra/.env}"
compose_file="${COMPOSE_FILE:-infra/compose.yml}"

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

if [[ ! -f "$dump_file" ]]; then
  echo "error: dump file not found: $dump_file" >&2
  exit 1
fi

if [[ ! -s "$dump_file" ]]; then
  echo "error: dump file is empty: $dump_file" >&2
  exit 1
fi

# Verify the SHA-256 sidecar written by scripts/db-backup.sh BEFORE any
# database is touched (the first DROP happens much later). A corrupted or
# tampered dump must abort here with nothing dropped.
sidecar="$dump_file.sha256"
if [[ ! -f "$sidecar" ]]; then
  if [[ "${RESTORE_SKIP_CHECKSUM:-0}" == "1" ]]; then
    echo "warning: no checksum sidecar for $dump_file; continuing because RESTORE_SKIP_CHECKSUM=1" >&2
  else
    fail "checksum sidecar not found: $sidecar (refusing to restore an unverified dump; set RESTORE_SKIP_CHECKSUM=1 only for pre-#33 dumps)"
  fi
else
  expected_hash="$(awk 'NR == 1 { print $1 }' "$sidecar")"
  if [[ ! "$expected_hash" =~ ^[0-9a-fA-F]{64}$ ]]; then
    fail "malformed checksum sidecar: $sidecar (expected a 64-character SHA-256 hex digest)"
  fi
  if ! command -v sha256sum >/dev/null 2>&1; then
    fail "sha256sum is required to verify $sidecar"
  fi
  actual_hash="$(sha256sum "$dump_file" | awk '{ print $1 }')"
  if [[ "${expected_hash,,}" != "$actual_hash" ]]; then
    fail "SHA-256 mismatch for $dump_file (expected ${expected_hash,,}, got $actual_hash): dump is corrupted or tampered with; NOTHING was dropped or restored"
  fi
  echo "checksum OK: $dump_file"
fi

compose_cmd=(
  docker compose
  --env-file "$env_file"
  -f "$compose_file"
)

psql_on() {
  local database="$1"
  local sql="$2"
  "${compose_cmd[@]}" exec -T postgres sh -c '
    PGPASSWORD="$POSTGRES_PASSWORD" exec psql \
      -X -q -t -A -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$1" -c "$2"
  ' sh "$database" "$sql"
}

db_exists() {
  local value
  value="$(psql_on postgres "SELECT 1 FROM pg_database WHERE datname = '${target_db}'")"
  [[ "$value" == "1" ]]
}

is_primary=0
if [[ "$target_db" == "${POSTGRES_DB}" ]]; then
  is_primary=1
fi

if ((is_primary)) && [[ "${RESTORE_PRIMARY:-0}" != "1" ]]; then
  fail "refusing to restore primary database '$target_db'; set RESTORE_PRIMARY=1 after stopping api and worker"
fi

# Validate the archive before changing any database.
if ! "${compose_cmd[@]}" exec -T postgres sh -c '
  PGPASSWORD="$POSTGRES_PASSWORD" pg_restore --list >/dev/null
' <"$dump_file"; then
  fail "dump is not a readable pg_dump custom-format archive: $dump_file"
fi

if ((is_primary)); then
  running_services="$("${compose_cmd[@]}" ps --status running --services 2>/dev/null || true)"
  if grep -qxE 'api|worker' <<<"$running_services"; then
    fail "stop the api and worker services before restoring the primary database"
  fi
fi

if db_exists; then
  if ((create)) && ((!recreate)); then
    fail "target database '$target_db' already exists; use --recreate to replace it"
  fi
else
  if ((!create)) && ((!recreate)); then
    fail "target database '$target_db' does not exist; use --create or --recreate"
  fi
fi

if ((!assume_yes)); then
  if ((recreate)); then
    printf "About to DROP and recreate database '%s', then restore:\n  %s\n" "$target_db" "$dump_file" >&2
  else
    printf "About to restore into database '%s':\n  %s\n" "$target_db" "$dump_file" >&2
  fi
  if ! read -r -p "Type 'yes' to continue: " answer; then
    fail "confirmation required; pass --yes for non-interactive use"
  fi
  if [[ "$answer" != "yes" ]]; then
    echo "restore aborted" >&2
    exit 1
  fi
fi

started_at="$(date +%s)"

if ((recreate)); then
  if ((is_primary)); then
    psql_on postgres "DROP DATABASE IF EXISTS \"${target_db}\";" >/dev/null
  else
    # FORCE disconnects sessions; only acceptable for a disposable test database.
    psql_on postgres "DROP DATABASE IF EXISTS \"${target_db}\" WITH (FORCE);" >/dev/null
  fi
  psql_on postgres "CREATE DATABASE \"${target_db}\";" >/dev/null
elif ((create)); then
  psql_on postgres "CREATE DATABASE \"${target_db}\";" >/dev/null
fi

# The archive is streamed over stdin; no dump is copied into the container.
if ! "${compose_cmd[@]}" exec -T postgres sh -c '
  PGPASSWORD="$POSTGRES_PASSWORD" exec pg_restore \
    --clean --if-exists --no-owner --no-privileges --exit-on-error \
    -U "$POSTGRES_USER" -d "$1"
' sh "$target_db" <"$dump_file"; then
  fail "pg_restore failed for database $target_db"
fi

verify_result="$(psql_on "$target_db" "SELECT 1")" ||
  fail "post-restore connectivity check failed for database $target_db"

if [[ "$verify_result" != "1" ]]; then
  fail "post-restore connectivity check returned an unexpected value for database $target_db"
fi

finished_at="$(date +%s)"
duration_seconds="$((finished_at - started_at))"

printf 'RESTORE_OK\n'
printf '  target database: %s\n' "$target_db"
printf '  file: %s\n' "$dump_file"
printf '  duration: %ss\n' "$duration_seconds"
