#!/usr/bin/env bash
# Deploy the signalo.avyd.ir staging stack on the server itself.
#
# Used by scripts/staging-host-setup.sh (one-time) and by the GitHub Actions
# CD workflow (.github/workflows/deploy-staging.yml) over SSH. It assumes the
# host nginx vhost and infra/.env already exist (host-setup owns those); this
# script only updates code and rebuilds/restarts containers:
#
#   git fetch + ff-only pull  ->  recreate postgres/redis with the current
#   compose config (healthy)   ->  backup (if postgres is running)
#   -> build api/web/worker/migrate(tools) -> migrate + seed
#   -> up --wait (staging overlay: host nginx in front, loopback ports)
#   -> health checks
#
# Environment overrides:
#   DEPLOY_DIR          checkout to deploy (default /root/srv/signalo)
#   DEPLOY_BRANCH       branch to deploy (default main)
#   DEPLOY_LOCK_FILE    flock file serializing deploys
#                       (default /run/lock/signalo-deploy.lock)
#   DEPLOY_LOCK_WAIT    seconds to wait for a concurrent deploy (default 1800)
#   ALLOW_FETCH_FAIL=1  warn instead of failing when git fetch fails
#                       (first run from a local copy before the server has a
#                       working GitHub deploy key; never set this for CI)
#   MIGRATION_SAFE_WINDOW=1
#                       maintenance window for lock-risky migrations: stop
#                       api/worker right before `migrate`; the following
#                       `up --wait` brings them back with the new code.
#                       Default 0 keeps the current CD behavior unchanged.
#
# The script never prints infra/.env contents or any other secret.
set -euo pipefail

deploy_dir="${DEPLOY_DIR:-/root/srv/signalo}"
branch="${DEPLOY_BRANCH:-main}"

# --- single-instance lock (issue #33) ------------------------------------
# A manual deploy and a CI deploy can overlap; two concurrent runs would race
# on git pull, migrations and container recreation. Serialize the WHOLE deploy
# (including the pull/re-exec below) with flock on FD 9: the descriptor and
# the lock survive the exec, and the lock is released exactly when the deploy
# process exits. Waiting is chosen over failing fast: the second deploy then
# runs against the already-updated tree instead of dying with an obscure
# error, while DEPLOY_LOCK_WAIT bounds a stuck first deploy (the CI job
# itself times out after 60 minutes).
deploy_lock_file="${DEPLOY_LOCK_FILE:-/run/lock/signalo-deploy.lock}"
deploy_lock_wait="${DEPLOY_LOCK_WAIT:-1800}"
if [[ "${SIGNALO_DEPLOY_LOCKED:-0}" != "1" ]]; then
  if ! command -v flock >/dev/null 2>&1; then
    echo "error: flock not found (util-linux); cannot serialize deploys" >&2
    exit 1
  fi
  if [[ ! -d "$(dirname -- "$deploy_lock_file")" ]]; then
    mkdir -p -- "$(dirname -- "$deploy_lock_file")" || {
      echo "error: cannot create lock directory for $deploy_lock_file" >&2
      exit 1
    }
  fi
  if ! { exec 9>"$deploy_lock_file"; }; then
    echo "error: cannot open lock file $deploy_lock_file" >&2
    exit 1
  fi
  if ! flock -w "$deploy_lock_wait" 9; then
    echo "error: timed out after ${deploy_lock_wait}s waiting for $deploy_lock_file; another deploy is still running" >&2
    exit 75
  fi
  export SIGNALO_DEPLOY_LOCKED=1
  echo "==> deploy lock acquired: $deploy_lock_file"
fi

# --- update code, then re-exec -------------------------------------------
# Re-exec after the pull: when this file itself is replaced by the pull, the
# already-running bash keeps reading the old in-memory script, which can
# corrupt execution halfway through.
if [[ "${1:-}" != "--run-deploy" ]]; then
  if [[ ! -d "$deploy_dir/.git" ]]; then
    echo "error: $deploy_dir is not a git checkout; run scripts/staging-host-setup.sh first" >&2
    exit 1
  fi
  cd "$deploy_dir"
  # A checkout copied from a dev user is not root-owned; trust it explicitly
  # so git does not refuse with "dubious ownership" when run as root.
  if [[ "${EUID}" -eq 0 ]]; then
    git config --global --add safe.directory "$deploy_dir" 2>/dev/null || true
  fi
  # Prefer the read-only server deploy key for GitHub fetches when present.
  if [[ -f /root/.ssh/signalo-server-github ]]; then
    export GIT_SSH_COMMAND="ssh -i /root/.ssh/signalo-server-github -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new"
  fi
  if git fetch origin "$branch"; then
    git checkout "$branch"
    git pull --ff-only origin "$branch"
  elif [[ "${ALLOW_FETCH_FAIL:-0}" == "1" ]]; then
    echo "warning: git fetch failed; deploying the local checkout as-is (ALLOW_FETCH_FAIL=1)" >&2
  else
    echo "error: git fetch failed; refusing to deploy an unknown tree" >&2
    exit 1
  fi
  exec bash "$deploy_dir/scripts/deploy-staging.sh" --run-deploy
fi

cd "$deploy_dir"

env_file="infra/.env"
compose_files=(-f infra/compose.yml -f infra/compose.staging.yml)
compose_cmd=(docker compose --env-file "$env_file" "${compose_files[@]}")

if [[ ! -f "$env_file" ]]; then
  echo "error: missing $env_file; create it on the server (see docs/guides/SAAS_STAGING_FA.md), never commit it" >&2
  exit 1
fi

# Issue #21 self-migration: a pre-#21 staging env has no RUNTIME_DB_* keys
# and its DATABASE_URL still embeds the owner password. Append/generate
# the runtime password and rewrite only the DATABASE_URL/DIRECT_URL lines
# (owner password and every other secret preserved byte-for-byte) BEFORE
# any compose validation, so the first post-merge deploy needs zero manual
# server steps. The migrate service then bootstraps the runtime role as
# owner before `prisma migrate deploy`. Guarded for ALLOW_FETCH_FAIL runs
# against a pre-#21 local tree, where this script itself is still old.
if [[ -f scripts/ensure-runtime-db-env.sh ]]; then
  echo "==> ensuring runtime DB role keys in $env_file (append-only upgrade)"
  bash scripts/ensure-runtime-db-env.sh "$env_file"
else
  echo "warning: scripts/ensure-runtime-db-env.sh missing (pre-#21 tree?); skipping env upgrade" >&2
fi

# --- host nginx vhost <-> loopback ports (issue #66) ----------------------
# The host vhost proxies to WEB/API_LOOPBACK_PORT from the same infra/.env
# the staging overlay publishes. A drifted vhost silently sends public
# traffic to a port nothing listens on, so assert/regenerate it BEFORE any
# compose up: a mismatch is re-rendered, `nginx -t`-gated and reloaded; if
# that cannot be done safely (e.g. no write access) the deploy aborts here.
if [[ -f scripts/host-nginx-conf.sh ]]; then
  # shellcheck source=scripts/host-nginx-conf.sh
  . scripts/host-nginx-conf.sh
  host_nginx_sync "$PWD" "$env_file"
else
  echo "warning: scripts/host-nginx-conf.sh missing (pre-#66 tree?); skipping host nginx port assertion" >&2
fi

echo "==> validating compose configuration"
"${compose_cmd[@]}" config --quiet

# --- recreate data services with the CURRENT config before backup --------
# Recovery deadlock guard (#28 follow-up): a postgres/redis container created
# by an older compose config can be restart-looping (e.g. the bad #96 caps on
# an existing 0700 data dir) while compose.yml already carries the fix. The
# backup below talks to the RUNNING container, so backing up before any
# recreate deadlocks the deploy: the fixed caps are never applied because the
# backup against the broken container always fails first. Bringing the data
# plane up first recreates any stale-config container in place (same images
# and volumes; a no-op when the config is unchanged and healthy, and it
# creates the containers on a first-ever deploy), and the backup still runs
# before any migration. Fail loudly if postgres/redis cannot become healthy
# with the current config instead of backing up/migrating against a broken
# data-plane container.
echo "==> ensuring postgres/redis run the current compose config (pre-backup recreate)"
if ! "${compose_cmd[@]}" up -d --wait postgres redis; then
  echo "error: postgres/redis did not become healthy with the current compose config; refusing to back up or migrate against a stale/broken data-plane container" >&2
  exit 1
fi

# --- backup before migrate (only when postgres is already running) -------
if [[ -n "$("${compose_cmd[@]}" ps -q postgres 2>/dev/null || true)" ]]; then
  echo "==> backing up postgres before migration"
  BACKUP_DIR="${BACKUP_DIR:-/root/srv/signalo-backups}" ./scripts/db-backup.sh
else
  echo "==> postgres not running yet; skipping pre-deploy backup"
fi

echo "==> building images (api, web, worker, migrate tools)"
"${compose_cmd[@]}" build api web worker migrate

echo "==> starting data plane"
"${compose_cmd[@]}" up -d --wait postgres redis

# --- optional maintenance window (issue #56) ------------------------------
# Lock-risky migrations (ALTER TABLE, SET NOT NULL, non-concurrent index on a
# populated table) can queue behind in-flight API requests, and old code can
# break while it keeps serving during the schema change. Default 0 keeps CD
# behavior unchanged; MIGRATION_SAFE_WINDOW=1 stops the old code first. A
# failed migration leaves api/worker stopped on purpose (fail-closed): read
# the migrate log, forward-fix, rerun migrate, then `up -d --wait`.
if [[ "${MIGRATION_SAFE_WINDOW:-0}" == "1" ]]; then
  echo "==> MIGRATION_SAFE_WINDOW=1: stopping api/worker for the migration window"
  "${compose_cmd[@]}" stop api worker
else
  echo "==> migrating with api/worker running (set MIGRATION_SAFE_WINDOW=1 to stop them first)"
fi

echo "==> applying migrations and idempotent seed"
"${compose_cmd[@]}" --profile tools run --rm migrate

echo "==> starting full staging stack"
"${compose_cmd[@]}" up -d --wait

echo "==> health checks"
api_ready="http://127.0.0.1:${API_LOOPBACK_PORT:-13001}/api/health/ready"
web_login="http://127.0.0.1:${WEB_LOOPBACK_PORT:-13000}/login"
curl -fsS -o /dev/null "$api_ready"
echo "ok: $api_ready"
curl -fsS -o /dev/null "$web_login"
echo "ok: $web_login"

# Public checks go through the host nginx vhost. Warn only: on the very
# first run the operator may still need certbot/reload (host-setup does it).
if curl -fsS -o /dev/null "https://signalo.avyd.ir/healthz" 2>/dev/null; then
  echo "ok: https://signalo.avyd.ir/healthz"
else
  echo "warning: https://signalo.avyd.ir/healthz not reachable yet (host nginx/certbot pending?)" >&2
fi
if curl -fsS -o /dev/null "https://signalo.avyd.ir/api/health/ready" 2>/dev/null; then
  echo "ok: https://signalo.avyd.ir/api/health/ready"
else
  echo "warning: https://signalo.avyd.ir/api/health/ready not reachable yet" >&2
fi

echo "deploy-staging: done ($(git rev-parse --short HEAD 2>/dev/null || echo unknown))"
