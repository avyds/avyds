-- Runs only when the Postgres data volume is initialized for the first time.
-- Keep the database name in sync with POSTGRES_TEST_DB in infra/.env.example.
SELECT 'CREATE DATABASE signalo_test'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'signalo_test')\gexec
