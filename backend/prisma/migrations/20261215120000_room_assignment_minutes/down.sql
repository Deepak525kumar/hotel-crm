-- Reverses 20261215120000_room_assignment_minutes. Drops ONLY the columns
-- and index it added. Lost: room assignments, ideal minutes and the
-- actual/ideal minutes recorded per finished room. RoomLog, attendance and
-- clock times are untouched.
-- After running: DELETE FROM "_prisma_migrations" WHERE migration_name = '20261215120000_room_assignment_minutes';
DROP INDEX IF EXISTS "RoomDay_assigned_to_id_day_idx";
ALTER TABLE "RoomDay" DROP COLUMN IF EXISTS "actual_minutes";
ALTER TABLE "RoomDay" DROP COLUMN IF EXISTS "ideal_minutes_snapshot";
ALTER TABLE "RoomDay" DROP COLUMN IF EXISTS "assigned_at";
ALTER TABLE "RoomDay" DROP COLUMN IF EXISTS "assigned_by_id";
ALTER TABLE "RoomDay" DROP COLUMN IF EXISTS "assigned_to_id";
ALTER TABLE "HotelRoom" DROP COLUMN IF EXISTS "ideal_minutes";
ALTER TABLE "Hotel" DROP COLUMN IF EXISTS "default_room_minutes";
