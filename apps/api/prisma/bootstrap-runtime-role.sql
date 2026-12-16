-- Idempotent runtime-role bootstrap (issue #21).
--
-- Template placeholders (substituted by scripts/bootstrap-runtime-role.mjs,
-- which validates every value before substitution; never edit the rendered
-- output by hand):
--
--   __RUNTIME_ROLE__       least-privilege login role for the API runtime
--   __RUNTIME_DB_PASSWORD__  password literal for that role (escaped by the
--                          runner; the temp config value below is cleared
--                          at the end of this file)
--   __OWNER_ROLE__         migration/owner role (DIRECT_URL user); future
--                          tables/sequences it creates inherit the grants
--                          below via ALTER DEFAULT PRIVILEGES
--   __DATABASE_NAME__      database the migration tools connect to
--
-- Run as the owner (DIRECT_URL) BEFORE `prisma migrate deploy`; the npm
-- script `prisma:migrate:deploy` chains this automatically. Safe to re-run:
-- the role is created only when missing, its password is reset to the env
-- value (this is the rotation path for RUNTIME_DB_PASSWORD), dangerous
-- attributes are stripped, and grants are re-applied to existing objects.
-- This file runs on existing volumes too (docker-entrypoint-initdb.d
-- scripts do not), which is what makes the staging upgrade self-migrating.

SELECT set_config('signalo.runtime_password', '__RUNTIME_DB_PASSWORD__', false);

DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '__RUNTIME_ROLE__') THEN
        EXECUTE format(
            'CREATE ROLE %I LOGIN PASSWORD %L',
            '__RUNTIME_ROLE__',
            current_setting('signalo.runtime_password')
        );
    END IF;
END $$;

ALTER ROLE "__RUNTIME_ROLE__"
    WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
    PASSWORD '__RUNTIME_DB_PASSWORD__';

SELECT set_config('signalo.runtime_password', '', false);

GRANT CONNECT ON DATABASE "__DATABASE_NAME__" TO "__RUNTIME_ROLE__";

-- DDL stays impossible for the runtime role: no CREATE on the schema (so
-- DROP/CREATE TABLE fail with permission denied) and it owns no objects.
REVOKE CREATE ON SCHEMA public FROM "__RUNTIME_ROLE__";
GRANT USAGE ON SCHEMA public TO "__RUNTIME_ROLE__";

-- DML on everything that already exists, plus sequences for future
-- serial/identity columns (the current schema uses uuid/varchar ids, so
-- today this is future-proofing only).
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "__RUNTIME_ROLE__";
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO "__RUNTIME_ROLE__";

-- Tables/sequences created by later migrations (as __OWNER_ROLE__) grant
-- the same DML to the runtime role automatically.
ALTER DEFAULT PRIVILEGES FOR ROLE "__OWNER_ROLE__" IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO "__RUNTIME_ROLE__";
ALTER DEFAULT PRIVILEGES FOR ROLE "__OWNER_ROLE__" IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES TO "__RUNTIME_ROLE__";
