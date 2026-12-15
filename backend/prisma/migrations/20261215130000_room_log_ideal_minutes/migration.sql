-- Earned time per finish, frozen on the cleaner's own room log (review
-- 2026-12-15). Counting it from RoomDay.cleaned_by_id let a manager re-clean
-- (which clears cleaned_by) take minutes off a shift already over.
-- Expand-only: one nullable column; the previous build ignores it.
ALTER TABLE "RoomLog" ADD COLUMN "ideal_minutes" INTEGER;
