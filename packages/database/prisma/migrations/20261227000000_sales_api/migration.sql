-- AlterTable
ALTER TABLE "sales" ADD COLUMN     "cancelApprovedById" UUID,
ADD COLUMN     "discountApprovedById" UUID;

-- CreateTable
CREATE TABLE "approval_pins" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organizationId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "pinHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "approval_pins_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "approval_pins_organizationId_userId_key" ON "approval_pins"("organizationId", "userId");


-- At most one OPEN cash session per operator per store (ADR 0010). Prisma cannot
-- express partial unique indexes, so it is written by hand.
CREATE UNIQUE INDEX "cash_sessions_one_open_per_operator" ON "cash_sessions" ("organizationId", "openedById") WHERE "status" = 'OPEN';

-- AlterTable
ALTER TABLE "sale_items" ADD COLUMN     "position" INTEGER NOT NULL DEFAULT 0;
