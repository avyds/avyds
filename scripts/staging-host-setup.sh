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
#   3. authorizes the CI public key (infra/staging-ci.pub) for the restricted
#      non-root deploy user (forced command: only scripts/deploy-staging.sh
#      via sudo), and keeps the legacy unrestricted root line during the
#      transition unless REVOKE_ROOT_CI_KEY=1
#   4. renders and installs the host-nginx vhost for signalo.avyd.ir from the
#      loopback ports in infra/.env (nginx -t gate, rollback on failure)
#   5. obtains the free Let's Encrypt certificate with `certbot certonly
#      --webroot` (skipped when one already exists; certbot never edits the
#      vhost) and reloads nginx
#   6. installs the daily backup systemd timer (signalo-backup.timer) and the
#      host config /etc/signalo/backup.env for the offsite copy sample
#   7. deploys the stack via scripts/deploy-staging.sh
#
# Environment overrides:
#   DEPLOY_DIR              default /root/srv/signalo
#   REPO_URL                origin URL written into the deploy checkout
#                           (default git@github.com:avyds/avyds.git)
#   CERTBOT_EMAIL           required when no certificate exists yet
#   SERVER_GITHUB_KEY_SRC   private deploy key to install for git pulls
#                           (default /home/signalo/srv/.ssh-ci/signalo-server-github)
#   DEPLOY_USER             non-root SSH user for CI deploys
#                           (default signalo-deploy)
#   REVOKE_ROOT_CI_KEY=1    also remove the unrestricted CI key line from
#                           /root/.ssh/authorized_keys. Only after the
#                           restricted path is verified end-to-end
#                           (docs/guides/SAAS_STAGING_FA.md section 6);
#                           default 0 keeps the root line so re-running
#                           this script can never break the current deploy.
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

for cmd in git docker nginx certbot curl useradd visudo getent; do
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
# Target state: a dedicated non-root deploy user whose authorized_keys line
# forces exactly one command (the root-owned wrapper below, which sudo-runs
# only scripts/deploy-staging.sh). The requested SSH command, interactive
# shell, pty and forwarding are ignored/refused, so a leaked CI key can at
# most trigger a deploy of main — it cannot open a shell on this shared
# staging host. No from= restriction: GitHub runner source IPs are ephemeral.
#
# Rollout safety: re-running this script also keeps the legacy unrestricted
# root line, so the pre-existing CD path (STAGING_USER=root) keeps working
# until the operator flips the GitHub var to the deploy user and verifies a
# manual dispatch. Only then REVOKE_ROOT_CI_KEY=1 removes the root line.
echo "==> authorizing staging CI key (restricted deploy user; root line kept for transition)"
ci_pub="$deploy_dir/infra/staging-ci.pub"
deploy_user="${DEPLOY_USER:-signalo-deploy}"
forced_cmd="/usr/local/bin/signalo-deploy-forced"
deploy_script="$deploy_dir/scripts/deploy-staging.sh"
if [[ ! "$deploy_user" =~ ^[a-z_][a-z0-9_-]*$ ]]; then
  echo "error: invalid DEPLOY_USER '$deploy_user'" >&2
  exit 1
fi
if [[ -f "$ci_pub" ]]; then
  if [[ ! -x "$deploy_script" ]]; then
    echo "error: $deploy_script is missing or not executable; cannot build the restricted deploy command" >&2
    exit 1
  fi

  # legacy root line (transition/rollback path; see REVOKE_ROOT_CI_KEY below)
  touch /root/.ssh/authorized_keys
  chmod 600 /root/.ssh/authorized_keys
  if ! grep -qxFf "$ci_pub" /root/.ssh/authorized_keys; then
    cat "$ci_pub" >> /root/.ssh/authorized_keys
  fi

  # dedicated non-root deploy user
  if ! id "$deploy_user" >/dev/null 2>&1; then
    useradd --system --create-home --shell /bin/bash "$deploy_user"
    echo "    created system user $deploy_user"
  fi
  deploy_group="$(id -gn "$deploy_user")"
  deploy_home="$(getent passwd "$deploy_user" | cut -d: -f6)"
  if [[ -z "$deploy_home" || "$deploy_home" == "/" ]]; then
    echo "error: cannot determine a usable home directory for $deploy_user" >&2
    exit 1
  fi
  install -d -m 700 -o "$deploy_user" -g "$deploy_group" "$deploy_home/.ssh"

  # root-owned wrapper OUTSIDE the git checkout, so a git pull of the deploy
  # tree can never replace it. It forwards nothing: no arguments, no stdin
  # commands, no environment from the SSH session survive the exec.
  install -m 0755 /dev/stdin "$forced_cmd" <<EOF
#!/bin/sh
# Installed by scripts/staging-host-setup.sh; edit the repo copy and re-run setup, never edit here.
exec sudo -n $deploy_script
EOF
  chown root:root "$forced_cmd"

  # sudo limited to exactly this script with NO arguments (the trailing ""
  # pins that; without it sudoers would allow any arguments), no password.
  # Validated with visudo BEFORE install so a syntax error can never land in
  # /etc/sudoers.d (which would break sudo for everyone).
  sudoers_tmp="$(mktemp)"
  printf '%s ALL=(root) NOPASSWD: %s ""\n' "$deploy_user" "$deploy_script" >"$sudoers_tmp"
  if ! visudo -cf "$sudoers_tmp" >/dev/null; then
    echo "error: generated sudoers file failed visudo validation; not installing" >&2
    rm -f "$sudoers_tmp"
    exit 1
  fi
  install -m 0440 "$sudoers_tmp" /etc/sudoers.d/signalo-deploy
  rm -f "$sudoers_tmp"

  # restricted authorized_keys line for the deploy user (idempotent: previous
  # restricted line for this key is replaced, unrelated keys are kept)
  read -r ci_key_type ci_key_data _ <<<"$(cat "$ci_pub")"
  if [[ -z "${ci_key_type:-}" || -z "${ci_key_data:-}" ]]; then
    echo "error: cannot parse public key from $ci_pub" >&2
    exit 1
  fi
  restricted_line="command=\"$forced_cmd\",no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty $ci_key_type $ci_key_data signalo-staging-ci-restricted"
  deploy_ak="$deploy_home/.ssh/authorized_keys"
  touch "$deploy_ak"
  grep -v ' signalo-staging-ci-restricted$' "$deploy_ak" >"$deploy_ak.tmp" || true
  printf '%s\n' "$restricted_line" >>"$deploy_ak.tmp"
  install -m 600 -o "$deploy_user" -g "$deploy_group" "$deploy_ak.tmp" "$deploy_ak"
  rm -f "$deploy_ak.tmp"
  echo "    restricted deploy user: $deploy_user (forced command: $forced_cmd)"
  echo "    CI key fingerprint: $(ssh-keygen -lf "$ci_pub" | awk '{print $2}')"

  if [[ "${REVOKE_ROOT_CI_KEY:-0}" == "1" ]]; then
    echo "    REVOKE_ROOT_CI_KEY=1: removing the unrestricted CI key from /root/.ssh/authorized_keys"
    echo "    (rollback: re-run this setup without REVOKE_ROOT_CI_KEY, then set STAGING_USER=root)"
    grep -vxFf "$ci_pub" /root/.ssh/authorized_keys >/root/.ssh/authorized_keys.tmp || true
    install -m 600 /root/.ssh/authorized_keys.tmp /root/.ssh/authorized_keys
    rm -f /root/.ssh/authorized_keys.tmp
    warn "root CI key removed; from now on only $deploy_user (forced command) accepts the CI key"
  fi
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

# --- 5. host nginx vhost + TLS certificate --------------------------------
# The vhost is a template rendered from this checkout's infra/.env loopback
# ports (the same values compose.staging.yml publishes) by
# scripts/host-nginx-conf.sh; TLS is pinned in the template itself.
# certbot runs with `certonly --webroot`: it only writes ACME challenge files
# under /var/www/letsencrypt and NEVER edits the vhost (the old
# `certbot --nginx` installer did, which made the TLS posture unreviewable -
# issue #66).
echo "==> installing host nginx vhost for $domain"
install -d -m 755 /var/www/letsencrypt
# certonly has no installer, so reload nginx ourselves after each renewal.
install -d -m 755 /etc/letsencrypt/renewal-hooks/deploy
cat >/etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh <<'EOF'
#!/bin/sh
# Installed by scripts/staging-host-setup.sh (issue #66): reload host nginx
# after certbot renews. `certbot certonly` has no installer to do it.
systemctl reload nginx 2>/dev/null || nginx -s reload
EOF
chmod 755 /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh

. "$deploy_dir/scripts/host-nginx-conf.sh"

if [[ -f "/etc/letsencrypt/live/$domain/fullchain.pem" ]]; then
  echo "==> TLS certificate for $domain already exists; certbot renewal timer owns renewal"
  certbot certificates --non-interactive 2>/dev/null | grep -A2 "^  Certificate Name: $domain$" || true
else
  if [[ -z "${CERTBOT_EMAIL:-}" ]]; then
    echo "error: CERTBOT_EMAIL is required for the first certificate issuance" >&2
    exit 1
  fi
  # Bootstrap an HTTP-only vhost for the webroot challenge: the full vhost
  # cannot pass `nginx -t` before the certificate exists.
  echo "==> issuing first TLS certificate with certbot certonly --webroot"
  vhost_backup=""
  if [[ -f /etc/nginx/sites-available/signalo.avyd.ir ]]; then
    vhost_backup="/etc/nginx/sites-available/signalo.avyd.ir.bak.$(date -u +%Y%m%dT%H%M%SZ)"
    cp -p /etc/nginx/sites-available/signalo.avyd.ir "$vhost_backup"
    echo "    previous vhost backed up: $vhost_backup"
  fi
  bootstrap="$(mktemp)"
  cat >"$bootstrap" <<EOF
# Temporary bootstrap vhost written by scripts/staging-host-setup.sh (issue #66).
# Serves only the ACME challenge over HTTP until the certificate exists; the
# real vhost is installed immediately after issuance.
server {
    listen 80;
    listen [::]:80;
    server_name $domain;

    location ^~ /.well-known/acme-challenge/ {
        root /var/www/letsencrypt;
        default_type text/plain;
    }
    location / { return 404; }
}
EOF
  install -m 644 "$bootstrap" /etc/nginx/sites-available/signalo.avyd.ir
  rm -f "$bootstrap"
  ln -sfn /etc/nginx/sites-available/signalo.avyd.ir \
    /etc/nginx/sites-enabled/signalo.avyd.ir
  nginx -t
  systemctl reload nginx 2>/dev/null || nginx -s reload
  if ! certbot certonly --webroot -w /var/www/letsencrypt -d "$domain" \
    --non-interactive --agree-tos -m "$CERTBOT_EMAIL"; then
    echo "error: certificate issuance failed; restoring the previous vhost" >&2
    if [[ -n "$vhost_backup" ]]; then
      install -m 644 "$vhost_backup" /etc/nginx/sites-available/signalo.avyd.ir
      nginx -t && { systemctl reload nginx 2>/dev/null || nginx -s reload; } || true
    fi
    exit 1
  fi
fi

# Install/update the repo vhost rendered from infra/.env; the helper runs
# `nginx -t` before reloading and rolls back on failure.
host_nginx_sync "$deploy_dir" "$deploy_dir/infra/.env"
echo "    host nginx vhost active for $domain"

# --- 6. daily backup timer + offsite copy sample (issue #33) --------------
# Idempotent: units are re-rendered from the repo copy, the host env file is
# only created when missing (operator edits are preserved), and enabling an
# already-enabled timer is a no-op.
echo "==> installing daily backup timer (signalo-backup.timer)"
backup_env_dir=/etc/signalo
backup_env_file="$backup_env_dir/backup.env"
install -d -m 700 "$backup_env_dir"
if [[ ! -f "$backup_env_file" ]]; then
  install -m 600 "$source_dir/infra/systemd/backup.env.example" "$backup_env_file"
  echo "    created $backup_env_file (set OFFSITE_RSYNC_TARGET there to enable the offsite copy)"
else
  echo "    $backup_env_file already exists; left unchanged"
fi
install -d -m 700 /root/srv/signalo-backups
for unit in signalo-backup.service signalo-backup.timer; do
  sed "s|@DEPLOY_DIR@|${deploy_dir//&/\\&}|g" \
    "$source_dir/infra/systemd/$unit" >"/etc/systemd/system/$unit"
  chmod 644 "/etc/systemd/system/$unit"
done
if command -v systemctl >/dev/null 2>&1; then
  systemctl daemon-reload
  if systemctl enable --now signalo-backup.timer; then
    echo "    timer enabled: systemctl list-timers signalo-backup.timer"
  else
    warn "could not enable signalo-backup.timer; enable it manually after checking systemd"
  fi
else
  warn "systemctl not found; backup units installed but not enabled"
fi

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
echo "  - repo vars: STAGING_HOST=$domain STAGING_PORT=9011 STAGING_USER=$deploy_user"
echo "  - switch order (see SAAS_STAGING_FA.md section 6): keep STAGING_USER=root for one successful"
echo "    manual dispatch with this setup, then set STAGING_USER=$deploy_user, dispatch again, verify"
echo "    the key cannot open a shell, then re-run this setup with REVOKE_ROOT_CI_KEY=1"
echo "  - after a successful manual deploy, set var STAGING_DEPLOY_ENABLED=true"
echo "  - SSH host key pin: infra/staging-host-known-hosts (rotation in SAAS_STAGING_FA.md section 6)"
echo "Verify: curl -fsS https://$domain/healthz && curl -fsS https://$domain/api/health/ready"
