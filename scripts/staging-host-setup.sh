#!/usr/bin/env bash
# One-time staging host setup for signalo.avyd.ir. MUST run as root on the
# staging server (it writes /root/srv, /etc/nginx, /etc/letsencrypt and
# /root/.ssh). It is idempotent: re-running only re-applies the same steps.
#
# Usage (from a checkout of this repository, e.g. the ~/srv/signalo copy):
#   sudo CERTBOT_EMAIL=ops@example.com ./scripts/staging-host-setup.sh
#
# What it does:
#   1. copies this checkout to /root/srv/signalo (the dev checkout itself is
#      never used as the live deployment), points its origin at GitHub
#   2. installs the read-only GitHub deploy key for server pulls, if present
#   3. authorizes the CI public key (infra/staging-ci.pub) for root SSH
#   4. installs the host-nginx vhost for signalo.avyd.ir
#   5. obtains the free Let's Encrypt certificate with certbot (skipped
#      when one already exists) and reloads nginx
#   6. deploys the stack via scripts/deploy-staging.sh
#
# Environment overrides:
#   DEPLOY_DIR              default /root/srv/signalo
#   REPO_URL                origin URL written into the deploy checkout
#                           (default git@github.com:avyds/avyds.git)
#   CERTBOT_EMAIL           required when no certificate exists yet
#   SERVER_GITHUB_KEY_SRC   private deploy key to install for git pulls
#                           (default /home/signalo/srv/.ssh-ci/signalo-server-github)
#
# The script never prints infra/.env contents or any private key. Full
# runbook: docs/guides/SAAS_STAGING_FA.md
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "error: run this script as root (sudo)" >&2
  exit 1
fi

domain="signalo.avyd.ir"
deploy_dir="${DEPLOY_DIR:-/root/srv/signalo}"
repo_url="${REPO_URL:-git@github.com:avyds/avyds.git}"
server_github_key_src="${SERVER_GITHUB_KEY_SRC:-/home/signalo/srv/.ssh-ci/signalo-server-github}"

script_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
source_dir="$(CDPATH= cd -- "$script_dir/.." && pwd)"

for cmd in git docker nginx certbot curl; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "error: required command not found: $cmd" >&2
    exit 1
  fi
done
docker compose version >/dev/null

warn() { echo "warning: $*" >&2; }

# --- 1. deploy checkout ---------------------------------------------------
echo "==> preparing $deploy_dir"
install -d -m 700 "$(dirname "$deploy_dir")"
if [[ ! -d "$deploy_dir/.git" ]]; then
  if [[ "$source_dir" == "$deploy_dir" ]]; then
    echo "error: source checkout is the deploy dir itself; run from a separate dev/staging copy" >&2
    exit 1
  fi
  echo "    copying $source_dir -> $deploy_dir"
  mkdir -p "$deploy_dir"
  cp -a "$source_dir"/. "$deploy_dir"/
  # Drop local build/runtime artifacts; they are rebuilt in containers.
  rm -rf "$deploy_dir/.venv" "$deploy_dir/node_modules" \
         "$deploy_dir/apps/web/.next" "$deploy_dir/apps/api/node_modules" \
         "$deploy_dir/apps/web/node_modules" "$deploy_dir/data/outputs"
fi
git -C "$deploy_dir" remote set-url origin "$repo_url" 2>/dev/null \
  || git -C "$deploy_dir" remote add origin "$repo_url"
# The copy above preserves the dev user's ownership; a root-run checkout
# must be root-owned or later git operations fail with "dubious ownership".
chown -R root:root "$deploy_dir"
git config --global --add safe.directory "$deploy_dir" || true

# --- 2. read-only GitHub deploy key (server -> GitHub pulls) --------------
echo "==> installing GitHub deploy key for server pulls"
install -d -m 700 /root/.ssh
if [[ -f "$server_github_key_src" ]]; then
  install -m 600 "$server_github_key_src" /root/.ssh/signalo-server-github
  touch /root/.ssh/config
  chmod 600 /root/.ssh/config
  if ! grep -q '^Host github.com$' /root/.ssh/config; then
    cat >> /root/.ssh/config <<'EOF'
Host github.com
    User git
    IdentityFile /root/.ssh/signalo-server-github
    IdentitiesOnly yes
EOF
  fi
else
  warn "no deploy key at $server_github_key_src; git pull over SSH will fail until one is installed (see SAAS_STAGING_FA.md)"
fi

# --- 3. CI public key (GitHub Actions -> this host) -----------------------
echo "==> authorizing staging CI key"
ci_pub="$deploy_dir/infra/staging-ci.pub"
if [[ -f "$ci_pub" ]]; then
  touch /root/.ssh/authorized_keys
  chmod 600 /root/.ssh/authorized_keys
  if ! grep -qxFf "$ci_pub" /root/.ssh/authorized_keys; then
    cat "$ci_pub" >> /root/.ssh/authorized_keys
  fi
  echo "    CI key fingerprint: $(ssh-keygen -lf "$ci_pub" | awk '{print $2}')"
else
  warn "missing $ci_pub; GitHub Actions SSH deploy will not be authorized"
fi

# --- 4. env file must already exist (created outside git) -----------------
if [[ ! -f "$deploy_dir/infra/.env" ]]; then
  echo "error: $deploy_dir/infra/.env is missing." >&2
  echo "Create it from infra/.env.example with staging values (docs/guides/SAAS_STAGING_FA.md), mode 600, then re-run." >&2
  exit 1
fi
chmod 600 "$deploy_dir/infra/.env"
echo "==> infra/.env present (mode 600, contents never printed)"

# --- 5. host nginx vhost ---------------------------------------------------
echo "==> installing host nginx vhost for $domain"
install -m 644 "$deploy_dir/infra/nginx/host/signalo.avyd.ir.conf" \
  /etc/nginx/sites-available/signalo.avyd.ir
ln -sfn /etc/nginx/sites-available/signalo.avyd.ir \
  /etc/nginx/sites-enabled/signalo.avyd.ir
nginx -t

# --- 6. Let's Encrypt certificate -----------------------------------------
echo "==> ensuring TLS certificate for $domain"
if [[ -f "/etc/letsencrypt/live/$domain/fullchain.pem" ]]; then
  echo "    certificate already exists; certbot renewal timer owns renewal"
  certbot certificates --non-interactive 2>/dev/null | grep -A2 "^  Certificate Name: $domain$" || true
else
  if [[ -z "${CERTBOT_EMAIL:-}" ]]; then
    echo "error: CERTBOT_EMAIL is required for the first certificate issuance" >&2
    exit 1
  fi
  certbot --nginx -d "$domain" --redirect --non-interactive \
    --agree-tos -m "$CERTBOT_EMAIL"
fi
nginx -t
systemctl reload nginx 2>/dev/null || nginx -s reload
echo "    nginx reloaded"

# --- 7. deploy --------------------------------------------------------------
echo "==> deploying stack"
systemctl enable --now docker 2>/dev/null || warn "could not systemctl-enable docker (container/shared host?)"
# First run may use the copied local tree if the GitHub fetch is not wired
# yet; the deploy script re-execs itself after a successful pull.
ALLOW_FETCH_FAIL=1 "$deploy_dir/scripts/deploy-staging.sh"

echo
echo "staging-host-setup: done"
echo "Next (GitHub side, one-time):"
echo "  - repo secret STAGING_SSH_KEY must hold the private counterpart of infra/staging-ci.pub"
echo "  - repo vars: STAGING_HOST=$domain STAGING_USER=root"
echo "  - after the first successful manual deploy, set var STAGING_DEPLOY_ENABLED=true"
echo "Verify: curl -fsS https://$domain/healthz && curl -fsS https://$domain/api/health/ready"
