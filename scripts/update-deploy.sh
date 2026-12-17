#!/usr/bin/env bash
# Update Signalo from the current branch and redeploy the Docker stack.
#
# What it does, in order:
#   1. selects a working outbound HTTP proxy from PROXY_URL /
#      UPDATE_DEPLOY_PROXIES (or uses direct access when neither is set) and
#      verifies that GitHub, npm, PyPI and Debian are reachable through it
#   2. fetches the latest commit of the *current* branch (through the selected
#      proxy when one is used) and fast-forwards the worktree
#   3. builds the api, web, worker and migrate(tools) images with the proxy injected only as a
#      build argument
#   4. runs the one-shot migration/seed service
#   5. starts the stack and waits for every healthcheck
#   6. verifies nginx + API health, then removes every temporary proxy setting
#
# No proxy host is hardcoded. The proxy is never written to infra/.env,
# .git/config or the Docker daemon: it only exists in this process environment
# and in --build-arg values, so it disappears when the script exits (and is
# explicitly unset before the summary).
#
# NOTE: `docker compose build` and `docker compose up` may ask dockerd to pull
# base/runtime images. dockerd does not inherit this process's proxy variables.
# Required images are expected to be cached; if a pull fails, configure the
# Docker daemon proxy separately (this script intentionally does not edit it).
#
# Usage:
#   ./scripts/update-deploy.sh
#   CHECK_ONLY=1 ./scripts/update-deploy.sh   # proxy + fetch + compose preflight only
#   ALLOW_DIRTY=1 ./scripts/update-deploy.sh  # allow tracked local changes (not recommended)
#   GIT_RESET_HARD=1 ./scripts/update-deploy.sh # reset local branch to remote (destructive)
#
# Optional overrides:
#   PROXY_URL=http://host:port
#       Use one explicit proxy.
#   UPDATE_DEPLOY_PROXIES="http://a:3128 http://b:8888"
#       Ordered proxy candidates, space- and/or comma-separated.
#   GIT_FETCH_URL=https://...
#       Fetch from an explicit URL (useful for private repos).
#
# When neither PROXY_URL nor UPDATE_DEPLOY_PROXIES is set, direct access is
# tested and the script stops with guidance if GitHub/npm/PyPI/Debian are
# unreachable. These are process-local settings on purpose: do NOT put them in
# infra/.env (the HTTP(S)_PROXY keys there are runtime worker configuration).
#
# Run it as the owner of the checkout (on the server: root). It must be able to
# talk to the Docker daemon and must be able to write infra/.env and infra/certs.

set -Eeuo pipefail

# Internal Compose names must never go through the proxy. This list is used for
# the fetch/build phases; it is not written to infra/.env.
readonly NO_PROXY_VALUE="localhost,127.0.0.1,::1,postgres,redis,api,web,nginx,mailpit,migrate,host.docker.internal"

# Endpoints that the build actually needs. A proxy is considered usable only if
# all of them answer, so we fail before a long build rather than halfway through.
readonly PROXY_CHECKS=(
  "https://github.com/"
  "https://registry.npmjs.org/-/ping"
  "https://pypi.org/simple/pip/"
  "https://deb.debian.org/debian/README"
)

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(git -C "$SCRIPT_DIR" rev-parse --show-toplevel 2>/dev/null || true)"
if [ -z "$REPO_ROOT" ]; then
  REPO_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"
fi
readonly REPO_ROOT

readonly ENV_FILE="$REPO_ROOT/infra/.env"
readonly COMPOSE_FILE="$REPO_ROOT/infra/compose.yml"
readonly ENV_HELPER="$REPO_ROOT/scripts/gen-env.sh"
readonly CERT_HELPER="$REPO_ROOT/scripts/dev-certs.sh"

PROXY=""
PROXY_ACTIVE=0
ORIG_NO_PROXY="${NO_PROXY-}"
ORIG_no_proxy="${no_proxy-}"
ORIG_NO_PROXY_SET="${NO_PROXY+x}"
ORIG_no_proxy_SET="${no_proxy+x}"

BRANCH=""
REMOTE=""
LOCAL_REF=""
REMOTE_REF=""
BEHIND=0
AHEAD=0

log() { printf '\n==> %s\n' "$*"; }
info() { printf '    %s\n' "$*"; }
warn() { printf 'warning: %s\n' "$*" >&2; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

trap 'rc=$?; printf "\nerror: command failed (exit %d) at line %d: %s\n" "$rc" "$LINENO" "$BASH_COMMAND" >&2' ERR

# Remove only the proxy values this script added. Original NO_PROXY/no_proxy
# values (if any) are restored; all other proxy variables are unset.
remove_proxy() {
  set +e
  if [ "${PROXY_ACTIVE:-0}" != "1" ]; then
    set -e
    return 0
  fi

  unset http_proxy https_proxy HTTP_PROXY HTTPS_PROXY ALL_PROXY all_proxy ftp_proxy FTP_PROXY

  if [ "${ORIG_NO_PROXY_SET:-}" = "x" ]; then
    export NO_PROXY="$ORIG_NO_PROXY"
  else
    unset NO_PROXY
  fi

  if [ "${ORIG_no_proxy_SET:-}" = "x" ]; then
    export no_proxy="$ORIG_no_proxy"
  else
    unset no_proxy
  fi

  PROXY_ACTIVE=0
  set -e
  printf '\n==> Temporary update proxy removed (no proxy settings remain from this run).\n'
}

on_exit() {
  local rc=$?
  trap - EXIT INT TERM
  remove_proxy || true
  exit "$rc"
}
trap on_exit EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Prevent two deployments from racing each other on the same host.
if command -v flock >/dev/null 2>&1; then
  LOCK_FILE="${TMPDIR:-/tmp}/signalo-update-deploy.lock"
  exec 9>"$LOCK_FILE"
  flock -n 9 || die "another update-deploy run is already in progress ($LOCK_FILE)"
fi

require_command() {
  command -v "$1" >/dev/null 2>&1 || die "required command not found: $1"
}

# curl with every inherited proxy variable stripped. Extra curl arguments are
# passed through (--proxy for proxy mode, nothing for direct mode).
clean_curl() {
  env -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY \
      -u ALL_PROXY -u all_proxy -u NO_PROXY -u no_proxy \
      curl -fsSL --connect-timeout 8 --max-time 25 -o /dev/null "$@" >/dev/null 2>&1
}

proxy_check() {
  clean_curl --proxy "$1" "$2"
}

direct_check() {
  clean_curl "$1"
}

select_proxy() {
  local -a candidates=()
  local candidate url attempt

  if [ -n "${PROXY_URL:-}" ]; then
    candidates=("$PROXY_URL")
    info "PROXY_URL override in use"
  elif [ -n "${UPDATE_DEPLOY_PROXIES:-}" ]; then
    # Space- and/or comma-separated candidates, in priority order.
    read -r -a candidates <<< "${UPDATE_DEPLOY_PROXIES//,/ }"
    [ "${#candidates[@]}" -gt 0 ] \
      || die "UPDATE_DEPLOY_PROXIES is set but contains no proxy URL"
    info "${#candidates[@]} proxy candidate(s) from UPDATE_DEPLOY_PROXIES"
  fi

  if [ "${#candidates[@]}" -eq 0 ]; then
    log "No proxy configured; testing direct access"
    for url in "${PROXY_CHECKS[@]}"; do
      direct_check "$url" \
        || die "cannot reach $url directly; set PROXY_URL or UPDATE_DEPLOY_PROXIES (see docs/guides/SAAS_OPERATIONS_FA.md)"
    done
    PROXY=""
    info "direct access is usable for git, npm, PyPI and Debian"
    return 0
  fi

  for candidate in "${candidates[@]}"; do
    log "Testing proxy $candidate"

    for attempt in 1 2; do
      local all_ok=1

      for url in "${PROXY_CHECKS[@]}"; do
        if ! proxy_check "$candidate" "$url"; then
          info "unreachable through proxy: $url"
          all_ok=0
          break
        fi
      done

      if [ "$all_ok" = "1" ]; then
        PROXY="$candidate"
        info "proxy is usable for git, npm, PyPI and Debian (attempt $attempt)"
        return 0
      fi

      info "proxy check failed (attempt $attempt)"
      sleep 1
    done
  done

  die "none of the configured proxies is usable; refusing to continue"
}

activate_proxy() {
  if [ -z "$PROXY" ]; then
    info "no proxy active for this run (direct access)"
    return 0
  fi

  export http_proxy="$PROXY"
  export https_proxy="$PROXY"
  export HTTP_PROXY="$PROXY"
  export HTTPS_PROXY="$PROXY"
  export ALL_PROXY="$PROXY"
  export all_proxy="$PROXY"
  export ftp_proxy="$PROXY"
  export FTP_PROXY="$PROXY"
  export no_proxy="$NO_PROXY_VALUE"
  export NO_PROXY="$NO_PROXY_VALUE"
  PROXY_ACTIVE=1
}

detect_branch() {
  BRANCH="$(git -C "$REPO_ROOT" symbolic-ref --quiet --short HEAD 2>/dev/null || true)"
  [ -n "$BRANCH" ] || die "HEAD is detached; check out a branch before running this script"

  REMOTE="$(git -C "$REPO_ROOT" config --get "branch.$BRANCH.remote" 2>/dev/null || true)"
  if [ -z "$REMOTE" ] || [ "$REMOTE" = "." ]; then
    REMOTE=origin
  fi

  git -C "$REPO_ROOT" remote get-url "$REMOTE" >/dev/null 2>&1 \
    || die "branch '$BRANCH' has no usable remote named '$REMOTE'"

  LOCAL_REF="refs/heads/$BRANCH"
  REMOTE_REF="refs/remotes/$REMOTE/$BRANCH"
}

# Convert SSH remotes to HTTPS so an HTTP proxy can actually be used. The
# origin remote stays SSH for normal developer use; only this fetch is
# rewritten, and only when a proxy is in use (direct mode keeps SSH auth).
to_https_url() {
  local url="$1"

  if [[ $url =~ ^git@([^:]+):(.+)$ ]]; then
    printf 'https://%s/%s\n' "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}"
  elif [[ $url =~ ^ssh://git@([^/]+)/(.+)$ ]]; then
    printf 'https://%s/%s\n' "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}"
  elif [[ $url =~ ^ssh://([^/]+)/(.+)$ ]]; then
    printf 'https://%s/%s\n' "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}"
  else
    printf '%s\n' "$url"
  fi
}

check_worktree() {
  local tracked untracked

  tracked="$(git -C "$REPO_ROOT" status --porcelain --untracked-files=no)"
  if [ -n "$tracked" ]; then
    if [ "${ALLOW_DIRTY:-0}" != "1" ]; then
      printf '%s\n' "$tracked" >&2
      die "tracked working-tree changes detected; commit/stash them or set ALLOW_DIRTY=1"
    fi
    warn "ALLOW_DIRTY=1: building from a modified worktree, not exactly $REMOTE/$BRANCH"
  fi

  # Ignore this script itself; it is untracked until committed and is not part
  # of any image. Other untracked files may end up in the build context.
  untracked="$(git -C "$REPO_ROOT" ls-files --others --exclude-standard \
    | grep -vE '(^|/)update-deploy\.sh$' || true)"
  if [ -n "$untracked" ]; then
    warn "untracked files are present and may be copied into the Docker build context"
  fi
}

fetch_latest() {
  local origin_url fetch_url current remote_commit
  local -a git_proxy_args=()

  if [ -n "$PROXY" ]; then
    git_proxy_args=(-c "http.proxy=$PROXY" -c "https.proxy=$PROXY")
  fi

  origin_url="$(git -C "$REPO_ROOT" remote get-url "$REMOTE")"
  if [ -n "${GIT_FETCH_URL:-}" ]; then
    fetch_url="$GIT_FETCH_URL"
  elif [ -n "$PROXY" ]; then
    fetch_url="$(to_https_url "$origin_url")"
  else
    fetch_url="$origin_url"
  fi

  log "Fetching $REMOTE/$BRANCH${PROXY:+ through proxy}"
  GIT_TERMINAL_PROMPT=0 git -C "$REPO_ROOT" "${git_proxy_args[@]}" \
    fetch --prune --no-tags "$fetch_url" \
    "+$LOCAL_REF:$REMOTE_REF"

  git -C "$REPO_ROOT" rev-parse --verify --quiet "$REMOTE_REF" >/dev/null \
    || die "remote branch $REMOTE/$BRANCH was not found"

  current="$(git -C "$REPO_ROOT" rev-parse --short "$LOCAL_REF")"
  remote_commit="$(git -C "$REPO_ROOT" rev-parse --short "$REMOTE_REF")"
  BEHIND="$(git -C "$REPO_ROOT" rev-list --count "$LOCAL_REF..$REMOTE_REF")"
  AHEAD="$(git -C "$REPO_ROOT" rev-list --count "$REMOTE_REF..$LOCAL_REF")"

  info "local  $BRANCH: $current"
  info "remote $REMOTE/$BRANCH: $remote_commit"
  info "commits to apply: $BEHIND; local-only commits: $AHEAD"
}

apply_update() {
  if [ "$AHEAD" != "0" ] && [ "${GIT_RESET_HARD:-0}" != "1" ]; then
    die "local branch has $AHEAD commit(s) that are not on $REMOTE/$BRANCH; push/rebase them or set GIT_RESET_HARD=1"
  fi

  if [ "${GIT_RESET_HARD:-0}" = "1" ]; then
    warn "GIT_RESET_HARD=1: discarding local commits and tracked changes"
    git -C "$REPO_ROOT" reset --hard "$REMOTE_REF"
  else
    git -C "$REPO_ROOT" merge --ff-only "$REMOTE_REF"
  fi

  if [ -f "$REPO_ROOT/.gitmodules" ]; then
    local -a git_proxy_args=()
    if [ -n "$PROXY" ]; then
      git_proxy_args=(-c "http.proxy=$PROXY" -c "https.proxy=$PROXY")
    fi
    log "Updating git submodules${PROXY:+ through proxy}"
    git -C "$REPO_ROOT" "${git_proxy_args[@]}" submodule sync --recursive
    git -C "$REPO_ROOT" "${git_proxy_args[@]}" submodule update --init --recursive
  fi
}

docker_preflight() {
  require_command docker
  require_command curl
  require_command git
  require_command awk
  docker info >/dev/null 2>&1 \
    || die "cannot reach the Docker daemon (run as root or add this user to the docker group)"
  docker compose version >/dev/null 2>&1 \
    || die "the docker compose plugin is not available"
}

ensure_env_file() {
  local project

  if [ -f "$ENV_FILE" ]; then
    info "using $ENV_FILE"
    # Issue #21: upgrade a pre-#21 env in place (append a generated
    # RUNTIME_DB_PASSWORD when absent; rewrite only DATABASE_URL /
    # DIRECT_URL, preserving the owner password and all other secrets).
    # Check-only mode must not modify files, so it only warns here; the
    # normal run performs the upgrade before compose validation and the
    # migrate service bootstraps the runtime role as owner.
    if [ -f "$REPO_ROOT/scripts/ensure-runtime-db-env.sh" ]; then
      if [ "${CHECK_ONLY:-0}" = "1" ]; then
        if ! grep -q '^RUNTIME_DB_PASSWORD=' "$ENV_FILE"; then
          warn "infra/.env predates the runtime DB role (#21); a normal run will append RUNTIME_DB_PASSWORD and rewrite DATABASE_URL/DIRECT_URL"
        fi
      else
        bash "$REPO_ROOT/scripts/ensure-runtime-db-env.sh" "$ENV_FILE"
      fi
    fi
    return 0
  fi

  project="${COMPOSE_PROJECT_NAME:-$(awk '/^name:[[:space:]]*/{print $2; exit}' "$COMPOSE_FILE")}"
  [ -n "$project" ] || project="$(basename "$REPO_ROOT")"

  # Generating new secrets while the old database volume exists would lock the
  # existing Postgres data out. Never do that silently.
  if docker volume inspect "${project}_pgdata" >/dev/null 2>&1; then
    die "infra/.env is missing but volume ${project}_pgdata exists; restore the original infra/.env instead of generating new secrets"
  fi

  if [ "${CHECK_ONLY:-0}" = "1" ]; then
    die "infra/.env is missing; run the script normally once to generate it"
  fi

  log "Creating infra/.env with random local secrets"
  bash "$ENV_HELPER"
}

ensure_certs() {
  if [ "${CHECK_ONLY:-0}" = "1" ]; then
    if [ -f "$REPO_ROOT/infra/certs/fullchain.pem" ] && [ -f "$REPO_ROOT/infra/certs/privkey.pem" ]; then
      info "TLS certificates already present"
    else
      warn "TLS certificates are missing (check-only mode will not create them)"
    fi
    return 0
  fi

  log "Ensuring local TLS certificates"
  bash "$CERT_HELPER"
}

check_image_proxy_leak() {
  local image envs

  [ -n "$PROXY" ] || return 0

  for image in signalo-api:local signalo-api-tools:local signalo-web:local signalo-worker:local; do
    docker image inspect "$image" >/dev/null 2>&1 || continue
    envs="$(docker image inspect "$image" --format '{{range .Config.Env}}{{println .}}{{end}}')"
    if [[ "$envs" == *"$PROXY"* ]]; then
      die "the update proxy leaked into image $image; refusing to start the stack"
    fi
  done
}

main() {
  require_command curl
  require_command git

  [ -f "$COMPOSE_FILE" ] || die "Compose file not found: $COMPOSE_FILE"

  log "Selecting an outbound proxy"
  select_proxy
  activate_proxy

  docker_preflight

  cd "$REPO_ROOT"
  detect_branch
  check_worktree

  log "Updating branch $BRANCH"
  fetch_latest

  if [ "${CHECK_ONLY:-0}" = "1" ]; then
    ensure_env_file
    ensure_certs
    log "Validating Compose configuration"
    docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" config --quiet
    log "Check-only mode complete; only remote-tracking refs were refreshed (no worktree, image or container changes)"
    return 0
  fi

  apply_update

  ensure_env_file
  ensure_certs

  export DOCKER_BUILDKIT="${DOCKER_BUILDKIT:-1}"
  info "DOCKER_BUILDKIT=$DOCKER_BUILDKIT"

  COMPOSE=(docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE")

  log "Validating Compose configuration"
  "${COMPOSE[@]}" config --quiet

  local -a build_proxy_args=()
  if [ -n "$PROXY" ]; then
    build_proxy_args=(
      --build-arg "http_proxy=$PROXY"
      --build-arg "https_proxy=$PROXY"
      --build-arg "HTTP_PROXY=$PROXY"
      --build-arg "HTTPS_PROXY=$PROXY"
      --build-arg "all_proxy=$PROXY"
      --build-arg "ALL_PROXY=$PROXY"
      --build-arg "ftp_proxy=$PROXY"
      --build-arg "FTP_PROXY=$PROXY"
      --build-arg "no_proxy=$NO_PROXY_VALUE"
      --build-arg "NO_PROXY=$NO_PROXY_VALUE"
    )
  fi

  log "Building api, web, worker and migrate(tools) images${PROXY:+ through proxy}"
  if ! "${COMPOSE[@]}" build "${build_proxy_args[@]}" api web worker migrate; then
    die "Docker build failed. If base-image pulls failed, dockerd needs its own proxy; client proxy variables cannot proxy daemon pulls."
  fi

  check_image_proxy_leak

  # Runtime containers must take their environment only from infra/.env
  # interpolation (#13 allowlists), never from this script's exported
  # temporary build proxy: Compose gives the shell precedence over
  # --env-file, so strip the proxy names for every runtime invocation.
  # The build above keeps them (build args only; check_image_proxy_leak
  # still guards the images).
  # Recreate the data services with the current compose config BEFORE
  # migrating (#28 follow-up, same guard as deploy-staging.sh): a
  # postgres/redis container created by an older config may be
  # restart-looping (e.g. the bad #96 caps on an existing 0700 data dir),
  # and `migrate` depends on a healthy postgres, so migrating first would
  # deadlock against the stale container and the fixed caps would never be
  # applied. `up` recreates stale-config containers in place (same images/
  # volumes; no-op when unchanged/healthy; creates them on first deploy).
  # This script takes no pre-migrate backup, so there is no backup step to
  # reorder here.
  log "Ensuring postgres/redis run the current compose config"
  if ! env -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY \
    -u ALL_PROXY -u all_proxy -u FTP_PROXY -u ftp_proxy \
    -u NO_PROXY -u no_proxy \
    "${COMPOSE[@]}" up -d --wait --wait-timeout 300 postgres redis; then
    die "postgres/redis did not become healthy with the current compose config; refusing to migrate against a stale/broken data-plane container"
  fi

  log "Applying database migrations and seed"
  env -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY \
    -u ALL_PROXY -u all_proxy -u FTP_PROXY -u ftp_proxy \
    -u NO_PROXY -u no_proxy \
    "${COMPOSE[@]}" --profile tools run --rm migrate

  log "Starting the stack and waiting for healthchecks"
  if ! env -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY \
    -u ALL_PROXY -u all_proxy -u FTP_PROXY -u ftp_proxy \
    -u NO_PROXY -u no_proxy \
    "${COMPOSE[@]}" up -d --wait --wait-timeout 300; then
    die "Stack did not become healthy; inspect with: docker compose --env-file $ENV_FILE -f $COMPOSE_FILE ps / logs"
  fi

  log "Verifying nginx and API health"
  env -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY \
    -u ALL_PROXY -u all_proxy -u FTP_PROXY -u ftp_proxy \
    -u NO_PROXY -u no_proxy \
    "${COMPOSE[@]}" exec -T nginx \
    curl -fsSk --noproxy '*' https://127.0.0.1/healthz >/dev/null
  env -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY \
    -u ALL_PROXY -u all_proxy -u FTP_PROXY -u ftp_proxy \
    -u NO_PROXY -u no_proxy \
    "${COMPOSE[@]}" exec -T api \
    node -e "fetch('http://127.0.0.1:3001/api/health/ready').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
  info "nginx and API are healthy"

  if grep -qE '^(HTTP|HTTPS)_PROXY=' "$ENV_FILE" 2>/dev/null; then
    warn "infra/.env still defines runtime HTTP(S)_PROXY for the worker; that is pre-existing app configuration and was left untouched"
  fi

  remove_proxy

  log "Deployment summary"
  info "branch: $BRANCH"
  info "commit: $(git -C "$REPO_ROOT" log -1 --oneline)"
  if [ -n "$PROXY" ]; then
    info "temporary update proxy removed; infra/.env and .git/config were not modified"
  else
    info "no proxy was used; infra/.env and .git/config were not modified"
  fi
}

main "$@"
