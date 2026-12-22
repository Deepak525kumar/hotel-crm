-- Account deletion requests (App Store 5.1.1(v); owner D2 + D21, 2026-12-20).
-- Expand-only: one new enum and one new table; nothing existing changes, so
-- the previous build runs unchanged against this schema.
CREATE TYPE "AccountDeletionStatus" AS ENUM ('REQUESTED', 'COMPLETED');

CREATE TABLE "AccountDeletionRequest" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "status" "AccountDeletionStatus" NOT NULL DEFAULT 'REQUESTED',
    "reason" VARCHAR(500),
    "completed_by_id" TEXT,
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountDeletionRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AccountDeletionRequest_user_id_idx" ON "AccountDeletionRequest"("user_id");
CREATE INDEX "AccountDeletionRequest_status_idx" ON "AccountDeletionRequest"("status");

ALTER TABLE "AccountDeletionRequest" ADD CONSTRAINT "AccountDeletionRequest_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AccountDeletionRequest" ADD CONSTRAINT "AccountDeletionRequest_completed_by_id_fkey" FOREIGN KEY ("completed_by_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
