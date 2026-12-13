-- Contacts and company details editable in the admin panel (single row, id 1).
CREATE TABLE "SiteSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "mainPhone" TEXT,
    "viberPhone" TEXT,
    "whatsappPhone" TEXT,
    "telegram" TEXT,
    "extraContacts" TEXT,
    "parcelDropoff" TEXT,
    "companyName" TEXT,
    "orgNumber" TEXT,
    "companyAddress" TEXT,
    "privacyEmail" TEXT,
    "supportEmail" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteSettings_pkey" PRIMARY KEY ("id")
);
