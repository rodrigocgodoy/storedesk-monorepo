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
