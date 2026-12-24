
-- CreateTable
CREATE TABLE "barcode_lookups" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" TEXT NOT NULL,
    "found" BOOLEAN NOT NULL,
    "name" TEXT,
    "brand" TEXT,
    "imageUrl" TEXT,
    "source" TEXT NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "barcode_lookups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "barcode_sequences" (
    "organizationId" UUID NOT NULL,
    "nextValue" BIGINT NOT NULL DEFAULT 1,

    CONSTRAINT "barcode_sequences_pkey" PRIMARY KEY ("organizationId")
);

-- CreateIndex
CREATE UNIQUE INDEX "barcode_lookups_code_key" ON "barcode_lookups"("code");

-- CreateIndex
CREATE INDEX "barcode_lookups_expiresAt_idx" ON "barcode_lookups"("expiresAt");

