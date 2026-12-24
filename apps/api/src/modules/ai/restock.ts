import { prisma } from '@repo/database'
import { completedSales } from '@/modules/reports/service.js'
import { addDays, localDate, storeTimezone } from '@/utils/store-time.js'

/** Window used to measure how fast each variant sells. */
export const RESTOCK_WINDOW_DAYS = 28

export type RestockRow = {
  variantId: string
  productId: string
  productName: string
  variantName: string
  supplierId: string | null
  unit: 'UNIT' | 'KG'
  stockMilli: number
  soldMilli: number
  avgDailyMilli: number
  coverageDays: number | null
  suggestedMilli: number
}

/**
 * The restock math. It lives in code, never in the model:
 *   avgDaily  = sold in the last 28 days / 28
 *   coverage  = stock / avgDaily
 *   suggested = max(0, ceil(avgDaily * targetDays - stock))
 * A variant with no sale in the window gets no suggestion. Units sold by the
 * piece round up to a whole piece. Known simplification: days with no stock
 * still count in the 28 (a stock-out understates the rate); see ENTREGA.md.
 */
export const suggestedMilli = (
  avgDailyMilli: number,
  targetDays: number,
  stockMilli: number,
  unit: 'UNIT' | 'KG',
): number => {
  const raw = Math.ceil(avgDailyMilli * targetDays - stockMilli)
  if (raw <= 0) return 0
  return unit === 'UNIT' ? Math.ceil(raw / 1000) * 1000 : raw
}

export async function computeRestock(
  organizationId: string,
  targetDays: number,
): Promise<RestockRow[]> {
  const tz = await storeTimezone(organizationId)
  const to = localDate(new Date(), tz)
  const range = { from: addDays(to, -(RESTOCK_WINDOW_DAYS - 1)), to }
  const rows = await prisma.$queryRaw<
    {
      variantId: string
      productId: string
      productName: string
      variantName: string
      supplierId: string | null
      unit: 'UNIT' | 'KG'
      stock: number
      sold: bigint
    }[]
  >`SELECT v."id" AS "variantId", p."id" AS "productId", p."name" AS "productName",
           v."name" AS "variantName", p."supplierId", p."unit"::text AS "unit",
           COALESCE(l."quantityMilli", 0) AS "stock",
           SUM(i."quantityMilli") AS "sold"
      FROM "sale_items" i
      JOIN "sales" s ON s."id" = i."saleId"
      JOIN "product_variants" v ON v."id" = i."variantId"
      JOIN "products" p ON p."id" = v."productId"
      LEFT JOIN "stock_levels" l ON l."variantId" = v."id"
     WHERE ${completedSales(organizationId, range, tz)} AND v."isActive" = true
     GROUP BY v."id", p."id", p."name", v."name", p."supplierId", p."unit", l."quantityMilli"`
  const out: RestockRow[] = []
  for (const r of rows) {
    const soldMilli = Number(r.sold)
    if (soldMilli <= 0) continue
    const avgDailyMilli = soldMilli / RESTOCK_WINDOW_DAYS
    const stockMilli = Number(r.stock)
    const suggested = suggestedMilli(
      avgDailyMilli,
      targetDays,
      stockMilli,
      r.unit,
    )
    if (suggested <= 0) continue
    out.push({
      variantId: r.variantId,
      productId: r.productId,
      productName: r.productName,
      variantName: r.variantName,
      supplierId: r.supplierId,
      unit: r.unit,
      stockMilli,
      soldMilli,
      avgDailyMilli,
      coverageDays:
        avgDailyMilli > 0 ? Math.max(0, stockMilli) / avgDailyMilli : null,
      suggestedMilli: suggested,
    })
  }
  // Most urgent first: least coverage, then the larger shortage.
  out.sort(
    (a, b) =>
      (a.coverageDays ?? 0) - (b.coverageDays ?? 0) ||
      b.suggestedMilli - a.suggestedMilli ||
      a.variantId.localeCompare(b.variantId),
  )
  return out
}
