#!/usr/bin/env bash
# Shared helpers for the staging host-nginx vhost (issue #66).
#
# The vhost template (infra/nginx/host/signalo.avyd.ir.conf) is rendered from
# the SAME loopback ports the compose staging overlay publishes:
# WEB_LOOPBACK_PORT / API_LOOPBACK_PORT in infra/.env (defaults 13000/13001,
# exactly like `infra/compose.staging.yml`). Sourced by:
#   - scripts/staging-host-setup.sh  (install/update the vhost)
#   - scripts/deploy-staging.sh      (assert/update BEFORE any compose up)
# and tested offline by scripts/test-host-nginx-conf.sh.
#
# Functions only; sourcing has no side effects. Never prints infra/.env
# values other than the two non-secret loopback ports.

# --- paths (overridable for the offline test) ------------------------------
HOST_NGINX_CONF_ROOT="${HOST_NGINX_CONF_ROOT:-/etc/nginx}"
HOST_NGINX_SITE_NAME="${HOST_NGINX_SITE_NAME:-signalo.avyd.ir}"
HOST_NGINX_TEMPLATE_REL="${HOST_NGINX_TEMPLATE_REL:-infra/nginx/host/signalo.avyd.ir.conf}"

host_nginx_available_path() {
  printf '%s\n' "${HOST_NGINX_AVAILABLE:-$HOST_NGINX_CONF_ROOT/sites-available/$HOST_NGINX_SITE_NAME}"
}

host_nginx_enabled_path() {
  printf '%s\n' "${HOST_NGINX_ENABLED:-$HOST_NGINX_CONF_ROOT/sites-enabled/$HOST_NGINX_SITE_NAME}"
}

host_nginx_bin() {
  printf '%s\n' "${NGINX_BIN:-nginx}"
}

host_nginx_test() {
  "$(host_nginx_bin)" -t
}

host_nginx_reload() {
  if [[ -n "${HOST_NGINX_RELOAD_CMD:-}" ]]; then
    bash -c "$HOST_NGINX_RELOAD_CMD"
  elif command -v systemctl >/dev/null 2>&1; then
    systemctl reload nginx 2>/dev/null || "$(host_nginx_bin)" -s reload
  else
    "$(host_nginx_bin)" -s reload
  fi
}

# --- env parsing ----------------------------------------------------------
# host_nginx_env_port <env_file> <KEY> <default>
# Prints the port from the compose env file, or the compose default when the
# key is unset/empty (`${VAR:-default}` semantics). Fails on a value that is
# not a plain 1-65535 integer: a typo must abort, never silently desync.
host_nginx_env_port() {
  local env_file="$1" key="$2" default="$3" value
  value="$(sed -n "s/^[[:space:]]*\(export[[:space:]][[:space:]]*\)\{0,1\}${key}[[:space:]]*=[[:space:]]*//p" \
    "$env_file" 2>/dev/null | tail -n 1)"
  # trim surrounding whitespace, then an unquoted trailing "# comment"
  value="${value#"${value%%[![:space:]]*}"}"
  value="${value%"${value##*[![:space:]]}"}"
  value="${value%%[[:space:]]#*}"
  case "$value" in
    \"*\") value="${value#\"}" ; value="${value%\"}" ;;
    \'*\') value="${value#\'}" ; value="${value%\'}" ;;
  esac
  value="${value:-$default}"
  if ! [[ "$value" =~ ^[0-9]+$ ]] || (( value < 1 || value > 65535 )); then
    echo "error: invalid $key '$value' in $env_file (expected an integer 1-65535)" >&2
    return 1
  fi
  printf '%s\n' "$value"
}

# host_nginx_ports <env_file> -> "web api"
host_nginx_ports() {
  local env_file="$1" web api
  web="$(host_nginx_env_port "$env_file" WEB_LOOPBACK_PORT 13000)" || return 1
  api="$(host_nginx_env_port "$env_file" API_LOOPBACK_PORT 13001)" || return 1
  printf '%s %s\n' "$web" "$api"
}

# host_nginx_render <repo_root> <env_file> <output|->
# Renders the template with the env loopback ports. Refuses to emit a file
# with an unreplaced @TOKEN@ outside comments.
host_nginx_render() {
  local repo_root="$1" env_file="$2" output="$3"
  local template="$repo_root/$HOST_NGINX_TEMPLATE_REL" web api ports rendered
  if [[ ! -f "$template" ]]; then
    echo "error: host nginx template not found: $template" >&2
    return 1
  fi
  # Assign first: `read <<<"$(...)"` would mask the substitution's failure.
  ports="$(host_nginx_ports "$env_file")" || return 1
  read -r web api <<<"$ports"
  rendered="$(sed -e "s/@WEB_LOOPBACK_PORT@/$web/g" -e "s/@API_LOOPBACK_PORT@/$api/g" "$template")"
  if grep -v '^[[:space:]]*#' <<<"$rendered" | grep -q '@[A-Z_][A-Z_]*@'; then
    echo "error: unrendered placeholder left in $template (see scripts/host-nginx-conf.sh)" >&2
    return 1
  fi
  if [[ "$output" == "-" ]]; then
    printf '%s\n' "$rendered"
  else
    printf '%s\n' "$rendered" >"$output"
  fi
}

# host_nginx_sync <repo_root> <env_file>
# Makes the installed vhost match the env-derived rendering.
#   - no host nginx on this machine: skip (returns 0)
#   - already identical: no-op
#   - differs/missing: back up, render, `nginx -t`, then reload; on any
#     failure restore the backup and return non-zero (callers run this
#     BEFORE `docker compose up`, so a mismatch aborts the deploy early)
# Never reloads nginx with a config that failed `nginx -t`.
host_nginx_sync() {
  local repo_root="$1" env_file="$2"
  local available enabled rendered backup="" changed=0 ts
  available="$(host_nginx_available_path)"
  enabled="$(host_nginx_enabled_path)"

  if [[ ! -d "$(dirname "$available")" ]]; then
    echo "==> host nginx not installed here ($(dirname "$available") missing); skipping vhost port assertion"
    return 0
  fi

  rendered="$(mktemp)"
  if ! host_nginx_render "$repo_root" "$env_file" "$rendered"; then
    rm -f "$rendered"
    return 1
  fi

  if [[ -f "$available" ]] && cmp -s "$rendered" "$available"; then
    echo "==> host nginx vhost matches WEB/API_LOOPBACK_PORT from $env_file"
    rm -f "$rendered"
  else
    if [[ ! -w "$(dirname "$available")" ]]; then
      echo "error: $available does not match WEB/API_LOOPBACK_PORT from $env_file and $(dirname "$available") is not writable." >&2
      echo "       Aborting BEFORE compose up. Fix: run scripts/staging-host-setup.sh as root, or restore the loopback ports to the vhost values." >&2
      rm -f "$rendered"
      return 1
    fi
    if [[ -f "$available" ]]; then
      ts="$(date -u +%Y%m%dT%H%M%SZ)"
      backup="$available.bak.$ts"
      cp -p "$available" "$backup"
      echo "==> installed host nginx vhost differs from $env_file; backup: $backup"
    else
      echo "==> installing missing host nginx vhost: $available"
    fi
    install -m 644 "$rendered" "$available"
    rm -f "$rendered"
    changed=1
  fi

  if [[ ! -e "$enabled" && -w "$(dirname "$enabled")" ]]; then
    ln -sfn "$available" "$enabled"
    echo "==> enabling host nginx vhost: $enabled"
    changed=1
  fi

  if [[ "$changed" -eq 0 ]]; then
    return 0
  fi

  if ! host_nginx_test; then
    echo "error: nginx -t failed for the regenerated host vhost; rolling back" >&2
    if [[ -n "$backup" ]]; then
      install -m 644 "$backup" "$available"
    else
      rm -f "$available"
    fi
    if host_nginx_test; then
      echo "error: rolled back to the previous vhost; aborting BEFORE compose up" >&2
    else
      echo "error: previous vhost also fails nginx -t; manual repair required (aborting BEFORE compose up)" >&2
    fi
    return 1
  fi

  if ! host_nginx_reload; then
    echo "error: nginx reload failed after installing the regenerated vhost; rolling back" >&2
    if [[ -n "$backup" ]]; then
      install -m 644 "$backup" "$available"
      if host_nginx_test; then
        host_nginx_reload || true
      fi
    else
      rm -f "$available"
    fi
    return 1
  fi

  echo "==> host nginx vhost updated from $env_file and nginx reloaded"
  return 0
}
