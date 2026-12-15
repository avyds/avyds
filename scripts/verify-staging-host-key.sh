#!/usr/bin/env bash
# Verify the staging host's SSH keys against the pin committed in
# infra/staging-host-known-hosts, and write the verified keys to the
# caller's known_hosts for StrictHostKeyChecking=yes.
#
# Fails closed (exit 1, nothing written) when the pin is missing/empty,
# the scan returns nothing, or any presented key type differs from the
# pin. There is deliberately NO trust-on-first-use path: a freshly
# scanned key is never accepted just because it scanned successfully.
# Comparison uses key material only (fields 2-3), so the host field form
# ([name]:port vs [ip]:port) does not matter; all pinned key types must
# be presented identically.
#
# Environment:
#   STAGING_HOST        host to scan (required)
#   STAGING_PORT        SSH port (default 9011)
#   STAGING_PIN_FILE    pin file (default <repo>/infra/staging-host-known-hosts)
#   KNOWN_HOSTS_OUT     known_hosts to write (default ~/.ssh/known_hosts)
#
# Used by .github/workflows/deploy-staging.yml before connecting.
# Rotation procedure: docs/guides/SAAS_STAGING_FA.md section 6.
set -euo pipefail

host="${STAGING_HOST:?STAGING_HOST is required}"
port="${STAGING_PORT:-9011}"
script_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
pin_file="${STAGING_PIN_FILE:-$script_dir/../infra/staging-host-known-hosts}"
out="${KNOWN_HOSTS_OUT:-$HOME/.ssh/known_hosts}"

if [[ ! -s "$pin_file" ]]; then
  echo "error: pinned host key file $pin_file is missing or empty; refusing to trust a freshly scanned key" >&2
  exit 1
fi

presented_tmp="$(mktemp)"
trap 'rm -f "$presented_tmp"' EXIT
ssh-keyscan -T 30 -p "$port" -t ed25519,ecdsa,rsa "$host" >"$presented_tmp" 2>/dev/null || true

pinned_keys="$(grep -vE '^(#|$)' "$pin_file" | awk '{print $2" "$3}' | sort || true)"
presented_keys="$(grep -vE '^(#|$)' "$presented_tmp" | awk '{print $2" "$3}' | sort || true)"

if [[ -z "$pinned_keys" || -z "$presented_keys" || "$pinned_keys" != "$presented_keys" ]]; then
  echo "error: presented SSH host key for $host:$port does NOT match the pin in $pin_file" >&2
  echo "possible MITM or legitimate host-key rotation (see docs/guides/SAAS_STAGING_FA.md section 6)" >&2
  echo "pinned ed25519 fingerprint:" >&2
  if grep -q ' ssh-ed25519 ' "$pin_file"; then
    grep ' ssh-ed25519 ' "$pin_file" | ssh-keygen -lf - >&2 || true
  else
    echo "(none pinned)" >&2
  fi
  echo "presented ed25519 fingerprint:" >&2
  if grep -q ' ssh-ed25519 ' "$presented_tmp"; then
    grep ' ssh-ed25519 ' "$presented_tmp" | ssh-keygen -lf - >&2 || true
  else
    echo "(no ed25519 key presented)" >&2
  fi
  exit 1
fi

out_dir="$(dirname "$out")"
if [[ ! -d "$out_dir" ]]; then
  install -d -m 700 "$out_dir"
fi
grep -vE '^#' "$presented_tmp" >"$out"
chmod 600 "$out"
echo "ok: SSH host key for $host:$port matches the pin in $pin_file"
