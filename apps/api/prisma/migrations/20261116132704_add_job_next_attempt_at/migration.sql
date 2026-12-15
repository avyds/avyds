-- AlterTable
ALTER TABLE "jobs" ADD COLUMN     "next_attempt_at" TIMESTAMPTZ(6);

-- CreateIndex
CREATE INDEX "jobs_status_next_attempt_at_idx" ON "jobs"("status", "next_attempt_at");
