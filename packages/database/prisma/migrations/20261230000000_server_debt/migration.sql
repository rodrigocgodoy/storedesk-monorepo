-- Who approved a return made by a cashier (ADR 0015).
ALTER TABLE "returns" ADD COLUMN "approvedById" UUID;
