-- pg_trgm GIN indexes for substring (ILIKE '%term%') searches.
--
-- Admin user search filters users.email/display_name, admin payment search
-- filters payments.ref_id/authority and the joined users.email, and public
-- blog search filters blog_posts.title/excerpt. A leading-wildcard match
-- cannot use a b-tree index; a pg_trgm GIN index can.
--
-- Prisma cannot manage PostgreSQL extensions, so the extension is created
-- here by hand. The indexes themselves ARE declared in schema.prisma
-- (`type: Gin`, `ops: raw("gin_trgm_ops")`) so `prisma migrate dev` preserves
-- them; this migration creates them for existing databases. pg_trgm is a
-- trusted extension on PostgreSQL 13+, so the database owner (the DIRECT_URL
-- role used by `prisma migrate deploy`) may run CREATE EXTENSION; on older
-- servers a superuser must run the CREATE EXTENSION pre-step first.
--
-- Locking (issue #56 runbook): a plain CREATE INDEX takes a SHARE lock and
-- blocks writes on the table until the build finishes. On the sizes measured
-- for #57 (50k users, 50k blog posts) each build took < 0.5 s. If a production
-- table is much larger, create the indexes CONCURRENTLY outside Prisma's
-- transaction first (see docs/guides/SAAS_OPERATIONS_FA.md), then let this
-- migration be an IF NOT EXISTS no-op.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "users_email_idx" ON "users" USING GIN ("email" gin_trgm_ops);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "users_display_name_idx" ON "users" USING GIN ("display_name" gin_trgm_ops);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "blog_posts_title_idx" ON "blog_posts" USING GIN ("title" gin_trgm_ops);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "blog_posts_excerpt_idx" ON "blog_posts" USING GIN ("excerpt" gin_trgm_ops);
