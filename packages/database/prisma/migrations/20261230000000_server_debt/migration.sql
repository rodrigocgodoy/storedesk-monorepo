-- Who approved a return made by a cashier (ADR 0015).
ALTER TABLE "returns" ADD COLUMN "approvedById" UUID;

-- Receiving a purchase: retry key, so a resend does not duplicate it or its payable.
ALTER TABLE "purchases" ADD COLUMN "clientRequestId" UUID;
CREATE UNIQUE INDEX "purchases_organizationId_clientRequestId_key" ON "purchases"("organizationId", "clientRequestId");
