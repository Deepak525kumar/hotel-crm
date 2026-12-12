-- Reverses 20261212205238_room_board (ADR-076). Drops ONLY what that
-- migration created; no pre-existing table is touched. Data in these tables
-- (room lists, daily occupancy/status) is lost -- RoomLog and
-- QualityVerification, which hold who cleaned and checked what, are not.
-- After running: DELETE FROM "_prisma_migrations" WHERE migration_name = '20261212205238_room_board';
DROP TABLE IF EXISTS "RoomStatusEvent";
DROP TABLE IF EXISTS "RoomDay";
DROP TABLE IF EXISTS "HotelRoom";
DROP TABLE IF EXISTS "HotelFloor";
DROP TYPE IF EXISTS "RoomStatusSource";
DROP TYPE IF EXISTS "RoomKind";
DROP TYPE IF EXISTS "RoomCleaningStatus";
DROP TYPE IF EXISTS "RoomOccupancy";
