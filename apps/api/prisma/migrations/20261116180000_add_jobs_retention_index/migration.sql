-- Partial index for the T64 retention sweeper.
--
-- Retention selects old terminal jobs ordered by created_at with a small
-- LIMIT. A plain (status, created_at) index can serve the IN filter but the
-- planner still has to sort the matching rows; this partial index can satisfy
-- the ORDER BY created_at ... LIMIT directly. Active jobs are not indexed.
CREATE INDEX "jobs_retention_created_at_idx"
  ON "jobs" ("created_at")
  WHERE "status" IN ('DONE', 'FAILED', 'EXPIRED');
