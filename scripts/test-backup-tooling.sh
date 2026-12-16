#!/usr/bin/env bash
# Offline shell tests for the issue #33 backup tooling:
#   1. retention pruning (7 daily / 4 weekly / 12 monthly, newest kept, only
#      files matching our naming scheme are touched, dry-run is a no-op)
#   2. SHA-256 sidecar verification before restore touches any database
#      (tampered dump -> abort, docker/pg_restore/DROP never invoked)
#   3. flock serialization of concurrent deploys (second waits, timeout
#      fails fast with a clear message)
#
# Nothing real is touched: docker and git are stubbed on PATH, every path is
# under a temp dir, and no Postgres/systemd/container command is executed.
#
# Usage: bash scripts/test-backup-tooling.sh
set -euo pipefail

script_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
repo_root="$(CDPATH= cd -- "$script_dir/.." && pwd)"
cd "$repo_root"

work_dir="$(mktemp -d "${TMPDIR:-/tmp}/signalo-backup-tooling.XXXXXX")"
trap 'rm -rf "$work_dir"' EXIT

tests_run=0
tests_failed=0

check() {
  local desc="$1"
  shift
  tests_run=$((tests_run + 1))
  if "$@"; then
    printf 'ok   %s\n' "$desc"
  else
    printf 'FAIL %s\n' "$desc" >&2
    tests_failed=$((tests_failed + 1))
  fi
}

assert_eq() {
  [[ "$1" == "$2" ]] || {
    printf '  expected: %s\n  actual:   %s\n' "$2" "$1" >&2
    return 1
  }
}

assert_nonzero() { [[ "$1" -ne 0 ]]; }

assert_le() {
  [[ "$1" -le "$2" ]] || {
    printf '  %s is not <= %s\n' "$1" "$2" >&2
    return 1
  }
}

assert_contains() {
  [[ "$1" == *"$2"* ]] || {
    printf '  %q does not contain %q\n' "$1" "$2" >&2
    return 1
  }
}

assert_not_contains() {
  [[ "$1" != *"$2"* ]] || {
    printf '  %q unexpectedly contains %q\n' "$1" "$2" >&2
    return 1
  }
}

assert_empty_file() { [[ ! -s "$1" ]]; }

assert_file_exists() { [[ -f "$1" ]]; }

assert_file_missing() { [[ ! -e "$1" ]]; }

# --- 0. syntax of every shell script --------------------------------------
bash_syntax_ok() { bash -n "$1"; }
for script in scripts/*.sh; do
  check "bash -n $script" bash_syntax_ok "$script"
done

# --- helpers --------------------------------------------------------------
make_dump() { # dir timestamp
  local dir="$1" ts="$2" name="signalo-$2.dump"
  printf 'dump payload %s\n' "$ts" >"$dir/$name"
  (cd "$dir" && sha256sum "$name" >"$name.sha256")
}

is_dump_name() {
  [[ "${1##*/}" =~ ^signalo(-[A-Za-z0-9_]+)?-[0-9]{8}T[0-9]{6}Z\.dump$ ]]
}

count_dumps() { # only names matching the db-backup.sh scheme
  local dir="$1" n=0 f
  for f in "$dir"/*.dump; do
    [[ -e "$f" ]] || continue
    is_dump_name "$f" || continue
    n=$((n + 1))
  done
  printf '%s' "$n"
}

sidecars_consistent() { # every kept dump has its sidecar and vice versa
  local dir="$1" f
  for f in "$dir"/*.dump; do
    [[ -e "$f" ]] || continue
    is_dump_name "$f" || continue
    [[ -f "$f.sha256" ]] || return 1
  done
  for f in "$dir"/*.dump.sha256; do
    [[ -e "$f" ]] || continue
    [[ -f "${f%.sha256}" ]] || return 1
  done
}

# --- 1. retention pruning -------------------------------------------------
prune_dir="$work_dir/prune-default"
mkdir -p "$prune_dir"
oldest_file=""
newest_file=""
for i in $(seq 500 -1 0); do
  ts="$(date -u -d "-$i days" +%Y%m%dT%H%M%SZ)"
  make_dump "$prune_dir" "$ts"
  [[ -n "$oldest_file" ]] || oldest_file="$prune_dir/signalo-$ts.dump"
  newest_file="$prune_dir/signalo-$ts.dump"
  # Extra snapshots on the same day (per-deploy dumps) must not inflate the set.
  if ((i % 37 == 0)); then
    make_dump "$prune_dir" "${ts:0:8}T000001Z"
  fi
done
# Files that must never be pruned: not our naming scheme.
printf 'manual copy\n' >"$prune_dir/manual.dump"
printf 'encrypted copy\n' >"$prune_dir/signalo-20260101T000000Z.dump.age"
printf 'not a dump\n' >"$prune_dir/signalo-not-a-dump.dump"
printf 'notes\n' >"$prune_dir/notes.txt"
mkdir "$prune_dir/subdir"

prune_rc=0
prune_out="$(BACKUP_DIR="$prune_dir" bash scripts/db-backup-prune.sh 2>&1)" || prune_rc=$?
check "prune exits 0" assert_eq "$prune_rc" 0
check "default policy keeps at most 7+4+12 dumps" assert_le "$(count_dumps "$prune_dir")" 23
check "default policy fills all tiers" assert_contains "$prune_out" "tiers: daily=7/7 weekly=4/4 monthly=12/12"
check "newest dump is kept" assert_file_exists "$newest_file"
check "oldest dump is pruned" assert_file_missing "$oldest_file"
check "kept dumps and sidecars stay paired" sidecars_consistent "$prune_dir"
check "non-matching manual.dump is kept" assert_file_exists "$prune_dir/manual.dump"
check "non-matching encrypted copy is kept" assert_file_exists "$prune_dir/signalo-20260101T000000Z.dump.age"
check "non-matching signalo-not-a-dump.dump is kept" assert_file_exists "$prune_dir/signalo-not-a-dump.dump"
check "non-matching notes.txt is kept" assert_file_exists "$prune_dir/notes.txt"
check "subdirectory is kept" test -d "$prune_dir/subdir"

# Dry-run changes nothing.
dry_dir="$work_dir/prune-dry"
mkdir -p "$dry_dir"
for i in $(seq 40 -1 0); do
  make_dump "$dry_dir" "$(date -u -d "-$i days" +%Y%m%dT%H%M%SZ)"
done
dry_before="$(count_dumps "$dry_dir")"
dry_out="$(BACKUP_DIR="$dry_dir" bash scripts/db-backup-prune.sh --dry-run 2>&1)"
check "dry-run deletes nothing" assert_eq "$(count_dumps "$dry_dir")" "$dry_before"
check "dry-run reports WOULD_PRUNE" assert_contains "$dry_out" "WOULD_PRUNE"
check "dry-run reports dry-run mode" assert_contains "$dry_out" "dry-run: yes"

# Configurable quotas are hard caps (N+1 deployments -> <= policy count).
quota_dir="$work_dir/prune-quota"
mkdir -p "$quota_dir"
quota_newest=""
for i in $(seq 100 -1 0); do
  ts="$(date -u -d "-$i days" +%Y%m%dT%H%M%SZ)"
  make_dump "$quota_dir" "$ts"
  quota_newest="$quota_dir/signalo-$ts.dump"
done
BACKUP_RETENTION_DAILY=2 BACKUP_RETENTION_WEEKLY=1 BACKUP_RETENTION_MONTHLY=1 \
  BACKUP_DIR="$quota_dir" bash scripts/db-backup-prune.sh >/dev/null
check "custom policy 2/1/1 keeps at most 4 dumps" assert_le "$(count_dumps "$quota_dir")" 4
check "custom policy keeps the newest dump" assert_file_exists "$quota_newest"

# A lone (newest) dump is never pruned.
single_dir="$work_dir/prune-single"
mkdir -p "$single_dir"
make_dump "$single_dir" "20260101T000000Z"
BACKUP_DIR="$single_dir" bash scripts/db-backup-prune.sh >/dev/null
check "single newest dump is never pruned" assert_file_exists "$single_dir/signalo-20260101T000000Z.dump"
check "single dump keeps its sidecar" assert_file_exists "$single_dir/signalo-20260101T000000Z.dump.sha256"

# The <database> name variant written by BACKUP_DATABASE=... is recognized too.
db_dir="$work_dir/prune-dbname"
mkdir -p "$db_dir"
db_newest=""
for i in $(seq 30 -1 0); do
  ts="$(date -u -d "-$i days" +%Y%m%dT%H%M%SZ)"
  name="signalo-signalo_test-$ts.dump"
  printf 'db dump %s\n' "$ts" >"$db_dir/$name"
  (cd "$db_dir" && sha256sum "$name" >"$name.sha256")
  db_newest="$db_dir/$name"
done
BACKUP_DIR="$db_dir" bash scripts/db-backup-prune.sh >/dev/null
check "database-name variant is pruned and bounded" assert_le "$(count_dumps "$db_dir")" 23
check "database-name variant keeps the newest dump" assert_file_exists "$db_newest"
check "database-name variant keeps sidecars paired" sidecars_consistent "$db_dir"

# Missing directory is a no-op, not an error (cron-friendly).
missing_rc=0
BACKUP_DIR="$work_dir/does-not-exist" bash scripts/db-backup-prune.sh >/dev/null 2>&1 || missing_rc=$?
check "missing BACKUP_DIR is a no-op" assert_eq "$missing_rc" 0

# --- 1b. db-backup.sh writes the sidecar and prunes afterwards -----------
# docker is stubbed: pg_dump emits fake archive bytes and the TOC check just
# consumes stdin. The real backup script logic (temp file, rename, sidecar,
# prune call) runs unmodified.
backup_run_dir="$work_dir/backup-run"
backup_bin="$work_dir/backup-bin"
mkdir -p "$backup_run_dir" "$backup_bin"
{
  echo "POSTGRES_USER=test_user"
  echo "POSTGRES_PASSWORD=not-a-real-secret"
  echo "POSTGRES_DB=signalo"
} >"$work_dir/backup.env"
cat >"$backup_bin/docker" <<'EOF'
#!/usr/bin/env bash
case "$*" in
  *pg_dump*) printf 'FAKE CUSTOM FORMAT DUMP\n' ;;
  *pg_restore*) cat >/dev/null ;;
  *) exit 1 ;;
esac
EOF
chmod +x "$backup_bin/docker"
for i in $(seq 30 -1 1); do
  make_dump "$backup_run_dir" "$(date -u -d "-$i days" +%Y%m%dT%H%M%SZ)"
done
backup_rc=0
backup_out="$(env ENV_FILE="$work_dir/backup.env" COMPOSE_FILE="$work_dir/compose.yml" \
  BACKUP_DIR="$backup_run_dir" PATH="$backup_bin:$PATH" bash scripts/db-backup.sh 2>&1)" || backup_rc=$?
check "db-backup.sh exits 0 with the stubbed docker" assert_eq "$backup_rc" 0
check "db-backup.sh reports BACKUP_OK" assert_contains "$backup_out" "BACKUP_OK"
check "db-backup.sh reports the checksum sidecar" assert_contains "$backup_out" "checksum:"
new_dump="$(find "$backup_run_dir" -maxdepth 1 -type f -name 'signalo-*.dump' -printf '%T@ %p\n' | sort -n | tail -1 | cut -d' ' -f2-)"
check "new dump exists" assert_file_exists "$new_dump"
check "new dump has a sha256 sidecar" assert_file_exists "$new_dump.sha256"
check "sidecar verifies" bash -c 'cd "$(dirname "$1")" && sha256sum -c --quiet "$(basename "$1").sha256"' _ "$new_dump"
check "backup run pruned the directory to <= 23 dumps" assert_le "$(count_dumps "$backup_run_dir")" 23
check "prune summary is in the backup output" assert_contains "$backup_out" "BACKUP_PRUNE_OK"

# --- 2. restore checksum verification ------------------------------------
restore_dir="$work_dir/restore"
fake_bin="$work_dir/bin"
mkdir -p "$restore_dir" "$fake_bin"
env_file="$restore_dir/env"
{
  echo "POSTGRES_USER=test_user"
  echo "POSTGRES_PASSWORD=not-a-real-secret"
  echo "POSTGRES_DB=signalo"
} >"$env_file"
chmod 600 "$env_file"

cat >"$fake_bin/docker" <<'EOF'
#!/usr/bin/env bash
printf 'docker %s\n' "$*" >>"${DOCKER_LOG:?DOCKER_LOG is required}"
exit "${FAKE_DOCKER_EXIT:-1}"
EOF
chmod +x "$fake_bin/docker"

make_dump "$restore_dir" "20260101T000000Z"
dump="$restore_dir/signalo-20260101T000000Z.dump"
sidecar="$dump.sha256"

restore_rc=0
restore_out=""
run_restore() { # docker-log [VAR=value ...]
  local log="$1"
  shift
  : >"$log"
  restore_rc=0
  restore_out="$(env DOCKER_LOG="$log" ENV_FILE="$env_file" PATH="$fake_bin:$PATH" "$@" \
    bash scripts/db-restore.sh "$dump" --target-db signalo_restore_check --recreate --yes 2>&1)" || restore_rc=$?
}

# Tampered byte with a matching sidecar: abort before any database command.
printf 'tampered\n' >>"$dump"
run_restore "$work_dir/docker-tampered.log"
check "tampered dump exits non-zero" assert_nonzero "$restore_rc"
check "tampered dump reports SHA-256 mismatch" assert_contains "$restore_out" "SHA-256 mismatch"
check "tampered dump never invokes docker (no DROP/restore)" assert_empty_file "$work_dir/docker-tampered.log"

# Rebuild a valid dump + sidecar.
printf 'valid dump payload\n' >"$dump"
(cd "$restore_dir" && sha256sum "$(basename "$dump")" >"$(basename "$dump").sha256")

# Missing sidecar: refuse by default.
rm -f "$sidecar"
run_restore "$work_dir/docker-missing-sidecar.log"
check "missing sidecar exits non-zero" assert_nonzero "$restore_rc"
check "missing sidecar is explained" assert_contains "$restore_out" "checksum sidecar not found"
check "missing sidecar never invokes docker" assert_empty_file "$work_dir/docker-missing-sidecar.log"

# Explicit override still runs the pg_restore --list TOC check before anything else.
run_restore "$work_dir/docker-override.log" RESTORE_SKIP_CHECKSUM=1 FAKE_DOCKER_EXIT=1
check "RESTORE_SKIP_CHECKSUM reaches the TOC check" grep -q 'pg_restore --list' "$work_dir/docker-override.log"
check "override never reaches a DROP" assert_not_contains "$(cat "$work_dir/docker-override.log")" "DROP DATABASE"

# Valid checksum: TOC check still runs and a TOC failure never reaches a DROP.
(cd "$restore_dir" && sha256sum "$(basename "$dump")" >"$(basename "$dump").sha256")
run_restore "$work_dir/docker-toc.log" FAKE_DOCKER_EXIT=1
check "valid checksum passes verification" assert_contains "$restore_out" "checksum OK"
check "TOC is still verified after the checksum" grep -q 'pg_restore --list' "$work_dir/docker-toc.log"
check "TOC failure never reaches a DROP" assert_not_contains "$(cat "$work_dir/docker-toc.log")" "DROP DATABASE"

# Malformed sidecar is rejected.
printf 'not-a-sha256\n' >"$sidecar"
run_restore "$work_dir/docker-malformed.log"
check "malformed sidecar exits non-zero" assert_nonzero "$restore_rc"
check "malformed sidecar is explained" assert_contains "$restore_out" "malformed checksum sidecar"
check "malformed sidecar never invokes docker" assert_empty_file "$work_dir/docker-malformed.log"

# --- 3. deploy flock serialization ---------------------------------------
lock_root="$work_dir/flock"
mkdir -p "$lock_root/bin" "$lock_root/deploy/.git" "$lock_root/deploy/scripts"
cp scripts/deploy-staging.sh "$lock_root/deploy/scripts/deploy-staging.sh"
cat >"$lock_root/bin/git" <<'EOF'
#!/usr/bin/env bash
# Stub git: log START/END around a sleep so overlapping deploys are visible.
printf '%s START %s\n' "$(date +%s%N)" "$$" >>"${GIT_LOG:?GIT_LOG is required}"
sleep "${FAKE_GIT_SLEEP:-0.4}"
printf '%s END %s\n' "$(date +%s%N)" "$$" >>"$GIT_LOG"
exit 0
EOF
chmod +x "$lock_root/bin/git"

no_overlap() {
  local log="$1" active="" _ event pid
  while read -r _ event pid; do
    case "$event" in
      START)
        [[ -z "$active" ]] || return 1
        active="$pid"
        ;;
      END)
        [[ "$active" == "$pid" ]] || return 1
        active=""
        ;;
    esac
  done <"$log"
  [[ -z "$active" ]]
}

git_log="$lock_root/git.log"
: >"$git_log"
deploy_env=(
  DEPLOY_DIR="$lock_root/deploy"
  DEPLOY_LOCK_FILE="$lock_root/deploy.lock"
  DEPLOY_LOCK_WAIT=20
  PATH="$lock_root/bin:$PATH"
  GIT_LOG="$git_log"
  FAKE_GIT_SLEEP=0.4
)
env "${deploy_env[@]}" bash "$lock_root/deploy/scripts/deploy-staging.sh" >"$lock_root/first.log" 2>&1 &
first_pid=$!
sleep 0.25
env "${deploy_env[@]}" bash "$lock_root/deploy/scripts/deploy-staging.sh" >"$lock_root/second.log" 2>&1 &
second_pid=$!
first_rc=0
second_rc=0
wait "$first_pid" || first_rc=$?
wait "$second_pid" || second_rc=$?
check "first deploy ran" assert_contains "$(cat "$lock_root/first.log")" "deploy lock acquired"
check "second deploy ran after waiting" assert_contains "$(cat "$lock_root/second.log")" "deploy lock acquired"
check "concurrent deploys never overlap (flock serialized)" no_overlap "$git_log"
check "both deploys executed git work" assert_eq "$(wc -l <"$git_log" | tr -d ' ')" 12

# A second deploy fails fast (exit 75) when the wait times out, with a clear message.
: >"$git_log"
env "${deploy_env[@]}" FAKE_GIT_SLEEP=1 bash "$lock_root/deploy/scripts/deploy-staging.sh" >"$lock_root/holder.log" 2>&1 &
holder_pid=$!
sleep 0.25
timeout_rc=0
started_at="$(date +%s%N)"
env "${deploy_env[@]}" DEPLOY_LOCK_WAIT=1 FAKE_GIT_SLEEP=1 \
  bash "$lock_root/deploy/scripts/deploy-staging.sh" >"$lock_root/timeout.log" 2>&1 || timeout_rc=$?
elapsed_ms="$((( $(date +%s%N) - started_at) / 1000000))"
wait "$holder_pid" || true
check "lock timeout exits 75" assert_eq "$timeout_rc" 75
check "lock timeout explains itself" assert_contains "$(cat "$lock_root/timeout.log")" "timed out"
check "lock timeout is bounded (< 5s)" assert_le "$elapsed_ms" 5000

# --- summary --------------------------------------------------------------
printf '\n%d checks, %d failed\n' "$tests_run" "$tests_failed"
if ((tests_failed > 0)); then
  printf 'BACKUP_TOOLING_TESTS_FAILED\n' >&2
  exit 1
fi
printf 'BACKUP_TOOLING_TESTS_OK\n'
