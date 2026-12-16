#!/usr/bin/env bash
# Generate infra/.env with random local-only secrets. Never prints secrets.
set -euo pipefail

script_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
repo_root="$(CDPATH= cd -- "$script_dir/.." && pwd)"
cd "$repo_root"

example="infra/.env.example"
target="infra/.env"

if [ ! -f "$example" ]; then
  echo "error: missing $example" >&2
  exit 1
fi

if [ -f "$target" ] && [ "${FORCE:-0}" != "1" ]; then
  # Existing file (e.g. a staging checkout from before issue #21): upgrade
  # it in place instead of failing. The ensure script appends a generated
  # RUNTIME_DB_PASSWORD when absent and rewrites only the
  # DATABASE_URL/DIRECT_URL/RUNTIME_DB_* lines; every other secret value
  # (including the owner POSTGRES_PASSWORD) is preserved byte-for-byte.
  # Set FORCE=1 only when you deliberately want brand-new secrets (this
  # locks out an existing Postgres volume unless it is disposable).
  echo "$target already exists; ensuring runtime DB role keys (issue #21)..."
  exec bash "$repo_root/scripts/ensure-runtime-db-env.sh" "$target"
fi

if ! command -v openssl >/dev/null 2>&1; then
  echo "error: openssl is required to generate secrets" >&2
  exit 1
fi

umask 077

postgres_password="$(openssl rand -hex 24)"
runtime_password="$(openssl rand -hex 24)"
redis_password="$(openssl rand -hex 24)"
jwt_access_secret="$(openssl rand -hex 32)"

tmp_file="$(mktemp "infra/.env.XXXXXX")"
cleanup() {
  if [ -n "${tmp_file:-}" ] && [ -f "$tmp_file" ]; then
    rm -f "$tmp_file"
  fi
}
trap cleanup EXIT

sed \
  -e "s/__POSTGRES_PASSWORD__/${postgres_password}/g" \
  -e "s/__RUNTIME_DB_PASSWORD__/${runtime_password}/g" \
  -e "s/__REDIS_PASSWORD__/${redis_password}/g" \
  -e "s/__JWT_ACCESS_SECRET__/${jwt_access_secret}/g" \
  "$example" >"$tmp_file"

if grep -q '__POSTGRES_PASSWORD__\|__RUNTIME_DB_PASSWORD__\|__REDIS_PASSWORD__\|__JWT_ACCESS_SECRET__' "$tmp_file"; then
  echo "error: could not replace all secret placeholders" >&2
  exit 1
fi

chmod 600 "$tmp_file"
mv -f "$tmp_file" "$target"
tmp_file=""

printf 'Created %s (mode 600).\n' "$target"
printf 'WARNING: %s contains secrets and must never be committed.\n' "$target"
