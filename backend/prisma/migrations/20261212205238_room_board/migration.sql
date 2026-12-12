-- CreateEnum
CREATE TYPE "RoomOccupancy" AS ENUM ('VACANT', 'DEPARTURE', 'STAYOVER', 'ARRIVAL', 'DEPARTURE_ARRIVAL', 'OCCUPIED');

-- CreateEnum
CREATE TYPE "RoomCleaningStatus" AS ENUM ('UNCLEAN', 'IN_PROGRESS', 'INSPECTION', 'CLEAN', 'DND', 'OUT_OF_ORDER', 'OUT_OF_SERVICE', 'NO_SERVICE');

-- CreateEnum
CREATE TYPE "RoomKind" AS ENUM ('ROOM', 'PUBLIC_AREA');

-- CreateEnum
CREATE TYPE "RoomStatusSource" AS ENUM ('APP', 'ORLA', 'SYSTEM');

-- CreateTable
CREATE TABLE "HotelFloor" (
    "id" TEXT NOT NULL,
    "hotel_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HotelFloor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HotelRoom" (
    "id" TEXT NOT NULL,
    "hotel_id" TEXT NOT NULL,
    "floor_id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "room_key" TEXT NOT NULL,
    "kind" "RoomKind" NOT NULL DEFAULT 'ROOM',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HotelRoom_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoomDay" (
    "id" TEXT NOT NULL,
    "room_id" TEXT NOT NULL,
    "hotel_id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "occupancy" "RoomOccupancy" NOT NULL DEFAULT 'VACANT',
    "cleaning_status" "RoomCleaningStatus" NOT NULL DEFAULT 'CLEAN',
    "cleaned_by_id" TEXT,
    "cleaning_started_at" TIMESTAMP(3),
    "cleaning_finished_at" TIMESTAMP(3),
    "room_log_id" TEXT,
    "occupancy_set_by_id" TEXT,
    "occupancy_set_at" TIMESTAMP(3),
    "status_changed_by_id" TEXT,
    "status_changed_at" TIMESTAMP(3),
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoomDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoomStatusEvent" (
    "id" TEXT NOT NULL,
    "room_day_id" TEXT NOT NULL,
    "from_status" "RoomCleaningStatus",
    "to_status" "RoomCleaningStatus" NOT NULL,
    "actor_id" TEXT,
    "source" "RoomStatusSource" NOT NULL DEFAULT 'APP',
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoomStatusEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HotelFloor_hotel_id_name_key" ON "HotelFloor"("hotel_id", "name");

-- CreateIndex
CREATE INDEX "HotelRoom_floor_id_idx" ON "HotelRoom"("floor_id");

-- CreateIndex
CREATE UNIQUE INDEX "HotelRoom_hotel_id_room_key_key" ON "HotelRoom"("hotel_id", "room_key");

-- CreateIndex
CREATE UNIQUE INDEX "RoomDay_room_log_id_key" ON "RoomDay"("room_log_id");

-- CreateIndex
CREATE INDEX "RoomDay_hotel_id_day_idx" ON "RoomDay"("hotel_id", "day");

-- CreateIndex
CREATE INDEX "RoomDay_cleaned_by_id_day_idx" ON "RoomDay"("cleaned_by_id", "day");

-- CreateIndex
CREATE UNIQUE INDEX "RoomDay_room_id_day_key" ON "RoomDay"("room_id", "day");

-- CreateIndex
CREATE INDEX "RoomStatusEvent_room_day_id_at_idx" ON "RoomStatusEvent"("room_day_id", "at");

-- AddForeignKey
ALTER TABLE "HotelFloor" ADD CONSTRAINT "HotelFloor_hotel_id_fkey" FOREIGN KEY ("hotel_id") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HotelRoom" ADD CONSTRAINT "HotelRoom_hotel_id_fkey" FOREIGN KEY ("hotel_id") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HotelRoom" ADD CONSTRAINT "HotelRoom_floor_id_fkey" FOREIGN KEY ("floor_id") REFERENCES "HotelFloor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomDay" ADD CONSTRAINT "RoomDay_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "HotelRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomDay" ADD CONSTRAINT "RoomDay_hotel_id_fkey" FOREIGN KEY ("hotel_id") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomDay" ADD CONSTRAINT "RoomDay_cleaned_by_id_fkey" FOREIGN KEY ("cleaned_by_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomDay" ADD CONSTRAINT "RoomDay_room_log_id_fkey" FOREIGN KEY ("room_log_id") REFERENCES "RoomLog"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomStatusEvent" ADD CONSTRAINT "RoomStatusEvent_room_day_id_fkey" FOREIGN KEY ("room_day_id") REFERENCES "RoomDay"("id") ON DELETE CASCADE ON UPDATE CASCADE;
