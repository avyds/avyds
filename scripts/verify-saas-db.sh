#!/usr/bin/env bash
# Verify T21 schema, seed, and core database constraints against the disposable
# test database. Secrets are sourced from infra/.env and never printed.
set -euo pipefail

script_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
repo_root="$(CDPATH= cd -- "$script_dir/.." && pwd)"
cd "$repo_root"

env_file="${ENV_FILE:-infra/.env}"
compose_file="${COMPOSE_FILE:-infra/compose.yml}"
compose_test_file="${COMPOSE_TEST_FILE:-infra/compose.test.yml}"

if [[ ! -f "$env_file" ]]; then
  echo "error: missing $env_file; run 'make env' first" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
. "$env_file"
set +a

: "${POSTGRES_USER:?POSTGRES_USER is required}"
: "${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is required}"
postgres_test_db="${POSTGRES_TEST_DB:-signalo_test}"

compose_cmd=(
  docker compose
  --env-file "$env_file"
  -f "$compose_file"
  -f "$compose_test_file"
)

fail() {
  printf 'DB_VERIFY_FAILED: %s\n' "$*" >&2
  exit 1
}

psql_db() {
  # PGPASSWORD is passed by name only (value taken from the host environment),
  # so the secret never appears in a process argument list.
  "${compose_cmd[@]}" exec -T -e PGPASSWORD postgres \
    psql -h postgres -U "$POSTGRES_USER" -d "$postgres_test_db" \
    -X -q -t -A -v ON_ERROR_STOP=1 "$@"
}

scalar() {
  psql_db -c "$1"
}

expect_t() {
  local label="$1"
  local query="$2"
  local value
  value="$(scalar "$query")"
  [[ "$value" == "t" ]] || fail "$label"
}

user_id=""
cleanup() {
  if [[ -n "${user_id:-}" ]]; then
    psql_db -c "DELETE FROM users WHERE id = '${user_id}'" >/dev/null 2>&1 || true
    user_id=""
  fi
}
trap cleanup EXIT

if ! scalar "SELECT 1" >/dev/null 2>&1; then
  fail "cannot connect to ${postgres_test_db} through the test overlay"
fi

missing_tables="$(scalar "
  SELECT string_agg(t, ', ' ORDER BY t)
  FROM unnest(ARRAY[
    'users',
    'refresh_tokens',
    'plans',
    'subscriptions',
    'jobs',
    'forecast_results',
    'usage_ledger',
    'payments'
  ]::text[]) AS t
  WHERE to_regclass('public.' || t) IS NULL
")"
[[ -z "$missing_tables" ]] || fail "missing tables: $missing_tables"

expect_t "expected JobStatus, SubscriptionStatus and PaymentStatus enums" "
  SELECT count(*) = 3
  FROM pg_type
  WHERE typname IN ('JobStatus', 'SubscriptionStatus', 'PaymentStatus')
    AND typtype = 'e'
"

expect_t "partial unique index subscriptions_one_active_per_user is missing or invalid" "
  SELECT count(*) = 1
  FROM pg_index i
  JOIN pg_class c ON c.oid = i.indexrelid
  WHERE c.relname = 'subscriptions_one_active_per_user'
    AND i.indisunique
    AND i.indpred IS NOT NULL
"

expect_t "payments.authority must have a single-column unique index" "
  SELECT count(*) = 1
  FROM pg_index i
  JOIN pg_class t ON t.oid = i.indrelid
  JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY (i.indkey)
  WHERE t.relname = 'payments'
    AND a.attname = 'authority'
    AND i.indisunique
    AND i.indnatts = 1
"

expect_t "usage_ledger.job_id must be nullable" "
  SELECT is_nullable = 'YES'
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'usage_ledger'
    AND column_name = 'job_id'
"

expect_t "usage_ledger.job_id must have a single-column unique index" "
  SELECT count(*) = 1
  FROM pg_index i
  JOIN pg_class t ON t.oid = i.indrelid
  JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY (i.indkey)
  WHERE t.relname = 'usage_ledger'
    AND a.attname = 'job_id'
    AND i.indisunique
    AND i.indnatts = 1
"

expect_t "seed must contain exactly the free and pro plans" "
  SELECT count(*) = 2
  FROM plans
  WHERE id IN ('free', 'pro')
"

expect_t "plans table must contain exactly two rows after seeding" "
  SELECT count(*) = 2
  FROM plans
"

expect_t "free plan quotas do not match the seed" "
  SELECT (
    name = 'Free'
    AND monthly_job_quota = 20
    AND daily_job_quota = 5
    AND max_candles = 1000
    AND max_concurrent_jobs = 2
    AND allowed_analyses = ARRAY['technical', 'fundamental', 'candle', 'indicator']::text[]
    AND allowed_methods = ARRAY['ml', 'dl']::text[]
    AND price_toman = 0
    AND currency = 'IRT'
    AND is_active = true
  )
  FROM plans
  WHERE id = 'free'
"

expect_t "pro plan quotas do not match the seed" "
  SELECT (
    name = 'Pro'
    AND monthly_job_quota = 500
    AND daily_job_quota = 50
    AND max_candles = 5000
    AND max_concurrent_jobs = 5
    AND allowed_analyses = ARRAY['technical', 'fundamental', 'candle', 'indicator']::text[]
    AND allowed_methods = ARRAY['ml', 'dl']::text[]
    AND price_toman = 190000
    AND currency = 'IRT'
    AND is_active = true
  )
  FROM plans
  WHERE id = 'pro'
"

verify_email="t21-verify-$(date +%s)-$$@example.invalid"
user_id="$(scalar "
  INSERT INTO users (id, email, password_hash)
  VALUES (gen_random_uuid(), '${verify_email}', 'verify-only')
  RETURNING id
")"
[[ -n "$user_id" ]] || fail "could not create temporary user"

psql_db -c "
  INSERT INTO subscriptions (
    id, user_id, plan_id, status, current_period_start, current_period_end
  )
  VALUES (
    gen_random_uuid(), '${user_id}', 'free', 'ACTIVE', now(), now() + interval '30 days'
  )
" >/dev/null

if second_subscription_error="$(psql_db -c "
  INSERT INTO subscriptions (
    id, user_id, plan_id, status, current_period_start, current_period_end
  )
  VALUES (
    gen_random_uuid(), '${user_id}', 'free', 'ACTIVE', now(), now() + interval '30 days'
  )
" 2>&1)"; then
  fail "second ACTIVE subscription for the same user was accepted"
fi

grep -qE 'subscriptions_one_active_per_user|duplicate key value' \
  <<<"$second_subscription_error" ||
  fail "second ACTIVE subscription failed for an unexpected reason"

expect_t "expected exactly one ACTIVE subscription for the temporary user" "
  SELECT count(*) = 1
  FROM subscriptions
  WHERE user_id = '${user_id}'
    AND status = 'ACTIVE'
"

if foreign_key_error="$(psql_db -c "
  INSERT INTO subscriptions (
    id, user_id, plan_id, status, current_period_start, current_period_end
  )
  VALUES (
    gen_random_uuid(), gen_random_uuid(), 'free', 'ACTIVE', now(), now() + interval '1 day'
  )
" 2>&1)"; then
  fail "subscription with a missing user_id was accepted"
fi

grep -qE 'subscriptions_user_id_fkey|foreign key constraint' \
  <<<"$foreign_key_error" ||
  fail "missing-user subscription failed for an unexpected reason"

job_id="$(scalar "
  INSERT INTO jobs (id, user_id, params_json, status)
  VALUES (gen_random_uuid(), '${user_id}', '{}'::jsonb, 'QUEUED')
  RETURNING id
")"
[[ -n "$job_id" ]] || fail "could not create temporary job"

if job_foreign_key_error="$(psql_db -c "
  INSERT INTO usage_ledger (id, user_id, job_id, candles, period_start)
  VALUES (gen_random_uuid(), '${user_id}', gen_random_uuid(), 1, now())
" 2>&1)"; then
  fail "usage_ledger row with a missing job_id was accepted"
fi

grep -qE 'usage_ledger_job_id_fkey|foreign key constraint' \
  <<<"$job_foreign_key_error" ||
  fail "missing-job usage_ledger failed for an unexpected reason"

psql_db -c "
  INSERT INTO usage_ledger (id, user_id, job_id, candles, period_start)
  VALUES (gen_random_uuid(), '${user_id}', '${job_id}', 100, now())
" >/dev/null

if duplicate_usage_error="$(psql_db -c "
  INSERT INTO usage_ledger (id, user_id, job_id, candles, period_start)
  VALUES (gen_random_uuid(), '${user_id}', '${job_id}', 100, now())
" 2>&1)"; then
  fail "duplicate usage_ledger row for the same job_id was accepted"
fi

grep -qE 'usage_ledger_job_id_key|duplicate key value' \
  <<<"$duplicate_usage_error" ||
  fail "duplicate usage_ledger failed for an unexpected reason"

psql_db -c "DELETE FROM jobs WHERE id = '${job_id}'" >/dev/null

expect_t "deleting a job must set usage_ledger.job_id to NULL" "
  SELECT count(*) = 1
  FROM usage_ledger
  WHERE user_id = '${user_id}'
    AND job_id IS NULL
"

psql_db -c "
  INSERT INTO usage_ledger (id, user_id, job_id, candles, period_start)
  VALUES (gen_random_uuid(), '${user_id}', NULL, 1, now())
" >/dev/null

expect_t "usage_ledger.job_id must accept NULL" "
  SELECT count(*) = 2
  FROM usage_ledger
  WHERE user_id = '${user_id}'
    AND job_id IS NULL
"

psql_db -c "DELETE FROM users WHERE id = '${user_id}'" >/dev/null

expect_t "temporary user cleanup must cascade to subscriptions, jobs, and usage_ledger" "
  SELECT (
    (SELECT count(*) FROM subscriptions WHERE user_id = '${user_id}') +
    (SELECT count(*) FROM jobs WHERE user_id = '${user_id}') +
    (SELECT count(*) FROM usage_ledger WHERE user_id = '${user_id}')
  ) = 0
"

user_id=""
printf 'DB_VERIFY_OK\n'
