-- CreateEnum
CREATE TYPE "SaleReviewReason" AS ENUM ('DISCOUNT_ABOVE_LIMIT', 'PRICE_MISMATCH', 'ITEM_UNAVAILABLE', 'OUTSIDE_SESSION_WINDOW', 'STOCK_CONFLICT');

-- AlterTable
ALTER TABLE "sales" ADD COLUMN     "reviewNote" TEXT,
ADD COLUMN     "reviewReasons" "SaleReviewReason"[] DEFAULT ARRAY[]::"SaleReviewReason"[],
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedById" UUID;

-- Offline stock conflicts stored before this column existed still need a look.
UPDATE "sales" SET "reviewReasons" = ARRAY['STOCK_CONFLICT']::"SaleReviewReason"[]
WHERE "origin" = 'OFFLINE_SYNC' AND "hasStockConflict" AND "stockOverrideById" IS NULL;
