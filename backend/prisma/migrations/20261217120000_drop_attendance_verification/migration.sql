-- Attendance verification removed (owner, 2026-12-17: "remove the verify
-- attendance feature from everywhere ... and db too"). CONTRACT migration:
-- see CONTRACT beside this file. Data in these columns is discarded.
DROP INDEX IF EXISTS "Attendance_hotel_id_is_verified_idx";
ALTER TABLE "Attendance" DROP CONSTRAINT IF EXISTS "Attendance_verified_by_id_fkey";
ALTER TABLE "Attendance" DROP COLUMN IF EXISTS "is_verified",
  DROP COLUMN IF EXISTS "verified_by_id",
  DROP COLUMN IF EXISTS "verified_at";
