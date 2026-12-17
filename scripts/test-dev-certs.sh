#!/usr/bin/env bash
# Offline shell tests for the issue #59 dev certificate expiry gate.
#
# Every certificate is minted under a temp dir and handed to the real
# scripts/dev-certs.sh via CERT_DIR; the checkout's infra/certs is never read
# or written. Private keys are only ever hashed, never printed.
#
# Usage: bash scripts/test-dev-certs.sh
set -euo pipefail

script_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
repo_root="$(CDPATH= cd -- "$script_dir/.." && pwd)"
dev_certs="$repo_root/scripts/dev-certs.sh"

work_dir="$(mktemp -d "${TMPDIR:-/tmp}/signalo-dev-certs.XXXXXX")"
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

assert_contains() {
  [[ "$1" == *"$2"* ]] || {
    printf '  expected to contain: %s\n  actual: %s\n' "$2" "$1" >&2
    return 1
  }
}

mint_cert() {
  local dir="$1" days="$2"
  mkdir -p "$dir"
  openssl req -x509 -newkey rsa:2048 -sha256 -nodes -days "$days" \
    -keyout "$dir/privkey.pem" -out "$dir/fullchain.pem" \
    -subj "/CN=localhost" \
    -addext "subjectAltName=DNS:localhost,IP:127.0.0.1" \
    -addext "keyUsage=critical,digitalSignature,keyEncipherment" \
    -addext "extendedKeyUsage=serverAuth" >/dev/null 2>&1
  chmod 600 "$dir/privkey.pem"
  chmod 644 "$dir/fullchain.pem"
}

fingerprint() {
  openssl x509 -noout -fingerprint -sha256 -in "$1"
}

file_hash() {
  sha256sum "$1" | awk '{print $1}'
}

file_mtime() {
  stat -c %Y "$1"
}

cert_valid_for_30_days() {
  openssl x509 -checkend 2592000 -noout -in "$1" >/dev/null
}

# run_dev_certs <cert-dir> [FORCE]
run_dev_certs() {
  local dir="$1" force="${2:-0}"
  CERT_DIR="$dir" FORCE="$force" bash "$dev_certs" 2>&1
}

# --- fresh directory: the certificate is created with safe permissions -----
fresh_dir="$work_dir/fresh"
out="$(run_dev_certs "$fresh_dir")"
check "fresh dir: certificate is generated" \
  assert_contains "$out" "Generated a local self-signed TLS certificate"
check "fresh dir: private key is 600" assert_eq "$(stat -c %a "$fresh_dir/privkey.pem")" 600
check "fresh dir: certificate is 644" assert_eq "$(stat -c %a "$fresh_dir/fullchain.pem")" 644

# --- certificate expiring within 30 days: regenerated with a warning -------
short_dir="$work_dir/short"
mint_cert "$short_dir" 1
short_before="$(fingerprint "$short_dir/fullchain.pem")"
out="$(run_dev_certs "$short_dir")"
short_after="$(fingerprint "$short_dir/fullchain.pem")"
check "expiring cert: warning is printed" assert_contains "$out" "expires within 30 days"
check "expiring cert: certificate was regenerated" test "$short_before" != "$short_after"
check "expiring cert: replacement is valid beyond 30 days" \
  cert_valid_for_30_days "$short_dir/fullchain.pem"
check "expiring cert: private key stays 600" assert_eq "$(stat -c %a "$short_dir/privkey.pem")" 600
check "expiring cert: certificate stays 644" assert_eq "$(stat -c %a "$short_dir/fullchain.pem")" 644

# --- valid certificate: idempotent, nothing touched ------------------------
valid_dir="$work_dir/valid"
mint_cert "$valid_dir" 365
valid_cert_hash="$(file_hash "$valid_dir/fullchain.pem")"
valid_key_hash="$(file_hash "$valid_dir/privkey.pem")"
valid_cert_mtime="$(file_mtime "$valid_dir/fullchain.pem")"
valid_key_mtime="$(file_mtime "$valid_dir/privkey.pem")"
out="$(run_dev_certs "$valid_dir")"
check "valid cert: reports it is left untouched" assert_contains "$out" "leaving it untouched"
check "valid cert: certificate content unchanged" \
  assert_eq "$(file_hash "$valid_dir/fullchain.pem")" "$valid_cert_hash"
check "valid cert: private key content unchanged" \
  assert_eq "$(file_hash "$valid_dir/privkey.pem")" "$valid_key_hash"
check "valid cert: certificate mtime unchanged" \
  assert_eq "$(file_mtime "$valid_dir/fullchain.pem")" "$valid_cert_mtime"
check "valid cert: private key mtime unchanged" \
  assert_eq "$(file_mtime "$valid_dir/privkey.pem")" "$valid_key_mtime"

# --- FORCE=1: regeneration even though the certificate is valid ------------
force_before="$(fingerprint "$valid_dir/fullchain.pem")"
out="$(run_dev_certs "$valid_dir" 1)"
force_after="$(fingerprint "$valid_dir/fullchain.pem")"
check "FORCE=1: valid certificate is regenerated" test "$force_before" != "$force_after"
check "FORCE=1: regeneration is reported" \
  assert_contains "$out" "Generated a local self-signed TLS certificate"

# --- unreadable/invalid PEM: fail safe by regenerating ---------------------
corrupt_dir="$work_dir/corrupt"
mkdir -p "$corrupt_dir"
printf 'not a certificate\n' >"$corrupt_dir/fullchain.pem"
printf 'not a key\n' >"$corrupt_dir/privkey.pem"
out="$(run_dev_certs "$corrupt_dir")"
check "unreadable cert: warning is printed" assert_contains "$out" "regenerating"
check "unreadable cert: a valid certificate replaces it" \
  openssl x509 -noout -in "$corrupt_dir/fullchain.pem"

# --- summary --------------------------------------------------------------
printf '\n%d checks, %d failed\n' "$tests_run" "$tests_failed"
if ((tests_failed > 0)); then
  printf 'DEV_CERTS_TESTS_FAILED\n' >&2
  exit 1
fi
printf 'DEV_CERTS_TESTS_OK\n'
