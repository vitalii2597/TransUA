-- Booking requests no longer need an account: the request carries its own contact name.
ALTER TABLE "BookingRequest" ALTER COLUMN "userId" DROP NOT NULL;
ALTER TABLE "BookingRequest" ADD COLUMN "contactName" TEXT;
