/*
  Warnings:

  - The required column `session_id` was added to the `refresh_tokens` table with a prisma-level default value. This is not possible if the table is not empty. Please add this column as optional, then populate it before making it required.

*/
-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('USER', 'ADMIN');

-- CreateEnum
CREATE TYPE "AuthTokenPurpose" AS ENUM ('EMAIL_VERIFICATION', 'EMAIL_CHANGE', 'PASSWORD_RESET');

-- CreateEnum
CREATE TYPE "AdminAuditAction" AS ENUM ('USER_ROLE_CHANGED', 'USER_DISABLED', 'USER_ENABLED', 'USER_PROFILE_UPDATED', 'USER_VERIFICATION_RESENT', 'USER_PASSWORD_RESET_SENT', 'USER_SESSIONS_REVOKED', 'USER_API_KEYS_REVOKED', 'USER_DELETION_CANCELED', 'SUBSCRIPTION_GRANTED', 'SUBSCRIPTION_EXTENDED', 'SUBSCRIPTION_CANCELED', 'PAYMENT_REFUNDED', 'PLAN_CREATED', 'PLAN_UPDATED', 'JOB_RETRIED', 'DLQ_REPLAYED');

-- CreateEnum
CREATE TYPE "AdminAuditTarget" AS ENUM ('USER', 'SUBSCRIPTION', 'PAYMENT', 'PLAN', 'JOB', 'QUEUE');

-- AlterEnum
ALTER TYPE "PaymentStatus" ADD VALUE 'REFUNDED';

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "plan_name" VARCHAR(64),
ADD COLUMN     "refund_reason" VARCHAR(500),
ADD COLUMN     "refunded_at" TIMESTAMPTZ(6),
ADD COLUMN     "subscription_id" UUID;

-- AlterTable
ALTER TABLE "plans" ADD COLUMN     "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "currency" SET DEFAULT 'IRT';

-- AlterTable
ALTER TABLE "refresh_tokens" ADD COLUMN     "session_id" UUID,
ADD COLUMN     "user_agent" VARCHAR(255);

UPDATE "refresh_tokens" SET "session_id" = gen_random_uuid() WHERE "session_id" IS NULL;

ALTER TABLE "refresh_tokens" ALTER COLUMN "session_id" SET NOT NULL;

-- AlterTable
ALTER TABLE "subscriptions" ADD COLUMN     "plan_name" VARCHAR(64);

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "deletion_requested_at" TIMESTAMPTZ(6),
ADD COLUMN     "disabled_at" TIMESTAMPTZ(6),
ADD COLUMN     "display_name" VARCHAR(80),
ADD COLUMN     "email_verified_at" TIMESTAMPTZ(6),
ADD COLUMN     "last_login_at" TIMESTAMPTZ(6),
ADD COLUMN     "role" "UserRole" NOT NULL DEFAULT 'USER';

-- Existing accounts predate email verification. Treat them as verified so the
-- new non-blocking banner does not flag every historical user.
UPDATE "users" SET "email_verified_at" = "created_at" WHERE "email_verified_at" IS NULL;

-- Preserve the plan name that was current when each historical row was made.
UPDATE "subscriptions" s
SET "plan_name" = p."name"
FROM "plans" p
WHERE s."plan_id" = p."id" AND s."plan_name" IS NULL;

UPDATE "payments" pa
SET "plan_name" = p."name"
FROM "plans" p
WHERE pa."plan_id" = p."id" AND pa."plan_name" IS NULL;

-- CreateTable
CREATE TABLE "auth_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "purpose" "AuthTokenPurpose" NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "new_email" VARCHAR(320),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "used_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_audit_logs" (
    "id" UUID NOT NULL,
    "actor_user_id" UUID,
    "actor_email" VARCHAR(320) NOT NULL,
    "action" "AdminAuditAction" NOT NULL,
    "target_type" "AdminAuditTarget" NOT NULL,
    "target_id" VARCHAR(64),
    "metadata" JSONB,
    "request_id" VARCHAR(128),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "auth_tokens_token_hash_key" ON "auth_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "auth_tokens_user_id_purpose_idx" ON "auth_tokens"("user_id", "purpose");

-- CreateIndex
CREATE INDEX "auth_tokens_expires_at_idx" ON "auth_tokens"("expires_at");

-- CreateIndex
CREATE INDEX "admin_audit_logs_created_at_idx" ON "admin_audit_logs"("created_at" DESC);

-- CreateIndex
CREATE INDEX "admin_audit_logs_actor_user_id_created_at_idx" ON "admin_audit_logs"("actor_user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "admin_audit_logs_target_type_target_id_created_at_idx" ON "admin_audit_logs"("target_type", "target_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "payments_created_at_idx" ON "payments"("created_at" DESC);

-- CreateIndex
CREATE INDEX "payments_subscription_id_idx" ON "payments"("subscription_id");

-- CreateIndex
CREATE INDEX "refresh_tokens_user_id_session_id_idx" ON "refresh_tokens"("user_id", "session_id");

-- CreateIndex
CREATE INDEX "subscriptions_plan_id_status_idx" ON "subscriptions"("plan_id", "status");

-- CreateIndex
CREATE INDEX "users_role_idx" ON "users"("role");

-- CreateIndex
CREATE INDEX "users_created_at_idx" ON "users"("created_at" DESC);

-- AddForeignKey
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
