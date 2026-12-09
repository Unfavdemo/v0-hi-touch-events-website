-- AlterTable
ALTER TABLE "User"
ADD COLUMN "hitouchVendorId" TEXT,
ADD COLUMN "hitouchStatus" TEXT,
ADD COLUMN "hitouchPreferred" BOOLEAN,
ADD COLUMN "hitouchW9OnFile" BOOLEAN,
ADD COLUMN "hitouchCoiExpires" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "HiTouchVendorSyncJob" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "documentIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HiTouchVendorSyncJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HiTouchEngagement" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "hitouchVendorId" TEXT NOT NULL,
    "eventDate" TIMESTAMP(3) NOT NULL,
    "client" TEXT,
    "project" TEXT,
    "service" TEXT,
    "contractAmount" DECIMAL(12,2),
    "paidInFull" BOOLEAN NOT NULL DEFAULT false,
    "syncSourceKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HiTouchEngagement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_hitouchVendorId_key" ON "User"("hitouchVendorId");
CREATE INDEX "HiTouchVendorSyncJob_completedAt_availableAt_idx" ON "HiTouchVendorSyncJob"("completedAt", "availableAt");
CREATE INDEX "HiTouchVendorSyncJob_vendorId_completedAt_createdAt_idx" ON "HiTouchVendorSyncJob"("vendorId", "completedAt", "createdAt");
CREATE UNIQUE INDEX "HiTouchEngagement_syncSourceKey_key" ON "HiTouchEngagement"("syncSourceKey");
CREATE INDEX "HiTouchEngagement_vendorId_eventDate_idx" ON "HiTouchEngagement"("vendorId", "eventDate");

-- AddForeignKey
ALTER TABLE "HiTouchVendorSyncJob" ADD CONSTRAINT "HiTouchVendorSyncJob_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HiTouchEngagement" ADD CONSTRAINT "HiTouchEngagement_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
