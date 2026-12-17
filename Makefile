COMPOSE ?= docker compose
ENV_FILE ?= infra/.env
COMPOSE_FILE ?= infra/compose.yml
COMPOSE_TEST_FILE ?= infra/compose.test.yml
E2E_PROJECT ?= signalo-e2e
E2E_HTTP_PORT ?= 8080
COMPOSE_CMD = $(COMPOSE) --env-file $(ENV_FILE) -f $(COMPOSE_FILE)
TEST_COMPOSE_CMD = $(COMPOSE) --env-file $(ENV_FILE) -f $(COMPOSE_FILE) -f $(COMPOSE_TEST_FILE)
# No shared E2E_COMPOSE_CMD: test-e2e builds its compose invocation in-shell
# (a local `e2e_compose` function) so it can add the per-run gitignored temp
# env file with the generated E2E passwords (issue #29).

# Full-stack build/up lives in T50. Postgres backup/restore was added in T63;
# generic integration tests remain separate. Test-DB targets cover T21-T27.
.PHONY: env check-env config build certs up migrate up-data down down-clean ps logs \
	health-data test-python test-unit test-contract test-web test-all test-backup \
	test-dev-certs test-db-up test-db-down migrate-test reset-test-db seed-test verify-db \
	backup restore-test test-api-auth e2e-install test-e2e \
	admin-grant admin-revoke admin-list

env:
	./scripts/gen-env.sh

# check-env also upgrades an older infra/.env in place (issue #21): a
# generated RUNTIME_DB_PASSWORD is appended when absent and DATABASE_URL /
# DIRECT_URL are rewritten to the runtime/owner pair, preserving every
# other secret byte-for-byte. This is what makes the first post-merge
# `make up`/deploy on a pre-#21 checkout self-migrating with no manual
# step; it is a no-op once the file is current.
check-env:
	@if [ ! -f "$(ENV_FILE)" ]; then \
		echo "error: missing $(ENV_FILE); run 'make env' first" >&2; \
		exit 1; \
	fi
	@./scripts/ensure-runtime-db-env.sh "$(ENV_FILE)"

config: check-env
	@$(COMPOSE_CMD) config --quiet

build: check-env
	$(COMPOSE_CMD) build

# Generate a local self-signed certificate for nginx. Idempotent: existing
# certificates are kept unless they expire within 30 days or FORCE=1 is set.
certs:
	./scripts/dev-certs.sh

# Build the API runtime image and the tools image the migrate service uses
# (issue #30: migrate no longer runs from the slim runtime image). The seed is
# idempotent, so re-running is safe.
migrate: check-env
	$(COMPOSE_CMD) build api migrate
	$(COMPOSE_CMD) --profile tools run --rm migrate

# Create certs, migrate/seed, then start the full stack and wait for every
# healthcheck. `make up` works from a fresh checkout without certificates.
up: check-env certs migrate
	$(COMPOSE_CMD) up -d --wait

# Data-plane only: useful for host-side API/web development and DB tests.
up-data: check-env
	@$(COMPOSE_CMD) up -d --wait postgres redis

down: check-env
	@$(COMPOSE_CMD) down --remove-orphans

# Destructive: removes Postgres and Redis volumes as well.
down-clean: check-env
	@$(COMPOSE_CMD) down -v --remove-orphans

ps: check-env
	@$(COMPOSE_CMD) ps

logs: check-env
	@$(COMPOSE_CMD) logs -f --tail=100 $(SERVICE)

health-data: check-env
	@$(COMPOSE_CMD) exec -T postgres sh -c 'pg_isready -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'
	@$(COMPOSE_CMD) exec -T redis sh -c 'redis-cli --no-auth-warning -a "$$REDIS_PASSWORD" ping'

# Test-only overlay: ports bind to 127.0.0.1 only. Secrets are never printed.
test-db-up: check-env
	@$(TEST_COMPOSE_CMD) up -d --wait postgres redis

test-db-down: check-env
	@$(TEST_COMPOSE_CMD) down --remove-orphans

# Test-DB tooling runs as the owner via DIRECT_URL (migrate deploy chains
# the runtime-role bootstrap, db execute/seed connect directly); the
# runtime DATABASE_URL is exported too because schema.prisma resolves
# both env vars. Secrets are never printed.
migrate-test: check-env
	@set -eu; set -a; . "$(ENV_FILE)"; set +a; \
	export RUNTIME_DB_USER="$${RUNTIME_DB_USER:-signalo_runtime}"; \
	: "$${RUNTIME_DB_PASSWORD:?RUNTIME_DB_PASSWORD is required}"; \
	export DIRECT_URL="postgresql://$${POSTGRES_USER}:$${POSTGRES_PASSWORD}@127.0.0.1:$${POSTGRES_TEST_PORT:-55432}/$${POSTGRES_TEST_DB:-signalo_test}?schema=public"; \
	export DATABASE_URL="postgresql://$${RUNTIME_DB_USER}:$${RUNTIME_DB_PASSWORD}@127.0.0.1:$${POSTGRES_TEST_PORT:-55432}/$${POSTGRES_TEST_DB:-signalo_test}?schema=public"; \
	npm --prefix apps/api run prisma:migrate:deploy

# Destructive: only for the disposable test database. Run migrate-test
# after a reset so the runtime-role grants are bootstrapped again.
reset-test-db: check-env
	@set -eu; set -a; . "$(ENV_FILE)"; set +a; \
	export RUNTIME_DB_USER="$${RUNTIME_DB_USER:-signalo_runtime}"; \
	: "$${RUNTIME_DB_PASSWORD:?RUNTIME_DB_PASSWORD is required}"; \
	export DIRECT_URL="postgresql://$${POSTGRES_USER}:$${POSTGRES_PASSWORD}@127.0.0.1:$${POSTGRES_TEST_PORT:-55432}/$${POSTGRES_TEST_DB:-signalo_test}?schema=public"; \
	export DATABASE_URL="postgresql://$${RUNTIME_DB_USER}:$${RUNTIME_DB_PASSWORD}@127.0.0.1:$${POSTGRES_TEST_PORT:-55432}/$${POSTGRES_TEST_DB:-signalo_test}?schema=public"; \
	npm --prefix apps/api run prisma:migrate:reset

seed-test: check-env
	@set -eu; set -a; . "$(ENV_FILE)"; set +a; \
	export RUNTIME_DB_USER="$${RUNTIME_DB_USER:-signalo_runtime}"; \
	: "$${RUNTIME_DB_PASSWORD:?RUNTIME_DB_PASSWORD is required}"; \
	export DIRECT_URL="postgresql://$${POSTGRES_USER}:$${POSTGRES_PASSWORD}@127.0.0.1:$${POSTGRES_TEST_PORT:-55432}/$${POSTGRES_TEST_DB:-signalo_test}?schema=public"; \
	export DATABASE_URL="postgresql://$${RUNTIME_DB_USER}:$${RUNTIME_DB_PASSWORD}@127.0.0.1:$${POSTGRES_TEST_PORT:-55432}/$${POSTGRES_TEST_DB:-signalo_test}?schema=public"; \
	npm --prefix apps/api run prisma:seed

verify-db: check-env
	@./scripts/verify-saas-db.sh

# Platform administration. The API container must be running (`make up`).
admin-grant: check-env
	@: "$${EMAIL:?set EMAIL=user@example.com}"
	@$(COMPOSE_CMD) exec -T api npm run admin:grant -- "$(EMAIL)"

admin-revoke: check-env
	@: "$${EMAIL:?set EMAIL=user@example.com}"
	@$(COMPOSE_CMD) exec -T api npm run admin:revoke -- "$(EMAIL)"

admin-list: check-env
	@$(COMPOSE_CMD) exec -T api npm run admin:list

# Logical Postgres backup (T63). Set BACKUP_DATABASE=signalo_test to dump the
# disposable test database, or BACKUP_DIR=/secure/path to change the target.
backup: check-env
	./scripts/db-backup.sh

# Restore a dump into a disposable database (T63). Example:
#   make restore-test BACKUP_FILE=backups/signalo-20261116T120000Z.dump
restore-test: check-env
	@: "$${BACKUP_FILE:?set BACKUP_FILE=/path/to/file.dump}"
	./scripts/db-restore.sh "$${BACKUP_FILE}" \
	  --target-db "$${RESTORE_TEST_DB:-signalo_restore_test}" \
	  --recreate --yes

# Requires `make test-db-up` and `make migrate-test` first. The seed is
# idempotent and mandatory because registration needs the `free` plan.
# The API under test connects as the runtime role (AUTH_TEST_DATABASE_URL
# is built from RUNTIME_DB_*), proving the least-privilege path. This
# target runs auth, profile, admin, api-keys, rate-limit, subscriptions,
# metering, jobs, jobs-outbox, jobs-timeout, jobs-retry, and results DB e2e
# tests against real Postgres/Redis. Secrets are sourced from infra/.env and
# never printed.
test-api-auth: check-env seed-test
	@set -eu; set -a; . "$(ENV_FILE)"; set +a; \
	export AUTH_TEST_DATABASE_URL="postgresql://$${RUNTIME_DB_USER:-signalo_runtime}:$${RUNTIME_DB_PASSWORD:?RUNTIME_DB_PASSWORD is required}@127.0.0.1:$${POSTGRES_TEST_PORT:-55432}/$${POSTGRES_TEST_DB:-signalo_test}?schema=public"; \
	export AUTH_TEST_REDIS_URL="redis://:$${REDIS_PASSWORD}@127.0.0.1:$${REDIS_TEST_PORT:-56379}/15"; \
	npm --prefix apps/api run test:e2e:auth

test-python:
	python3 -m pytest -q

# Offline shell tests for backup retention, checksum-verified restore and
# deploy locking (issue #33). No Docker/Postgres/systemd is touched.
test-backup:
	bash scripts/test-backup-tooling.sh

# Offline shell tests for the dev TLS certificate expiry gate (issue #59).
test-dev-certs:
	bash scripts/test-dev-certs.sh

# Offline shell tests for the staging host-nginx vhost render/assert (issue #66).
# No nginx/root/systemd is touched (fake nginx + temp config tree).
test-host-nginx:
	bash scripts/test-host-nginx-conf.sh

test-unit:
	python3 -m pytest -q tests/saas/unit

test-contract:
	python3 -m pytest -q tests/saas/contract && python3 scripts/validate_contracts.py

# Frontend quality gate (T46): lint, typecheck, tests, standalone build.
test-web:
	npm --prefix apps/web run verify
	test -f apps/web/.next/standalone/server.js

test-all: test-python test-contract test-web

# Install the Chromium build used by Playwright. Browsers live outside the repo
# (in the Playwright cache), so they are never committed.
e2e-install:
	cd apps/web && npx playwright install chromium

# Full UI-to-worker E2E on a disposable Compose project (T52). The project name
# isolates Postgres/Redis volumes from the `signalo` development stack, and the
# service list deliberately excludes the base TLS nginx on 80/443 (the overlay
# also gives it an opt-in-only `e2e-off` profile, issue #29). nginx-e2e binds
# 127.0.0.1 only.
#
# Seeded E2E passwords are generated per run (issue #29): when
# E2E_ADMIN_PASSWORD / E2E_CUSTOMER_PASSWORD are not already exported, this
# target generates each with `openssl rand -hex 24`, writes both to a
# gitignored mode-600 temp env file (infra/.env.e2e.XXXXXX, deleted by the
# trap below along with the project) and exports them for Compose + Playwright.
# Values are never printed. Exporting both variables beforehand reuses them
# (still written to the same temp file and deleted afterwards).
#
# The classic builder is required only when the build uses the documented
# host-network escape hatch: Compose v5.6/buildx 0.37+ rejects
# `build.network: host` without a `--allow=network.host` flag that Compose does
# not expose. Normal environments keep the default BuildKit builder.
test-e2e: check-env
	@set -eu; \
	e2e_env_file="$$(mktemp infra/.env.e2e.XXXXXX)"; \
	chmod 600 "$$e2e_env_file"; \
	e2e_compose() { E2E_HTTP_PORT=$(E2E_HTTP_PORT) $(COMPOSE) -p $(E2E_PROJECT) --env-file $(ENV_FILE) --env-file "$$e2e_env_file" -f $(COMPOSE_FILE) -f infra/compose.e2e.yml "$$@"; }; \
	down_e2e_project() { e2e_compose down -v --remove-orphans >/dev/null 2>&1 || true; }; \
	cleanup() { down_e2e_project; rm -f "$$e2e_env_file"; }; \
	trap cleanup EXIT INT TERM; \
	if [ -z "$${E2E_ADMIN_PASSWORD:-}" ]; then \
		command -v openssl >/dev/null 2>&1 || { echo "error: openssl is required to generate per-run E2E passwords (or export E2E_ADMIN_PASSWORD and E2E_CUSTOMER_PASSWORD)" >&2; exit 1; }; \
		E2E_ADMIN_PASSWORD="$$(openssl rand -hex 24)"; export E2E_ADMIN_PASSWORD; \
	fi; \
	if [ -z "$${E2E_CUSTOMER_PASSWORD:-}" ]; then \
		command -v openssl >/dev/null 2>&1 || { echo "error: openssl is required to generate per-run E2E passwords (or export E2E_ADMIN_PASSWORD and E2E_CUSTOMER_PASSWORD)" >&2; exit 1; }; \
		E2E_CUSTOMER_PASSWORD="$$(openssl rand -hex 24)"; export E2E_CUSTOMER_PASSWORD; \
	fi; \
	printf 'E2E_ADMIN_PASSWORD=%s\nE2E_CUSTOMER_PASSWORD=%s\n' "$$E2E_ADMIN_PASSWORD" "$$E2E_CUSTOMER_PASSWORD" > "$$e2e_env_file"; \
	echo "e2e: cleaning previous $(E2E_PROJECT) project"; \
	down_e2e_project; \
	echo "e2e: building api, web, worker and migrate(tools) images"; \
	buildkit=1; \
	if [ "$${COMPOSE_BUILD_NETWORK:-}" = "host" ] || grep -q '^COMPOSE_BUILD_NETWORK=host' "$(ENV_FILE)"; then buildkit=0; fi; \
	export DOCKER_BUILDKIT="$$buildkit"; \
	e2e_compose build api web worker migrate; \
	echo "e2e: applying migrations and seed to the disposable database"; \
	e2e_compose --profile tools run --rm migrate; \
	echo "e2e: starting postgres, redis, api, web, worker and nginx-e2e"; \
	e2e_compose up -d --wait postgres redis api web worker nginx-e2e; \
	echo "e2e: running Playwright against http://127.0.0.1:$(E2E_HTTP_PORT)"; \
	E2E_BASE_URL="http://127.0.0.1:$(E2E_HTTP_PORT)" npm --prefix apps/web run test:e2e
