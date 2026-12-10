-- CreateTable
CREATE TABLE "ParcelRequest" (
    "id" TEXT NOT NULL,
    "scheduleRunId" TEXT NOT NULL,
    "direction" "TravelDirection" NOT NULL,
    "senderName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "extraPhone" TEXT,
    "pickupAddress" TEXT NOT NULL,
    "comment" TEXT,
    "status" "BookingRequestStatus" NOT NULL DEFAULT 'NEW',
    "pickupDate" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ParcelRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ParcelRequest_scheduleRunId_idx" ON "ParcelRequest"("scheduleRunId");

-- CreateIndex
CREATE INDEX "ParcelRequest_phone_idx" ON "ParcelRequest"("phone");

-- AddForeignKey
ALTER TABLE "ParcelRequest" ADD CONSTRAINT "ParcelRequest_scheduleRunId_fkey" FOREIGN KEY ("scheduleRunId") REFERENCES "ScheduleRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
