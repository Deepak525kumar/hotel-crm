-- Reverses 20261215130000_room_log_ideal_minutes. Lost: the ideal minutes
-- frozen on each finished room's log; earned time then falls back to the
-- hotel default per room. Nothing else changes.
-- After running: DELETE FROM "_prisma_migrations" WHERE migration_name = '20261215130000_room_log_ideal_minutes';
ALTER TABLE "RoomLog" DROP COLUMN IF EXISTS "ideal_minutes";
