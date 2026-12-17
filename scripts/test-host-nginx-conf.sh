#!/usr/bin/env bash
# Offline tests for the host-nginx vhost renderer/assertion (issue #66).
#
# A fake `nginx` binary and a temporary config tree stand in for the staging
# host, so this never touches /etc/nginx, never needs root and never reloads
# anything real. Proves:
#   - the template renders the compose-default and overridden loopback ports
#     from infra/.env (single source of truth) and pins TLS/headers,
#   - invalid port values fail instead of silently desyncing the vhost,
#   - a matching vhost is a no-op,
#   - a mismatching vhost is regenerated, `nginx -t`-gated and reloaded,
#   - a mismatching vhost whose regenerated config fails `nginx -t` is rolled
#     back and the caller aborts (the deploy calls this BEFORE compose up).
set -euo pipefail

script_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
repo_root="$(CDPATH= cd -- "$script_dir/.." && pwd)"

# shellcheck source=scripts/host-nginx-conf.sh
. "$repo_root/scripts/host-nginx-conf.sh"

tmp="$(mktemp -d "${TMPDIR:-/tmp}/signalo-host-nginx-test.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT

fail() { echo "FAIL: $*" >&2; exit 1; }
ok() { echo "ok: $*"; }

# --- fake nginx -----------------------------------------------------------
mkdir -p "$tmp/bin"
cat >"$tmp/bin/nginx" <<'FAKE'
#!/usr/bin/env bash
printf 'nginx %s\n' "$*" >>"${NGINX_LOG:?NGINX_LOG missing}"
if [[ "${1:-}" == "-t" ]]; then
  [[ -e "${NGINX_OK_MARKER:?NGINX_OK_MARKER missing}" ]]
  exit $?
fi
exit 0
FAKE
chmod +x "$tmp/bin/nginx"
export NGINX_BIN="$tmp/bin/nginx"
export NGINX_LOG="$tmp/nginx.log"
export NGINX_OK_MARKER="$tmp/nginx-ok"
export HOST_NGINX_RELOAD_CMD=true
: >"$NGINX_LOG"

# --- env fixtures ---------------------------------------------------------
env_default="$tmp/.env.default"
: >"$env_default"
env_custom="$tmp/.env.custom"
printf 'WEB_LOOPBACK_PORT=15000\nAPI_LOOPBACK_PORT=15001\n' >"$env_custom"
env_invalid="$tmp/.env.invalid"
printf 'API_LOOPBACK_PORT=not-a-port\n' >"$env_invalid"

# 1. defaults render + TLS/headers are pinned in the template ---------------
rendered_default="$tmp/rendered.default"
host_nginx_render "$repo_root" "$env_default" "$rendered_default"
for needle in \
  'listen 443 ssl;' \
  'ssl_protocols TLSv1.2 TLSv1.3;' \
  'ssl_session_tickets off;' \
  'server_tokens off;' \
  'ssl_certificate /etc/letsencrypt/live/signalo.avyd.ir/fullchain.pem;' \
  'ssl_certificate_key /etc/letsencrypt/live/signalo.avyd.ir/privkey.pem;' \
  'return 301 https://$host$request_uri;' \
  'location ^~ /.well-known/acme-challenge/' \
  'proxy_pass http://127.0.0.1:13000;' \
  'proxy_pass http://127.0.0.1:13001;' \
  'add_header Strict-Transport-Security' \
  'add_header X-Frame-Options "DENY" always;'; do
  grep -Fq "$needle" "$rendered_default" || fail "rendered vhost missing: $needle"
done
if grep -v '^[[:space:]]*#' "$rendered_default" | grep -q '@[A-Z_][A-Z_]*@'; then
  fail "unrendered placeholder left in the rendered vhost"
fi
ok "default render: loopback 13000/13001, TLS/headers pinned"

# 2. non-default ports come from infra/.env --------------------------------
rendered_custom="$tmp/rendered.custom"
host_nginx_render "$repo_root" "$env_custom" "$rendered_custom"
grep -Fq 'proxy_pass http://127.0.0.1:15000;' "$rendered_custom" || fail "custom web port not rendered"
grep -Fq 'proxy_pass http://127.0.0.1:15001;' "$rendered_custom" || fail "custom api port not rendered"
if grep -Fq '127.0.0.1:13000' "$rendered_custom"; then fail "default port leaked into custom render"; fi
ok "custom render: loopback 15000/15001 from env"

# 3. invalid port aborts ---------------------------------------------------
if host_nginx_render "$repo_root" "$env_invalid" "$tmp/rendered.invalid" 2>/dev/null; then
  fail "invalid API_LOOPBACK_PORT should fail the render"
fi
ok "invalid port rejected"

# 4. matching vhost: no-op, no nginx call ----------------------------------
export HOST_NGINX_CONF_ROOT="$tmp/host-noop"
mkdir -p "$HOST_NGINX_CONF_ROOT/sites-available" "$HOST_NGINX_CONF_ROOT/sites-enabled"
host_nginx_render "$repo_root" "$env_default" \
  "$HOST_NGINX_CONF_ROOT/sites-available/signalo.avyd.ir"
ln -s "$HOST_NGINX_CONF_ROOT/sites-available/signalo.avyd.ir" \
  "$HOST_NGINX_CONF_ROOT/sites-enabled/signalo.avyd.ir"
: >"$NGINX_LOG"
touch "$NGINX_OK_MARKER"
host_nginx_sync "$repo_root" "$env_default" >/dev/null
if [[ -s "$NGINX_LOG" ]]; then fail "matching vhost must not invoke nginx (log: $(cat "$NGINX_LOG"))"; fi
ok "matching vhost: no-op"

# 5. mismatch: regenerated from env, nginx -t gated, reloaded ---------------
export HOST_NGINX_CONF_ROOT="$tmp/host-update"
mkdir -p "$HOST_NGINX_CONF_ROOT/sites-available" "$HOST_NGINX_CONF_ROOT/sites-enabled"
host_nginx_render "$repo_root" "$env_default" \
  "$HOST_NGINX_CONF_ROOT/sites-available/signalo.avyd.ir"
: >"$NGINX_LOG"
touch "$NGINX_OK_MARKER"
host_nginx_sync "$repo_root" "$env_custom" >/dev/null
grep -Fq 'proxy_pass http://127.0.0.1:15000;' \
  "$HOST_NGINX_CONF_ROOT/sites-available/signalo.avyd.ir" || fail "vhost not regenerated"
grep -Fq 'proxy_pass http://127.0.0.1:15001;' \
  "$HOST_NGINX_CONF_ROOT/sites-available/signalo.avyd.ir" || fail "vhost not regenerated"
grep -qx 'nginx -t' "$NGINX_LOG" || fail "regenerated vhost was not nginx -t gated"
compgen -G "$HOST_NGINX_CONF_ROOT/sites-available/signalo.avyd.ir.bak.*" >/dev/null \
  || fail "no backup of the previous vhost"
[[ -e "$HOST_NGINX_CONF_ROOT/sites-enabled/signalo.avyd.ir" ]] || fail "enabled symlink not created"
ok "mismatch: regenerated, tested, backed up"

# 6. mismatch + broken regenerated config: roll back and abort --------------
export HOST_NGINX_CONF_ROOT="$tmp/host-rollback"
mkdir -p "$HOST_NGINX_CONF_ROOT/sites-available" "$HOST_NGINX_CONF_ROOT/sites-enabled"
host_nginx_render "$repo_root" "$env_default" \
  "$HOST_NGINX_CONF_ROOT/sites-available/signalo.avyd.ir"
rm -f "$NGINX_OK_MARKER"
if host_nginx_sync "$repo_root" "$env_custom" >/dev/null 2>&1; then
  fail "nginx -t failure must abort the caller"
fi
if ! cmp -s <(host_nginx_render "$repo_root" "$env_default" -) \
  "$HOST_NGINX_CONF_ROOT/sites-available/signalo.avyd.ir"; then
  fail "previous vhost was not restored after nginx -t failure"
fi
ok "nginx -t failure: rolled back + aborted"

# 7. no host nginx: skip ---------------------------------------------------
export HOST_NGINX_CONF_ROOT="$tmp/absent"
host_nginx_sync "$repo_root" "$env_default" >/dev/null
ok "no host nginx: skipped"

# 8. unwritable vhost dir: abort (meaningless as root, skip there) ---------
if [[ "$EUID" -eq 0 ]]; then
  ok "unwritable dir abort (skipped: running as root)"
else
  export HOST_NGINX_CONF_ROOT="$tmp/host-readonly"
  mkdir -p "$HOST_NGINX_CONF_ROOT/sites-available" "$HOST_NGINX_CONF_ROOT/sites-enabled"
  host_nginx_render "$repo_root" "$env_default" \
    "$HOST_NGINX_CONF_ROOT/sites-available/signalo.avyd.ir"
  chmod 555 "$HOST_NGINX_CONF_ROOT/sites-available"
  if host_nginx_sync "$repo_root" "$env_custom" >/dev/null 2>&1; then
    fail "unwritable vhost dir must abort"
  fi
  chmod 755 "$HOST_NGINX_CONF_ROOT/sites-available"
  ok "unwritable dir: aborted"
fi

# 9. deploy asserts the vhost BEFORE its first compose up ------------------
assert_line="$(grep -n 'host_nginx_sync' "$repo_root/scripts/deploy-staging.sh" | head -n1 | cut -d: -f1)"
up_line="$(grep -n 'up -d' "$repo_root/scripts/deploy-staging.sh" | head -n1 | cut -d: -f1)"
[[ -n "$assert_line" && -n "$up_line" && "$assert_line" -lt "$up_line" ]] \
  || fail "deploy-staging.sh must assert/update the vhost before the first compose up"
ok "deploy: vhost assertion precedes the first compose up"

echo "test-host-nginx-conf: all tests passed"
