-- T70: paid plans are priced in Toman and paid through Zarinpal.
--
-- The supported seed owns exactly the free/pro rows. Refuse to reinterpret a
-- custom plan's USD-cents value as Toman silently; those rows must be priced
-- explicitly before deploying this migration.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "plans" WHERE "id" NOT IN ('free', 'pro')) THEN
    RAISE EXCEPTION 'T70 migration expected only the free and pro plans';
  END IF;
END $$;

ALTER TABLE "plans" RENAME COLUMN "price_cents" TO "price_toman";

UPDATE "plans"
SET "price_toman" = 0, "currency" = 'IRT'
WHERE "id" = 'free';

UPDATE "plans"
SET "price_toman" = 190000, "currency" = 'IRT'
WHERE "id" = 'pro';

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'PAID', 'FAILED', 'CANCELED');

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "plan_id" VARCHAR(32) NOT NULL,
    "provider" VARCHAR(32) NOT NULL DEFAULT 'zarinpal',
    "authority" VARCHAR(64),
    "ref_id" VARCHAR(64),
    "amount_toman" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'IRT',
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "paid_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payments_authority_key" ON "payments"("authority");

-- CreateIndex
CREATE INDEX "payments_user_id_created_at_idx" ON "payments"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "payments_status_created_at_idx" ON "payments"("status", "created_at");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
