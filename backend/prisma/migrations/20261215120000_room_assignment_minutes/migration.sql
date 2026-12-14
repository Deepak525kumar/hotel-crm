-- Room assignment, ideal cleaning time, earned time (owner, 2026-12-15).
-- Expand-only: new nullable/defaulted columns and one index; the previous
-- build runs unchanged against this schema.
ALTER TABLE "Hotel" ADD COLUMN "default_room_minutes" INTEGER NOT NULL DEFAULT 30;
ALTER TABLE "HotelRoom" ADD COLUMN "ideal_minutes" INTEGER;
ALTER TABLE "RoomDay" ADD COLUMN "assigned_to_id" TEXT;
ALTER TABLE "RoomDay" ADD COLUMN "assigned_by_id" TEXT;
ALTER TABLE "RoomDay" ADD COLUMN "assigned_at" TIMESTAMP(3);
ALTER TABLE "RoomDay" ADD COLUMN "ideal_minutes_snapshot" INTEGER;
ALTER TABLE "RoomDay" ADD COLUMN "actual_minutes" INTEGER;
CREATE INDEX "RoomDay_assigned_to_id_day_idx" ON "RoomDay"("assigned_to_id", "day");
