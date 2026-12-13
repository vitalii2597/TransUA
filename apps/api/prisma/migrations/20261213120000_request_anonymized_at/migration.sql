-- Retention keeps old requests as an archive and only strips their contact details.
ALTER TABLE "BookingRequest" ADD COLUMN "anonymizedAt" TIMESTAMP(3);
ALTER TABLE "ParcelRequest" ADD COLUMN "anonymizedAt" TIMESTAMP(3);
