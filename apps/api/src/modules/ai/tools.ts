import { TOOL_INPUTS, type ToolName } from '@repo/ai'
import { Prisma, prisma } from '@repo/database'
import type { z } from 'zod'
import {
  completedSales,
  getPaymentMethods,
  getSalesByDay,
  getSalesByHour,
  getSalesTotals,
  LINE_COST,
} from '@/modules/reports/service.js'
import {
  addDays,
  daysBetween,
  localDate,
  storeTimezone,
} from '@/utils/store-time.js'
import { computeRestock } from './restock.js'

/**
 * Read-only tools of "Ask your store". The scope is the session's store: the
 * model never sends (and the schemas never accept) an organization or user id.
 * Ids that come from the model are always filtered together with the store.
 * Numbers come from the same report functions as the dashboard.
 */

const MAX_ROWS = 20
const MAX_SERIES = 62
const MAX_DAYS = 366

const brl = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
})
const money = (cents: number) => ({
  cents,
  formatted: brl.format(cents / 100).replace(/\u00a0/g, ' '),
})
const num = (v: bigint | number | null | undefined) => Number(v ?? 0)

export class ToolInputError extends Error {}

const checkRange = (from: string, to: string) => {
  if (from > to) throw new ToolInputError('"from" must not be after "to"')
  if (daysBetween(from, to) + 1 > MAX_DAYS)
    throw new ToolInputError(`the period can have at most ${MAX_DAYS} days`)
}

const mondayOf = (date: string): string => {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay() // 0 = Sunday
  return addDays(date, -((dow + 6) % 7))
}

type Inputs = { [K in ToolName]: z.infer<(typeof TOOL_INPUTS)[K]> }

const salesSummary = async (
  org: string,
  input: Inputs['get_sales_summary'],
) => {
  checkRange(input.from, input.to)
  const range = { from: input.from, to: input.to }
  const tz = await storeTimezone(org)
  const totals = await getSalesTotals(org, range, tz)
  const base = {
    period: range,
    totals: {
      revenue: money(totals.revenueCents),
      salesCount: totals.salesCount,
      averageTicket: money(totals.averageTicketCents),
      discount: money(totals.discountCents),
      profit: money(totals.grossProfitCents),
    },
  }
  type Row = { key: string; revenue: number; salesCount: number }
  let rows: Row[] = []
  if (input.groupBy === 'payment_method') {
    const methods = await getPaymentMethods(org, range, tz)
    rows = methods.map(m => ({
      key: m.method,
      revenue: m.amountCents,
      salesCount: m.count,
    }))
  } else if (input.groupBy === 'hour') {
    rows = (await getSalesByHour(org, range, tz))
      .filter(h => h.salesCount > 0)
      .map(h => ({
        key: String(h.hour),
        revenue: h.revenueCents,
        salesCount: h.salesCount,
      }))
  } else if (input.groupBy !== 'none') {
    const days = await getSalesByDay(org, range, tz)
    const bucket = (date: string) =>
      input.groupBy === 'day'
        ? date
        : input.groupBy === 'week'
          ? mondayOf(date)
          : input.groupBy === 'month'
            ? date.slice(0, 7)
            : ([
                'sunday',
                'monday',
                'tuesday',
                'wednesday',
                'thursday',
                'friday',
                'saturday',
              ][new Date(`${date}T00:00:00Z`).getUTCDay()] ?? '')
    const map = new Map<string, Row>()
    for (const d of days) {
      const key = bucket(d.date)
      const row = map.get(key) ?? { key, revenue: 0, salesCount: 0 }
      row.revenue += d.revenueCents
      row.salesCount += d.salesCount
      map.set(key, row)
    }
    rows = [...map.values()]
  }
  return {
    ...base,
    series: rows.slice(0, MAX_SERIES).map(r => ({
      key: r.key,
      revenue: money(r.revenue),
      salesCount: r.salesCount,
    })),
    truncated: rows.length > MAX_SERIES,
  }
}

const rankProducts = async (org: string, input: Inputs['rank_products']) => {
  checkRange(input.from, input.to)
  const range = { from: input.from, to: input.to }
  const tz = await storeTimezone(org)
  const group =
    input.level === 'category'
      ? Prisma.sql`COALESCE(c."name", '-')`
      : input.level === 'variant'
        ? Prisma.sql`pr."name" || CASE WHEN v."name" = '' THEN '' ELSE ' ' || v."name" END`
        : Prisma.sql`pr."name"`
  const category = input.categoryName
    ? Prisma.sql`AND c."name" ILIKE ${input.categoryName}`
    : Prisma.empty
  const rows = await prisma.$queryRaw<
    { name: string; quantity: bigint; revenue: bigint; cost: bigint }[]
  >`SELECT ${group} AS "name",
           SUM(i."quantityMilli") AS "quantity",
           SUM(i."totalCents") AS "revenue",
           SUM(${LINE_COST})::bigint AS "cost"
      FROM "sale_items" i
      JOIN "sales" s ON s."id" = i."saleId"
      JOIN "product_variants" v ON v."id" = i."variantId"
      JOIN "products" pr ON pr."id" = v."productId"
      LEFT JOIN "categories" c ON c."id" = pr."categoryId"
     WHERE ${completedSales(org, range, tz)} ${category}
     GROUP BY 1`
  const list = rows.map(r => {
    const revenue = num(r.revenue)
    return {
      name: r.name,
      quantity: num(r.quantity) / 1000,
      revenueCents: revenue,
      profitCents: revenue - num(r.cost),
    }
  })
  const keys = {
    quantity: 'quantity',
    revenue: 'revenueCents',
    profit: 'profitCents',
  } as const
  const key = keys[input.by as keyof typeof keys]
  list.sort(
    (a, b) =>
      (input.order === 'desc' ? b[key] - a[key] : a[key] - b[key]) ||
      a.name.localeCompare(b.name),
  )
  return {
    period: range,
    rows: list.slice(0, input.limit).map(r => ({
      name: r.name,
      quantity: r.quantity,
      revenue: money(r.revenueCents),
      profit: money(r.profitCents),
    })),
    truncated: list.length > input.limit,
  }
}

const findProducts = async (org: string, input: Inputs['find_products']) => {
  const like = `%${input.query.replace(/[\\%_]/g, '\\$&')}%`
  const rows = await prisma.$queryRaw<
    {
      id: string
      productName: string
      variantName: string
      sku: string
      price: number
      cost: number
      stock: number
    }[]
  >`SELECT v."id", p."name" AS "productName", v."name" AS "variantName", v."sku",
           v."priceCents" AS "price", v."costCents" AS "cost",
           COALESCE(l."quantityMilli", 0) AS "stock"
      FROM "product_variants" v
      JOIN "products" p ON p."id" = v."productId"
      LEFT JOIN "stock_levels" l ON l."variantId" = v."id"
     WHERE v."organizationId" = ${org}::uuid AND v."isActive" = true
       AND (p."name" ILIKE ${like} OR v."name" ILIKE ${like} OR v."sku" ILIKE ${like}
            OR EXISTS (SELECT 1 FROM "barcodes" b WHERE b."variantId" = v."id" AND b."code" = ${input.query}))
     ORDER BY p."name", v."sku"
     LIMIT ${input.limit + 1}`
  return {
    rows: rows.slice(0, input.limit).map(r => ({
      id: r.id,
      name: r.productName,
      variant: r.variantName,
      sku: r.sku,
      price: money(num(r.price)),
      cost: money(num(r.cost)),
      stock: num(r.stock) / 1000,
    })),
    truncated: rows.length > input.limit,
  }
}

const stockStatus = async (org: string, input: Inputs['get_stock_status']) => {
  const tz = await storeTimezone(org)
  const today = localDate(new Date(), tz)
  const noSalesDays = input.noSalesDays ?? 30
  const filter =
    input.filter === 'below_minimum'
      ? Prisma.sql`AND COALESCE(l."quantityMilli", 0) <= v."minStockMilli"`
      : input.filter === 'out_of_stock'
        ? Prisma.sql`AND COALESCE(l."quantityMilli", 0) <= 0`
        : Prisma.empty
  const product = input.productId
    ? Prisma.sql`AND p."id" = ${input.productId}::uuid`
    : Prisma.empty
  const rows = await prisma.$queryRaw<
    {
      id: string
      productName: string
      variantName: string
      stock: number
      minimum: number
      lastSaleAt: Date | null
    }[]
  >`SELECT v."id", p."name" AS "productName", v."name" AS "variantName",
           COALESCE(l."quantityMilli", 0) AS "stock", v."minStockMilli" AS "minimum",
           (SELECT max(s."occurredAt") FROM "sale_items" i
              JOIN "sales" s ON s."id" = i."saleId"
             WHERE i."variantId" = v."id" AND s."status" = 'COMPLETED') AS "lastSaleAt"
      FROM "product_variants" v
      JOIN "products" p ON p."id" = v."productId"
      LEFT JOIN "stock_levels" l ON l."variantId" = v."id"
     WHERE v."organizationId" = ${org}::uuid AND v."isActive" = true
       ${filter} ${product}
     ORDER BY p."name", v."sku"
     LIMIT 500`
  let list = rows.map(r => ({
    id: r.id,
    name: r.productName,
    variant: r.variantName,
    stock: num(r.stock) / 1000,
    minimum: num(r.minimum) / 1000,
    lastSaleAt: r.lastSaleAt ? localDate(r.lastSaleAt, tz) : null,
  }))
  if (input.filter === 'no_sales') {
    const cutoff = addDays(today, -noSalesDays)
    list = list.filter(r => !r.lastSaleAt || r.lastSaleAt < cutoff)
  }
  return {
    asOf: today,
    rows: list.slice(0, input.limit),
    truncated: list.length > input.limit,
  }
}

const restockSuggestions = async (
  org: string,
  input: Inputs['get_restock_suggestions'],
) => {
  const rows = await computeRestock(org, input.targetDays)
  return {
    targetDays: input.targetDays,
    rows: rows.slice(0, input.limit).map(r => ({
      id: r.variantId,
      name: r.productName,
      variant: r.variantName,
      stock: r.stockMilli / 1000,
      avgDaily: Math.round(r.avgDailyMilli) / 1000,
      coverageDays:
        r.coverageDays === null ? null : Math.round(r.coverageDays * 10) / 10,
      suggested: r.suggestedMilli / 1000,
    })),
    truncated: rows.length > input.limit,
  }
}

const cashSessions = async (
  org: string,
  input: Inputs['get_cash_sessions'],
) => {
  checkRange(input.from, input.to)
  const tz = await storeTimezone(org)
  const rows = await prisma.cashSessions.findMany({
    where: {
      organizationId: org,
      status: 'CLOSED',
      openedAt: {
        gte: new Date(`${input.from}T00:00:00Z`),
        lt: new Date(`${addDays(input.to, 1)}T00:00:00Z`),
      },
      ...(input.onlyWithDifference
        ? {
            AND: [
              { differenceCents: { not: null } },
              { NOT: { differenceCents: 0 } },
            ],
          }
        : {}),
    },
    orderBy: { openedAt: 'desc' },
    take: MAX_ROWS + 1,
    select: {
      id: true,
      openedAt: true,
      closedAt: true,
      expectedCents: true,
      countedCents: true,
      differenceCents: true,
    },
  })
  return {
    period: { from: input.from, to: input.to },
    // Operator names are never returned.
    rows: rows.slice(0, MAX_ROWS).map(r => ({
      id: r.id,
      openedAt: localDate(r.openedAt, tz),
      closedAt: r.closedAt ? localDate(r.closedAt, tz) : null,
      expected: money(r.expectedCents ?? 0),
      counted: money(r.countedCents ?? 0),
      difference: money(r.differenceCents ?? 0),
    })),
    truncated: rows.length > MAX_ROWS,
  }
}

const financials = async (
  org: string,
  input: Inputs['get_financials'],
  finance: FinanceReader,
) => {
  checkRange(input.from, input.to)
  const period = { from: input.from, to: input.to }
  if (input.view === 'payables' || input.view === 'receivables') {
    const direction = input.view === 'payables' ? 'PAYABLE' : 'RECEIVABLE'
    const res = await prisma.financialEntries.findMany({
      where: {
        organizationId: org,
        direction: direction as never,
        status: 'OPEN',
        dueDate: {
          gte: new Date(`${input.from}T00:00:00Z`),
          lte: new Date(`${input.to}T00:00:00Z`),
        },
      },
      orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
      select: { description: true, dueDate: true, amountCents: true },
      take: 500,
    })
    const total = res.reduce((t, e) => t + e.amountCents, 0)
    return {
      period,
      total: money(total),
      count: res.length,
      rows: res.slice(0, MAX_ROWS).map(e => ({
        description: e.description,
        dueOn: e.dueDate.toISOString().slice(0, 10),
        amount: money(e.amountCents),
      })),
      truncated: res.length > MAX_ROWS,
    }
  }
  if (input.view === 'cash_flow') {
    const flow = await finance.cashFlow(org, input.from, input.to)
    return { period, cashFlow: JSON.parse(JSON.stringify(flow)) as unknown }
  }
  const month = input.from.slice(0, 7)
  const result = await finance.profitAndLoss(org, month)
  return { month, result: JSON.parse(JSON.stringify(result)) as unknown }
}

/** The two finance functions the tools use (kept narrow for tests). */
export type FinanceReader = {
  cashFlow(org: string, from: string, to: string): Promise<unknown>
  profitAndLoss(org: string, month: string): Promise<unknown>
}

export type ToolOutcome = { content: string; isError: boolean }

const MAX_RESULT_CHARS = 20_000

/**
 * Runs one tool call from the model. Unknown tool, bad input or a failing
 * query come back as an error result (the model may correct itself); nothing
 * from the exception leaks to the model except a short, safe message.
 */
export const runStoreTool = async (
  organizationId: string,
  name: string,
  rawInput: unknown,
  finance: FinanceReader,
): Promise<ToolOutcome> => {
  const schema = TOOL_INPUTS[name as ToolName]
  if (!schema) return { content: 'unknown tool', isError: true }
  const parsed = schema.safeParse(rawInput)
  if (!parsed.success)
    return {
      content: `invalid input: ${parsed.error.issues.map(i => `${i.path.join('.')} ${i.message}`).join('; ')}`,
      isError: true,
    }
  try {
    const input = parsed.data as never
    const result = await {
      get_sales_summary: () => salesSummary(organizationId, input),
      rank_products: () => rankProducts(organizationId, input),
      find_products: () => findProducts(organizationId, input),
      get_stock_status: () => stockStatus(organizationId, input),
      get_restock_suggestions: () => restockSuggestions(organizationId, input),
      get_cash_sessions: () => cashSessions(organizationId, input),
      get_financials: () => financials(organizationId, input, finance),
    }[name as ToolName]()
    const content = JSON.stringify(result)
    if (content.length > MAX_RESULT_CHARS)
      return {
        content: 'result too large: narrow the period or the filters',
        isError: true,
      }
    return { content, isError: false }
  } catch (error) {
    if (error instanceof ToolInputError)
      return { content: error.message, isError: true }
    return { content: 'the query failed', isError: true }
  }
}
