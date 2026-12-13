-- GDPR data minimisation (2026-12-13): the seat-map booking page that collected passenger
-- document numbers was removed, and no process uses them. Drop the column and its stored values.
ALTER TABLE "BookingPassenger" DROP COLUMN "documentNumber";
