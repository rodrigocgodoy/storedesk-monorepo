import type { Prisma } from '@repo/database'
import { isStorageEnabled, publicUrlFor } from '@/modules/storage/client.js'

export const imageUrl = (key: string | null) =>
  key && isStorageEnabled ? publicUrlFor(key) : null

/** Prisma `include` that loads everything the product DTOs need. */
export const productInclude = (includeArchived: boolean) =>
  ({
    variants: {
      where: includeArchived ? undefined : { isActive: true },
      orderBy: { sku: 'asc' },
      include: {
        barcodes: { orderBy: { createdAt: 'asc' } },
        stockLevel: { select: { quantityMilli: true } },
      },
    },
  }) satisfies Prisma.ProductsInclude

export type ProductRow = Prisma.ProductsGetPayload<{
  include: ReturnType<typeof productInclude>
}>
export type VariantRow = ProductRow['variants'][number]

function attributesOf(
  value: Prisma.JsonValue | null,
): Record<string, string> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }
  const out: Record<string, string> = {}
  for (const [key, item] of Object.entries(value)) out[key] = String(item)
  return out
}

/**
 * Variant DTO. `withCost = false` builds the object WITHOUT the `costCents`
 * key at all (not just undefined): a cashier must never receive cost (ADR 0005).
 */
export function toVariant(row: VariantRow, withCost: boolean) {
  const base = {
    id: row.id,
    productId: row.productId,
    sku: row.sku,
    name: row.name,
    attributes: attributesOf(row.attributes),
    priceCents: row.priceCents,
    minStockMilli: row.minStockMilli,
    quantityMilli: row.stockLevel?.quantityMilli ?? 0,
    stockPending: row.stockPending,
    imageKey: row.imageKey,
    imageUrl: imageUrl(row.imageKey),
    isActive: row.isActive,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    barcodes: row.barcodes.map(b => ({ id: b.id, code: b.code })),
  }
  return withCost ? { ...base, costCents: row.costCents } : base
}

/** Product DTO; `full = false` hides cost and supplier (cashier view). */
export function toProduct(row: ProductRow, full: boolean) {
  const base = {
    id: row.id,
    name: row.name,
    description: row.description,
    categoryId: row.categoryId,
    unit: row.unit,
    imageKey: row.imageKey,
    imageUrl: imageUrl(row.imageKey),
    isActive: row.isActive,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
  const variants = row.variants.map(v => toVariant(v, full))
  return full
    ? { ...base, supplierId: row.supplierId, variants }
    : { ...base, variants }
}
