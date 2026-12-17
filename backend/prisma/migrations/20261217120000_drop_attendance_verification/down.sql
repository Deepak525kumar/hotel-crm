-- Puts the columns back EMPTY: who verified what, and when, is not
-- recoverable from this file. Restore the pre-deploy RDS snapshot for the
-- values (docs/ops/ROLLBACK.md).
ALTER TABLE "Attendance" ADD COLUMN IF NOT EXISTS "is_verified" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "verified_by_id" TEXT,
  ADD COLUMN IF NOT EXISTS "verified_at" TIMESTAMP(3);
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_verified_by_id_fkey" FOREIGN KEY ("verified_by_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "Attendance_hotel_id_is_verified_idx" ON "Attendance"("hotel_id", "is_verified");
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261217120000_drop_attendance_verification';
