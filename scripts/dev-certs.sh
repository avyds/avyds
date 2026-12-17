#!/usr/bin/env bash
# Generate a local self-signed TLS certificate for nginx (T51).
# Existing certificates are kept unless FORCE=1 is set or they are expired /
# expire within 30 days (issue #59).
set -euo pipefail

script_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
repo_root="$(CDPATH= cd -- "$script_dir/.." && pwd)"
# CERT_DIR is only an override for tests; the default stays infra/certs.
cert_dir="${CERT_DIR:-$repo_root/infra/certs}"
fullchain="$cert_dir/fullchain.pem"
privkey="$cert_dir/privkey.pem"

if ! command -v openssl >/dev/null 2>&1; then
  echo "error: openssl is required to generate local TLS certificates" >&2
  exit 1
fi

if [ -f "$fullchain" ] && [ -f "$privkey" ] && [ "${FORCE:-0}" != "1" ]; then
  # -checkend exits non-zero when the certificate is expired, expires within
  # 30 days, or cannot be parsed; all of those mean "regenerate".
  if openssl x509 -checkend 2592000 -noout -in "$fullchain" >/dev/null 2>&1; then
    echo "TLS certificate already exists in $cert_dir; leaving it untouched."
    echo "Set FORCE=1 to overwrite it."
    exit 0
  fi
  echo "warning: TLS certificate in $cert_dir is expired or expires within 30 days; regenerating." >&2
  echo "Set FORCE=1 to force regeneration at any time." >&2
fi

# Create files owner-only by default; the certificate is made world-readable
# below, the private key stays at 600.
umask 077
mkdir -p "$cert_dir"

tmp_dir="$(mktemp -d)"
cleanup() {
  rm -rf "$tmp_dir"
}
trap cleanup EXIT

# RSA 2048, 365 days, localhost CN and SANs accepted by browsers for
# https://localhost and https://127.0.0.1.
if ! openssl req -x509 -newkey rsa:2048 -sha256 -nodes \
  -days 365 \
  -keyout "$tmp_dir/privkey.pem" \
  -out "$tmp_dir/fullchain.pem" \
  -subj "/CN=localhost" \
  -addext "subjectAltName=DNS:localhost,IP:127.0.0.1" \
  -addext "keyUsage=critical,digitalSignature,keyEncipherment" \
  -addext "extendedKeyUsage=serverAuth" \
  >"$tmp_dir/openssl.log" 2>&1; then
  echo "error: failed to generate the local TLS certificate" >&2
  cat "$tmp_dir/openssl.log" >&2
  exit 1
fi

chmod 600 "$tmp_dir/privkey.pem"
chmod 644 "$tmp_dir/fullchain.pem"
mv -f "$tmp_dir/fullchain.pem" "$fullchain"
mv -f "$tmp_dir/privkey.pem" "$privkey"

echo "Generated a local self-signed TLS certificate:"
echo "  $fullchain"
echo "  $privkey"
echo "Browsers will warn until this certificate is explicitly trusted."
