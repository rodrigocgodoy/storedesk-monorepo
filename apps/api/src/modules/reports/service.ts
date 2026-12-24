import { Prisma, prisma } from '@repo/database'
import { roundHalfUp } from '@repo/money/money'
import { imageUrl } from '@/modules/catalog/mappers.js'
import {
  addDays,
  daysBetween,
  localDate,
  localTimeSql,
  startOfDaySql,
  storeTimezone,
} from '@/utils/store-time.js'

/**
 * Read-only sales reports, shared by the HTTP routes and (later) the AI tools
 * (ADR 0007, ADR 0012). Every function takes the store id as its first argument
 * and only reads. Rules, everywhere:
 *
 * - only COMPLETED sales count;
 * - revenue is what the customer paid (after every discount);
 * - cost is the one recorded on the sale item when it was sold;
 * - gross profit is revenue − cost (card fees are a separate line).
 */

/** Calendar days of the store, both inclusive. */
export type DayRange = { from: string; to: string }

export type DashboardPeriod = 'today' | '7d' | 'month'

type PaymentMethod = 'CASH' | 'PIX' | 'DEBIT_CARD' | 'CREDIT_CARD'

const num = (value: bigint | number | null | undefined) => Number(value ?? 0)

/** Cost of one sale line in cents, half-up like every line amount (ADR 0003). */
export const LINE_COST = Prisma.sql`ROUND(i."unitCostCents"::numeric * i."quantityMilli" / 1000)`

/** `WHERE` of the completed sales of a store inside a range, on alias `s`. */
export function completedSales(
  organizationId: string,
  range: DayRange,
  timezone: string,
  /** Also stop at this instant, to compare against an unfinished day. */
  until?: Date,
): Prisma.Sql {
  const cut = until
    ? Prisma.sql`AND s."occurredAt" < (${until.toISOString()}::timestamptz AT TIME ZONE 'UTC')`
    : Prisma.empty
  return Prisma.sql`s."organizationId" = ${organizationId}::uuid
    AND s."status" = 'COMPLETED'
    AND s."occurredAt" >= ${startOfDaySql(range.from, timezone)}
    AND s."occurredAt" < ${startOfDaySql(addDays(range.to, 1), timezone)}
    ${cut}`
}

/**
 * `WHERE` of the returns of a store made inside a range, on alias `rt`: a
 * return counts on the day it was made, whatever the day of the sale.
 */
function madeReturns(
  organizationId: string,
  range: DayRange,
  timezone: string,
  until?: Date,
): Prisma.Sql {
  const cut = until
    ? Prisma.sql`AND rt."createdAt" < (${until.toISOString()}::timestamptz AT TIME ZONE 'UTC')`
    : Prisma.empty
  return Prisma.sql`rt."organizationId" = ${organizationId}::uuid
    AND rt."createdAt" >= ${startOfDaySql(range.from, timezone)}
    AND rt."createdAt" < ${startOfDaySql(addDays(range.to, 1), timezone)}
    ${cut}`
}

/** Cost of the goods of a return line that went back on the shelf (alias `ri`, `si`). */
const RETURNED_COST = Prisma.sql`CASE WHEN ri."restock"
  THEN ROUND(si."unitCostCents"::numeric * ri."quantityMilli" / 1000) ELSE 0 END`

export function marginBps(profitCents: number, revenueCents: number) {
  return revenueCents === 0
    ? null
    : roundHalfUp(profitCents * 10_000, revenueCents)
}

export type SalesTotals = {
  salesCount: number
  /** Net of returns: what was sold minus what was given back (ADR 0014). */
  revenueCents: number
  /** Money given back in the range, already taken out of `revenueCents`. */
  returnsCents: number
  discountCents: number
  cogsCents: number
  grossProfitCents: number
  cardFeeCents: number
  averageTicketCents: number
}

export async function getSalesTotals(
  organizationId: string,
  range: DayRange,
  timezone?: string,
  until?: Date,
): Promise<SalesTotals> {
  const tz = timezone ?? (await storeTimezone(organizationId))
  const where = completedSales(organizationId, range, tz, until)
  const [sales, costs, fees, returned, returnedCost] = await Promise.all([
    prisma.$queryRaw<
      { count: bigint; revenue: bigint | null; discount: bigint | null }[]
    >`SELECT count(*) AS "count", SUM(s."totalCents") AS "revenue",
             SUM(s."itemDiscountCents" + s."orderDiscountCents") AS "discount"
        FROM "sales" s WHERE ${where}`,
    prisma.$queryRaw<{ cost: bigint | null }[]>`
      SELECT SUM(${LINE_COST})::bigint AS "cost"
        FROM "sale_items" i JOIN "sales" s ON s."id" = i."saleId"
       WHERE ${where}`,
    prisma.$queryRaw<{ fee: bigint | null }[]>`
      SELECT SUM(p."feeCents") AS "fee"
        FROM "sale_payments" p JOIN "sales" s ON s."id" = p."saleId"
       WHERE ${where}`,
    prisma.$queryRaw<{ amount: bigint | null }[]>`
      SELECT SUM(rt."totalCents") AS "amount" FROM "returns" rt
       WHERE ${madeReturns(organizationId, range, tz, until)}`,
    prisma.$queryRaw<{ cost: bigint | null }[]>`
      SELECT SUM(${RETURNED_COST})::bigint AS "cost"
        FROM "return_items" ri
        JOIN "returns" rt ON rt."id" = ri."returnId"
        JOIN "sale_items" si ON si."id" = ri."saleItemId"
       WHERE ${madeReturns(organizationId, range, tz, until)}`,
  ])
  const salesCount = num(sales[0]?.count)
  const returnsCents = num(returned[0]?.amount)
  const revenueCents = num(sales[0]?.revenue) - returnsCents
  const cogsCents = num(costs[0]?.cost) - num(returnedCost[0]?.cost)
  return {
    salesCount,
    revenueCents,
    returnsCents,
    discountCents: num(sales[0]?.discount),
    cogsCents,
    grossProfitCents: revenueCents - cogsCents,
    cardFeeCents: num(fees[0]?.fee),
    averageTicketCents:
      salesCount === 0 ? 0 : roundHalfUp(revenueCents, salesCount),
  }
}

export async function getPaymentMethods(
  organizationId: string,
  range: DayRange,
  timezone?: string,
): Promise<{ method: PaymentMethod; amountCents: number; count: number }[]> {
  const tz = timezone ?? (await storeTimezone(organizationId))
  const rows = await prisma.$queryRaw<
    { method: PaymentMethod; amount: bigint; count: bigint }[]
  >`SELECT p."method"::text AS "method", SUM(p."amountCents") AS "amount",
           count(*) AS "count"
      FROM "sale_payments" p JOIN "sales" s ON s."id" = p."saleId"
     WHERE ${completedSales(organizationId, range, tz)}
     GROUP BY p."method" ORDER BY SUM(p."amountCents") DESC, p."method"`
  return rows.map(r => ({
    method: r.method,
    amountCents: num(r.amount),
    count: num(r.count),
  }))
}

/** All 24 hours of the store's day, summed over the range. */
export async function getSalesByHour(
  organizationId: string,
  range: DayRange,
  timezone?: string,
) {
  const tz = timezone ?? (await storeTimezone(organizationId))
  const hour = Prisma.sql`EXTRACT(HOUR FROM ${localTimeSql(Prisma.sql`s."occurredAt"`, tz)})::int`
  const rows = await prisma.$queryRaw<
    { hour: number; count: bigint; revenue: bigint }[]
  >`SELECT ${hour} AS "hour", count(*) AS "count", SUM(s."totalCents") AS "revenue"
      FROM "sales" s WHERE ${completedSales(organizationId, range, tz)}
     GROUP BY 1`
  const byHour = new Map(rows.map(r => [r.hour, r]))
  return Array.from({ length: 24 }, (_, h) => ({
    hour: h,
    salesCount: num(byHour.get(h)?.count),
    revenueCents: num(byHour.get(h)?.revenue),
  }))
}

/** One entry per day of the range, including days without sales. */
export async function getSalesByDay(
  organizationId: string,
  range: DayRange,
  timezone?: string,
) {
  const tz = timezone ?? (await storeTimezone(organizationId))
  const day = Prisma.sql`to_char(${localTimeSql(Prisma.sql`s."occurredAt"`, tz)}, 'YYYY-MM-DD')`
  const where = completedSales(organizationId, range, tz)
  const returnDay = Prisma.sql`to_char(${localTimeSql(Prisma.sql`rt."createdAt"`, tz)}, 'YYYY-MM-DD')`
  const [sales, costs, returned, returnedCost] = await Promise.all([
    prisma.$queryRaw<{ day: string; count: bigint; revenue: bigint }[]>`
      SELECT ${day} AS "day", count(*) AS "count", SUM(s."totalCents") AS "revenue"
        FROM "sales" s WHERE ${where} GROUP BY 1`,
    prisma.$queryRaw<{ day: string; cost: bigint }[]>`
      SELECT ${day} AS "day", SUM(${LINE_COST})::bigint AS "cost"
        FROM "sale_items" i JOIN "sales" s ON s."id" = i."saleId"
       WHERE ${where} GROUP BY 1`,
    prisma.$queryRaw<{ day: string; amount: bigint }[]>`
      SELECT ${returnDay} AS "day", SUM(rt."totalCents") AS "amount"
        FROM "returns" rt
       WHERE ${madeReturns(organizationId, range, tz)} GROUP BY 1`,
    prisma.$queryRaw<{ day: string; cost: bigint }[]>`
      SELECT ${returnDay} AS "day", SUM(${RETURNED_COST})::bigint AS "cost"
        FROM "return_items" ri
        JOIN "returns" rt ON rt."id" = ri."returnId"
        JOIN "sale_items" si ON si."id" = ri."saleItemId"
       WHERE ${madeReturns(organizationId, range, tz)} GROUP BY 1`,
  ])
  const salesOf = new Map(sales.map(r => [r.day, r]))
  const costOf = new Map(costs.map(r => [r.day, num(r.cost)]))
  const returnedOf = new Map(returned.map(r => [r.day, num(r.amount)]))
  const returnedCostOf = new Map(returnedCost.map(r => [r.day, num(r.cost)]))
  const days: {
    date: string
    salesCount: number
    revenueCents: number
    grossProfitCents: number
  }[] = []
  for (let date = range.from; date <= range.to; date = addDays(date, 1)) {
    const revenueCents =
      num(salesOf.get(date)?.revenue) - (returnedOf.get(date) ?? 0)
    const cost = (costOf.get(date) ?? 0) - (returnedCostOf.get(date) ?? 0)
    days.push({
      date,
      salesCount: num(salesOf.get(date)?.count),
      revenueCents,
      grossProfitCents: revenueCents - cost,
    })
  }
  return days
}

export type ProductSales = {
  productId: string
  productName: string
  unit: 'UNIT' | 'KG'
  quantityMilli: number
  revenueCents: number
  cogsCents: number
  grossProfitCents: number
  marginBps: number | null
  imageKey: string | null
  imageUrl: string | null
  /** Stock on hand now, summed over the active variants. */
  stockQuantityMilli: number
}

/**
 * Sales grouped by product (all its variants). `limit`/`offset` page the list;
 * `total` is the number of products sold in the range.
 */
export async function getProductSales(
  organizationId: string,
  range: DayRange,
  options: {
    sortBy?: 'revenue' | 'quantity' | 'profit'
    limit: number
    offset?: number
    timezone?: string
  },
): Promise<{ items: ProductSales[]; total: number }> {
  const tz = options.timezone ?? (await storeTimezone(organizationId))
  const order = {
    revenue: Prisma.sql`"revenue" DESC`,
    quantity: Prisma.sql`"quantity" DESC`,
    profit: Prisma.sql`SUM(l."revenue") - SUM(l."cost") DESC`,
  }[options.sortBy ?? 'revenue']
  // Sold lines plus the returns of the range as negative lines.
  const grouped = Prisma.sql`
    FROM (
      SELECT i."variantId" AS "variantId", i."quantityMilli" AS "quantity",
             i."totalCents" AS "revenue", ${LINE_COST} AS "cost"
        FROM "sale_items" i JOIN "sales" s ON s."id" = i."saleId"
       WHERE ${completedSales(organizationId, range, tz)}
      UNION ALL
      SELECT si."variantId", -ri."quantityMilli", -ri."amountCents",
             -(${RETURNED_COST})
        FROM "return_items" ri
        JOIN "returns" rt ON rt."id" = ri."returnId"
        JOIN "sale_items" si ON si."id" = ri."saleItemId"
       WHERE ${madeReturns(organizationId, range, tz)}
    ) l
    JOIN "product_variants" v ON v."id" = l."variantId"
    JOIN "products" pr ON pr."id" = v."productId"`
  const [rows, count] = await Promise.all([
    prisma.$queryRaw<
      {
        productId: string
        productName: string
        unit: 'UNIT' | 'KG'
        quantity: bigint
        revenue: bigint
        cost: bigint
      }[]
    >`SELECT pr."id" AS "productId", pr."name" AS "productName",
             pr."unit"::text AS "unit",
             SUM(l."quantity") AS "quantity",
             SUM(l."revenue") AS "revenue",
             SUM(l."cost")::bigint AS "cost"
        ${grouped}
       GROUP BY pr."id", pr."name", pr."unit"
       ORDER BY ${order}, pr."name", pr."id"
       LIMIT ${options.limit} OFFSET ${options.offset ?? 0}`,
    prisma.$queryRaw<{ count: bigint }[]>`
      SELECT count(DISTINCT pr."id") AS "count" ${grouped}`,
  ])
  const products = await prisma.products.findMany({
    where: { organizationId, id: { in: rows.map(r => r.productId) } },
    select: {
      id: true,
      imageKey: true,
      variants: {
        where: { isActive: true },
        orderBy: { sku: 'asc' },
        select: {
          imageKey: true,
          stockLevel: { select: { quantityMilli: true } },
        },
      },
    },
  })
  const current = new Map(
    products.map(p => [
      p.id,
      {
        // The product photo, else the first variant that has one.
        imageKey:
          p.imageKey ?? p.variants.find(v => v.imageKey)?.imageKey ?? null,
        stockQuantityMilli: p.variants.reduce(
          (sum, v) => sum + (v.stockLevel?.quantityMilli ?? 0),
          0,
        ),
      },
    ]),
  )
  return {
    total: num(count[0]?.count),
    items: rows.map(r => {
      const revenueCents = num(r.revenue)
      const cogsCents = num(r.cost)
      return {
        productId: r.productId,
        productName: r.productName,
        unit: r.unit,
        quantityMilli: num(r.quantity),
        revenueCents,
        cogsCents,
        grossProfitCents: revenueCents - cogsCents,
        marginBps: marginBps(revenueCents - cogsCents, revenueCents),
        imageKey: current.get(r.productId)?.imageKey ?? null,
        imageUrl: imageUrl(current.get(r.productId)?.imageKey ?? null),
        stockQuantityMilli: current.get(r.productId)?.stockQuantityMilli ?? 0,
      }
    }),
  }
}

/**
 * Active variants at or below their minimum, same rule as the stock screen:
 * the ones that ran out first, then the largest shortage.
 */
export async function getLowStock(organizationId: string, limit: number) {
  const from = Prisma.sql`
    FROM "product_variants" v
    JOIN "products" p ON p."id" = v."productId"
    LEFT JOIN "stock_levels" l ON l."variantId" = v."id"
   WHERE v."organizationId" = ${organizationId}::uuid
     AND v."isActive" = true
     AND COALESCE(l."quantityMilli", 0) <= v."minStockMilli"`
  const [items, count] = await Promise.all([
    prisma.$queryRaw<
      {
        variantId: string
        productId: string
        productName: string
        variantName: string
        sku: string
        unit: 'UNIT' | 'KG'
        quantityMilli: number
        minStockMilli: number
      }[]
    >`SELECT v."id" AS "variantId", p."id" AS "productId", p."name" AS "productName",
             v."name" AS "variantName", v."sku", p."unit"::text AS "unit",
             COALESCE(l."quantityMilli", 0) AS "quantityMilli", v."minStockMilli"
        ${from}
       ORDER BY (COALESCE(l."quantityMilli", 0) <= 0) DESC,
                (COALESCE(l."quantityMilli", 0) - v."minStockMilli"),
                p."name", v."sku", v."id"
       LIMIT ${limit}`,
    prisma.$queryRaw<{ count: bigint }[]>`SELECT count(*) AS "count" ${from}`,
  ])
  return { items, total: num(count[0]?.count) }
}

/**
 * What was given back for the sales of each session, and the cost of the goods
 * that went back on the shelf (ADR 0014). Sessions without returns are absent.
 */
async function returnsBySession(
  organizationId: string,
  sessionIds: string[],
): Promise<Map<string, { amount: number; cost: number }>> {
  if (sessionIds.length === 0) return new Map()
  const rows = await prisma.$queryRaw<
    { id: string; amount: bigint; cost: bigint }[]
  >`SELECT s."cashSessionId" AS "id", SUM(ri."amountCents") AS "amount",
           SUM(${RETURNED_COST})::bigint AS "cost"
      FROM "return_items" ri
      JOIN "returns" rt ON rt."id" = ri."returnId"
      JOIN "sale_items" si ON si."id" = ri."saleItemId"
      JOIN "sales" s ON s."id" = rt."saleId"
     WHERE rt."organizationId" = ${organizationId}::uuid
       AND s."cashSessionId" IN (${Prisma.join(sessionIds.map(id => Prisma.sql`${id}::uuid`))})
     GROUP BY s."cashSessionId"`
  return new Map(
    rows.map(r => [r.id, { amount: num(r.amount), cost: num(r.cost) }]),
  )
}

/** Open drawers with what each one sold so far (completed sales only). */
export async function getOpenCashSessions(organizationId: string) {
  const sessions = await prisma.cashSessions.findMany({
    where: { organizationId, status: 'OPEN' },
    include: { register: { select: { code: true, name: true } } },
    orderBy: { openedAt: 'asc' },
  })
  const [totals, users, returned] = await Promise.all([
    prisma.sales.groupBy({
      by: ['cashSessionId'],
      where: {
        organizationId,
        status: 'COMPLETED',
        cashSessionId: { in: sessions.map(s => s.id) },
      },
      _sum: { totalCents: true },
      _count: { _all: true },
    }),
    prisma.users.findMany({
      where: { id: { in: sessions.map(s => s.openedById) } },
      select: { id: true, name: true },
    }),
    returnsBySession(
      organizationId,
      sessions.map(s => s.id),
    ),
  ])
  const totalOf = new Map(totals.map(t => [t.cashSessionId, t]))
  const nameOf = new Map(users.map(u => [u.id, u.name]))
  return sessions.map(s => ({
    id: s.id,
    registerCode: s.register.code,
    registerName: s.register.name,
    openedByName: nameOf.get(s.openedById) ?? '',
    openedAt: s.openedAt.toISOString(),
    salesCount: totalOf.get(s.id)?._count._all ?? 0,
    revenueCents:
      (totalOf.get(s.id)?._sum.totalCents ?? 0) -
      (returned.get(s.id)?.amount ?? 0),
  }))
}

/** Gross profit of each cash session (completed sales only). */
export async function getSessionsGrossProfit(
  organizationId: string,
  sessionIds: string[],
): Promise<Map<string, number>> {
  if (sessionIds.length === 0) return new Map()
  const returned = await returnsBySession(organizationId, sessionIds)
  const rows = await prisma.$queryRaw<{ id: string; profit: bigint }[]>`
    SELECT s."cashSessionId" AS "id",
           SUM(i."totalCents" - ${LINE_COST})::bigint AS "profit"
      FROM "sale_items" i JOIN "sales" s ON s."id" = i."saleId"
     WHERE s."organizationId" = ${organizationId}::uuid
       AND s."status" = 'COMPLETED'
       AND s."cashSessionId" IN (${Prisma.join(sessionIds.map(id => Prisma.sql`${id}::uuid`))})
     GROUP BY s."cashSessionId"`
  return new Map(
    rows.map(r => {
      const back = returned.get(r.id)
      return [r.id, num(r.profit) - ((back?.amount ?? 0) - (back?.cost ?? 0))]
    }),
  )
}

export function periodRange(period: DashboardPeriod, today: string): DayRange {
  if (period === 'today') return { from: today, to: today }
  if (period === '7d') return { from: addDays(today, -6), to: today }
  return { from: `${today.slice(0, 7)}-01`, to: today }
}

/**
 * The same number of days right before the period, cut at the same time of day:
 * a morning is compared with a morning, not with a whole day.
 */
async function getPreviousTotals(
  organizationId: string,
  range: DayRange,
  timezone: string,
  now: Date,
) {
  const days = daysBetween(range.from, range.to) + 1
  const previous = {
    from: addDays(range.from, -days),
    to: addDays(range.to, -days),
  }
  const until = new Date(now.getTime() - days * 86_400_000)
  const totals = await getSalesTotals(organizationId, previous, timezone, until)
  return {
    ...previous,
    until: until.toISOString(),
    revenueCents: totals.revenueCents,
    grossProfitCents: totals.grossProfitCents,
    salesCount: totals.salesCount,
    averageTicketCents: totals.averageTicketCents,
  }
}

/** Everything the home screen shows, in one call. `now` is injectable for tests. */
export async function getDashboard(
  organizationId: string,
  period: DashboardPeriod,
  now: Date = new Date(),
) {
  const timezone = await storeTimezone(organizationId)
  const range = periodRange(period, localDate(now, timezone))
  const [
    totals,
    previous,
    salesByHour,
    paymentMethods,
    top,
    lowStock,
    openSessions,
  ] = await Promise.all([
    getSalesTotals(organizationId, range, timezone),
    getPreviousTotals(organizationId, range, timezone, now),
    getSalesByHour(organizationId, range, timezone),
    getPaymentMethods(organizationId, range, timezone),
    getProductSales(organizationId, range, { limit: 5, timezone }),
    getLowStock(organizationId, 5),
    getOpenCashSessions(organizationId),
  ])
  return {
    period,
    ...range,
    revenueCents: totals.revenueCents,
    returnsCents: totals.returnsCents,
    grossProfitCents: totals.grossProfitCents,
    salesCount: totals.salesCount,
    averageTicketCents: totals.averageTicketCents,
    previous,
    salesByHour,
    paymentMethods,
    topProducts: top.items,
    lowStock,
    openCashSessions: openSessions,
  }
}

export async function getSalesSummary(organizationId: string, range: DayRange) {
  const timezone = await storeTimezone(organizationId)
  const [totals, byDay, paymentMethods] = await Promise.all([
    getSalesTotals(organizationId, range, timezone),
    getSalesByDay(organizationId, range, timezone),
    getPaymentMethods(organizationId, range, timezone),
  ])
  return { ...range, ...totals, byDay, paymentMethods }
}
