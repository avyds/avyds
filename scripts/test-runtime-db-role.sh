#!/usr/bin/env bash
# Disposable proof for the runtime DB role and the staging upgrade (issue #21).
#
# Simulates the real staging sequence on a UNIQUE Compose project with
# loopback-only ports (never the default `signalo` project/volumes):
#
#   Phase A (pre-#21 data): fresh Postgres volume whose tables were
#     migrated + seeded as owner by the old code (no runtime role, no
#     default privileges) — exactly the state of the staging volume.
#     The env file starts in its old shape (owner DATABASE_URL, no
#     RUNTIME_DB_* / DIRECT_URL) and is upgraded in place before the
#     first Compose command of the NEW code runs, mirroring
#     deploy-staging.sh: current Compose interpolates DIRECT_URL even
#     for the profile-gated migrate service, so the upgrade must precede
#     any Compose invocation (the postgres service itself is unaffected
#     by the new keys).
#   Phase B (first post-merge deploy sequence): the same npm sequence the
#     migrate container runs (`prisma:migrate:deploy`, which chains the
#     owner-side runtime-role bootstrap, + `prisma:seed`) creates/grants
#     the runtime role on the EXISTING tables.
#   Phase C: on the fresh test database the bootstrap-before-migrate order
#     is exercised (grants arrive via ALTER DEFAULT PRIVILEGES), the
#     runtime-role verifier proves DML works and DROP TABLE is denied, and
#     the DB-backed API auth e2e suite runs connected as the runtime role.
#
# Everything is torn down on exit (project-scoped volumes only). Secret
# values are generated in this shell and never printed.
#
# Overrides: PG_TEST_PORT (default 55521), REDIS_TEST_PORT (default 55621).
set -euo pipefail

script_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
repo_root="$(CDPATH= cd -- "$script_dir/.." && pwd)"
cd "$repo_root"

project="signalo-p21-proof-$$"
if [[ "$project" == "signalo" ]]; then
  echo "error: refusing to use the default compose project" >&2
  exit 1
fi
pg_test_port="${PG_TEST_PORT:-55521}"
redis_test_port="${REDIS_TEST_PORT:-55621}"

work_dir="$(mktemp -d "${TMPDIR:-/tmp}/signalo-p21-proof.XXXXXX")"
env_file="$work_dir/.env"

cleanup() {
  docker compose -p "$project" --env-file "$env_file" \
    -f infra/compose.yml -f infra/compose.test.yml \
    down -v --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$work_dir"
}
trap cleanup EXIT

compose_cmd=(docker compose -p "$project" --env-file "$env_file"
  -f infra/compose.yml -f infra/compose.test.yml)

step() { printf '\n==> %s\n' "$*"; }
fail() { printf 'PROOF_FAILED: %s\n' "$*" >&2; exit 1; }

command -v openssl >/dev/null 2>&1 || fail "openssl is required"
command -v docker >/dev/null 2>&1 || fail "docker is required"
[[ -x apps/api/node_modules/.bin/prisma ]] || fail "run 'npm ci --prefix apps/api' first"

# --- build an old-style (pre-#21) env file in the temp dir -----------------
step "Phase A: creating old-style env file (owner DATABASE_URL, no runtime keys)"
owner_password="$(openssl rand -hex 24)"
redis_password="$(openssl rand -hex 24)"
jwt_secret="$(openssl rand -hex 32)"
runtime_password_placeholder="__RUNTIME_DB_PASSWORD__"
sed \
  -e "s/__POSTGRES_PASSWORD__/${owner_password}/g" \
  -e "s/__REDIS_PASSWORD__/${redis_password}/g" \
  -e "s/__JWT_ACCESS_SECRET__/${jwt_secret}/g" \
  -e "s/${runtime_password_placeholder}/placeholder-not-used/g" \
  infra/.env.example >"$env_file"
chmod 600 "$env_file"
# Roll the fresh example back to the pre-#21 shape: drop the new keys and
# point DATABASE_URL back at the owner (exactly what staging has today).
python3 - "$env_file" "$owner_password" <<'PYEOF'
import sys

path, owner_password = sys.argv[1], sys.argv[2]
lines = []
for line in open(path).read().splitlines():
    if line.startswith(("RUNTIME_DB_USER=", "RUNTIME_DB_PASSWORD=", "DIRECT_URL=")):
        continue
    if line.startswith("DATABASE_URL="):
        line = (
            "DATABASE_URL=postgresql://signalo:"
            + owner_password
            + "@postgres:5432/signalo?schema=public"
        )
    lines.append(line)
open(path, "w").write("\n".join(lines) + "\n")
PYEOF
grep -q '^RUNTIME_DB_PASSWORD=' "$env_file" && fail "old-style env still contains RUNTIME_DB_PASSWORD"
grep -q '^DATABASE_URL=postgresql://signalo:' "$env_file" || fail "old-style env DATABASE_URL is not the owner URL"

# Unique loopback ports for this run.
printf 'POSTGRES_TEST_PORT=%s\nREDIS_TEST_PORT=%s\n' "$pg_test_port" "$redis_test_port" >>"$env_file"

# shellcheck disable=SC1090
set -a; . "$env_file"; set +a

owner_main_url="postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@127.0.0.1:${pg_test_port}/${POSTGRES_DB}?schema=public"
owner_test_url="postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@127.0.0.1:${pg_test_port}/${POSTGRES_TEST_DB}?schema=public"

step "Phase A: upgrading old env file in place (ensure-runtime-db-env.sh)"
bash scripts/ensure-runtime-db-env.sh "$env_file"
grep -q '^RUNTIME_DB_PASSWORD=' "$env_file" || fail "ensure did not append RUNTIME_DB_PASSWORD"
grep -q '^DATABASE_URL=postgresql://signalo_runtime:' "$env_file" || fail "ensure did not rewrite DATABASE_URL to runtime"
grep -q "^POSTGRES_PASSWORD=${owner_password}$" "$env_file" || fail "owner password was rotated (must be preserved)"

# shellcheck disable=SC1090
set -a; . "$env_file"; set +a

step "Phase A: starting disposable postgres/redis (project $project)"
"${compose_cmd[@]}" up -d --wait postgres redis

step "Phase A: applying migrations + seed as owner (pre-#21 deployed state, main DB)"
DATABASE_URL="$owner_main_url" DIRECT_URL="$owner_main_url" \
  apps/api/node_modules/.bin/prisma migrate deploy --schema apps/api/prisma/schema.prisma >/dev/null
DATABASE_URL="$owner_main_url" DIRECT_URL="$owner_main_url" \
  apps/api/node_modules/.bin/prisma db execute --file apps/api/prisma/seed.sql --schema apps/api/prisma/schema.prisma >/dev/null
echo "    existing tables + seed present on the pre-upgrade volume"

# --- Phase B: the self-migrating upgrade -----------------------------------
runtime_main_url="postgresql://${RUNTIME_DB_USER}:${RUNTIME_DB_PASSWORD}@127.0.0.1:${pg_test_port}/${POSTGRES_DB}?schema=public"
owner_main_url="postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@127.0.0.1:${pg_test_port}/${POSTGRES_DB}?schema=public"

step "Phase B: migrate sequence as owner (bootstrap + migrate deploy + seed, main DB)"
export RUNTIME_DB_USER RUNTIME_DB_PASSWORD
DATABASE_URL="$runtime_main_url" DIRECT_URL="$owner_main_url" \
  npm --prefix apps/api run prisma:migrate:deploy
DATABASE_URL="$runtime_main_url" DIRECT_URL="$owner_main_url" \
  npm --prefix apps/api run prisma:seed

step "Phase B: verifying runtime role on the EXISTING main tables"
DATABASE_URL="$runtime_main_url" RUNTIME_DB_USER="$RUNTIME_DB_USER" \
  npm --prefix apps/api run db:verify-runtime

# --- Phase C: fresh test DB order + API connects as runtime ----------------
step "Phase C: bootstrap-before-migrate on the fresh test DB"
runtime_test_url="postgresql://${RUNTIME_DB_USER}:${RUNTIME_DB_PASSWORD}@127.0.0.1:${pg_test_port}/${POSTGRES_TEST_DB}?schema=public"
DATABASE_URL="$runtime_test_url" DIRECT_URL="$owner_test_url" \
  npm --prefix apps/api run prisma:migrate:deploy
DATABASE_URL="$runtime_test_url" DIRECT_URL="$owner_test_url" \
  npm --prefix apps/api run prisma:seed >/dev/null
DATABASE_URL="$runtime_test_url" RUNTIME_DB_USER="$RUNTIME_DB_USER" \
  npm --prefix apps/api run db:verify-runtime

step "Phase C: running DB-backed API auth e2e connected as the runtime role"
export AUTH_TEST_DATABASE_URL="$runtime_test_url"
export AUTH_TEST_REDIS_URL="redis://:${REDIS_PASSWORD}@127.0.0.1:${redis_test_port}/15"
npm --prefix apps/api run test:e2e:auth

printf '\nRUNTIME_DB_ROLE_PROOF_OK\n'
