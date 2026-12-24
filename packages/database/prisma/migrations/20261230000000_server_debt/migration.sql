-- Who approved a return made by a cashier (ADR 0015).
ALTER TABLE "returns" ADD COLUMN "approvedById" UUID;

-- Receiving a purchase: retry key, so a resend does not duplicate it or its payable.
ALTER TABLE "purchases" ADD COLUMN "clientRequestId" UUID;
CREATE UNIQUE INDEX "purchases_organizationId_clientRequestId_key" ON "purchases"("organizationId", "clientRequestId");

-- Product categories: names that differ only by case cannot coexist.
-- The oldest keeps its name; the others get a number before the index is built.
WITH ranked AS (
  SELECT "id",
         row_number() OVER (
           PARTITION BY "organizationId", lower("name")
           ORDER BY "createdAt", "id"
         ) AS n
    FROM "categories"
)
UPDATE "categories" c
   SET "name" = c."name" || ' (' || ranked.n || ')'
  FROM ranked
 WHERE ranked."id" = c."id" AND ranked.n > 1;

-- CreateIndex (expression index: not expressible in schema.prisma)
CREATE UNIQUE INDEX "categories_organizationId_lower_name_key"
    ON "categories"("organizationId", lower("name"));

-- Sale payments freeze the settlement time like the fee (the cash flow no
-- longer reads the current rule). Old payments get the rule in force now.
ALTER TABLE "sale_payments" ADD COLUMN "settlementDays" INTEGER NOT NULL DEFAULT 0;
UPDATE "sale_payments" p
   SET "settlementDays" = r."settlementDays"
  FROM "card_fee_rules" r
 WHERE r."organizationId" = p."organizationId"
   AND r."method" = p."method"
   AND r."installmentsFrom" <= p."installments"
   AND p."installments" <= r."installmentsTo";
