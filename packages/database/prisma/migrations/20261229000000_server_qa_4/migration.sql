-- AlterTable
ALTER TABLE "cash_sessions" ADD COLUMN "refusedWithdrawalCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "product_variants" ADD COLUMN "stockPending" BOOLEAN NOT NULL DEFAULT false;

-- Products already registered at the counter and never counted sell freely too.
UPDATE "product_variants" v SET "stockPending" = true
 WHERE EXISTS (
         SELECT 1 FROM "audit_logs" a
          WHERE a."action" = 'product.quick_create'
            AND a."targetId" = v."productId"::text
       )
   AND NOT EXISTS (
         SELECT 1 FROM "stock_movements" m
          WHERE m."variantId" = v."id" AND m."type"::text NOT IN ('SALE', 'SALE_CANCEL')
       );

-- Names that differ only by case get a number before the index is built.
-- The store's default category keeps its name.
WITH ranked AS (
  SELECT "id",
         row_number() OVER (
           PARTITION BY "organizationId", "kind", lower("name")
           ORDER BY ("systemKey" IS NULL), "createdAt", "id"
         ) AS n
    FROM "financial_categories"
)
UPDATE "financial_categories" c
   SET "name" = c."name" || ' (' || ranked.n || ')'
  FROM ranked
 WHERE ranked."id" = c."id" AND ranked.n > 1;

-- CreateIndex (expression index: not expressible in schema.prisma)
CREATE UNIQUE INDEX "financial_categories_organizationId_kind_lower_name_key"
    ON "financial_categories"("organizationId", "kind", lower("name"));
