import { type CardFeeRules, Prisma, prisma } from '@repo/database'
import { getSalesTotals, marginBps } from '@/modules/reports/service.js'
import { DomainError, notFound } from '@/utils/domain-error.js'
import { pageMeta } from '@/utils/pagination.js'
import {
  addDays,
  dateValue,
  localDate,
  localTimeSql,
  monthRange,
  startOfDaySql,
  storeTimezone,
} from '@/utils/store-time.js'
import { ensureDefaultCategories } from './categories.js'

export type Direction = 'PAYABLE' | 'RECEIVABLE'
export type EntryStatus = 'OPEN' | 'PAID' | 'CANCELLED'
export type CategoryKind = 'INCOME' | 'EXPENSE'
export type PaymentMethod = 'CASH' | 'PIX' | 'DEBIT_CARD' | 'CREDIT_CARD'

/** Longest settlement a card rule may declare; bounds the cash flow look-back. */
export const MAX_SETTLEMENT_DAYS = 365

const DAY_MS = 86_400_000

const entryInclude = {
  category: { select: { id: true, name: true, systemKey: true } },
  supplier: { select: { id: true, name: true } },
} satisfies Prisma.FinancialEntriesInclude

export type EntryRow = Prisma.FinancialEntriesGetPayload<{
  include: typeof entryInclude
}>

export type ListEntriesInput = {
  direction?: Direction
  status?: EntryStatus
  categoryId?: string
  supplierId?: string
  dueFrom?: string
  dueTo?: string
  overdue?: 'true' | 'false'
  page: number
  pageSize: number
}

export type EntryInput = {
  direction: Direction
  categoryId: string
  description: string
  amountCents: number
  dueDate: string
  supplierId?: string | null
  notes?: string | null
}

const kindFor = (direction: Direction): CategoryKind =>
  direction === 'PAYABLE' ? 'EXPENSE' : 'INCOME'

/** Days until a sale payment reaches the store (0 without a rule). */
const settlementDays = (
  rules: CardFeeRules[],
  payment: { method: PaymentMethod; installments: number },
) =>
  rules.find(
    r =>
      r.method === payment.method &&
      r.installmentsFrom <= payment.installments &&
      payment.installments <= r.installmentsTo,
  )?.settlementDays ?? 0

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === 'P2002'

/** Accounts, categories, card fees, cash flow and profit and loss of one store. */
export class FinanceService {
  // ── Categories ────────────────────────────────────────────────────────────

  async listCategories(
    organizationId: string,
    query: { kind?: CategoryKind; includeArchived?: 'true' | 'false' },
  ) {
    await ensureDefaultCategories(organizationId)
    return prisma.financialCategories.findMany({
      where: {
        organizationId,
        kind: query.kind,
        archivedAt: query.includeArchived === 'true' ? undefined : null,
      },
      orderBy: [{ kind: 'asc' }, { name: 'asc' }],
    })
  }

  async createCategory(
    organizationId: string,
    input: { name: string; kind: CategoryKind },
  ) {
    await ensureDefaultCategories(organizationId)
    try {
      return await prisma.financialCategories.create({
        data: { organizationId, ...input },
      })
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new DomainError(409, 'finance:categoryNameTaken')
      }
      throw error
    }
  }

  async updateCategory(
    organizationId: string,
    categoryId: string,
    input: { name?: string; archived?: boolean },
  ) {
    const category = await prisma.financialCategories.findFirst({
      where: { id: categoryId, organizationId },
    })
    if (!category) throw notFound('finance:categoryNotFound')
    if (input.archived && category.systemKey) {
      throw new DomainError(409, 'finance:systemCategory')
    }
    try {
      return await prisma.financialCategories.update({
        where: { id: categoryId },
        data: {
          name: input.name,
          archivedAt:
            input.archived === undefined
              ? undefined
              : input.archived
                ? (category.archivedAt ?? new Date())
                : null,
        },
      })
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new DomainError(409, 'finance:categoryNameTaken')
      }
      throw error
    }
  }

  // ── Entries ───────────────────────────────────────────────────────────────

  /** Today in the store's timezone: an open entry due before it is overdue. */
  async today(organizationId: string): Promise<string> {
    return localDate(new Date(), await storeTimezone(organizationId))
  }

  async listEntries(organizationId: string, query: ListEntriesInput) {
    const today = await this.today(organizationId)
    const and: Prisma.FinancialEntriesWhereInput[] = []
    const late: Prisma.FinancialEntriesWhereInput = {
      status: 'OPEN',
      dueDate: { lt: dateValue(today) },
    }
    if (query.overdue === 'true') and.push(late)
    if (query.overdue === 'false') and.push({ NOT: late })
    const where: Prisma.FinancialEntriesWhereInput = {
      organizationId,
      direction: query.direction,
      status: query.status,
      categoryId: query.categoryId,
      supplierId: query.supplierId,
      dueDate: {
        gte: query.dueFrom ? dateValue(query.dueFrom) : undefined,
        lte: query.dueTo ? dateValue(query.dueTo) : undefined,
      },
      AND: and,
    }
    const [items, total, sum] = await Promise.all([
      prisma.financialEntries.findMany({
        where,
        include: entryInclude,
        orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        ...pageMeta(query.page, query.pageSize),
      }),
      prisma.financialEntries.count({ where }),
      prisma.financialEntries.aggregate({ where, _sum: { amountCents: true } }),
    ])
    return { items, total, amountCents: sum._sum.amountCents ?? 0, today }
  }

  private async findEntry(organizationId: string, entryId: string) {
    const entry = await prisma.financialEntries.findFirst({
      where: { id: entryId, organizationId },
      include: entryInclude,
    })
    if (!entry) throw notFound('finance:entryNotFound')
    return entry
  }

  /** The category and supplier must belong to THIS store. */
  private async checkReferences(
    organizationId: string,
    direction: Direction,
    refs: { categoryId?: string; supplierId?: string | null },
  ) {
    if (refs.categoryId) {
      const category = await prisma.financialCategories.findFirst({
        where: { id: refs.categoryId, organizationId },
      })
      if (!category) throw notFound('finance:categoryNotFound')
      if (category.kind !== kindFor(direction)) {
        throw new DomainError(422, 'finance:categoryMismatch')
      }
      if (category.archivedAt) {
        throw new DomainError(422, 'finance:categoryArchived')
      }
    }
    if (refs.supplierId) {
      const supplier = await prisma.suppliers.findFirst({
        where: { id: refs.supplierId, organizationId },
        select: { id: true },
      })
      if (!supplier) throw notFound('finance:supplierNotFound')
    }
  }

  async createEntry(organizationId: string, userId: string, input: EntryInput) {
    await this.checkReferences(organizationId, input.direction, input)
    return prisma.financialEntries.create({
      data: {
        organizationId,
        direction: input.direction,
        categoryId: input.categoryId,
        description: input.description,
        amountCents: input.amountCents,
        dueDate: dateValue(input.dueDate),
        supplierId: input.supplierId ?? null,
        notes: input.notes ?? null,
        createdById: userId,
      },
      include: entryInclude,
    })
  }

  /** Only open entries change; a paid or cancelled one is history. */
  async updateEntry(
    organizationId: string,
    entryId: string,
    input: Partial<Omit<EntryInput, 'direction'>>,
  ) {
    const entry = await this.findEntry(organizationId, entryId)
    await this.checkReferences(organizationId, entry.direction, {
      // Keeping the current category is fine even if it was archived since.
      categoryId:
        input.categoryId === entry.categoryId ? undefined : input.categoryId,
      supplierId: input.supplierId,
    })
    const { count } = await prisma.financialEntries.updateMany({
      where: { id: entryId, organizationId, status: 'OPEN' },
      data: {
        categoryId: input.categoryId,
        description: input.description,
        amountCents: input.amountCents,
        dueDate: input.dueDate ? dateValue(input.dueDate) : undefined,
        supplierId: input.supplierId,
        notes: input.notes,
      },
    })
    if (count === 0) throw new DomainError(409, 'finance:entryNotOpen')
    return this.findEntry(organizationId, entryId)
  }

  /** OPEN to PAID, once: a concurrent second settle gets 409. */
  async settleEntry(
    organizationId: string,
    entryId: string,
    input: {
      paidAt?: string
      paidAmountCents?: number
      paymentMethod?: PaymentMethod
    },
  ) {
    const entry = await this.findEntry(organizationId, entryId)
    const paidAt = input.paidAt ? new Date(input.paidAt) : new Date()
    if (paidAt.getTime() > Date.now() + DAY_MS) {
      throw new DomainError(422, 'finance:futurePayment')
    }
    const { count } = await prisma.financialEntries.updateMany({
      where: { id: entryId, organizationId, status: 'OPEN' },
      data: {
        status: 'PAID',
        paidAt,
        paidAmountCents: input.paidAmountCents ?? entry.amountCents,
        paymentMethod: input.paymentMethod ?? null,
      },
    })
    if (count === 0) throw new DomainError(409, 'finance:entryNotOpen')
    return this.findEntry(organizationId, entryId)
  }

  /**
   * Never deletes. A paid entry can be cancelled too: it is the only way to
   * undo a wrong "mark as paid".
   */
  async cancelEntry(organizationId: string, entryId: string) {
    await this.findEntry(organizationId, entryId)
    const { count } = await prisma.financialEntries.updateMany({
      where: { id: entryId, organizationId, status: { not: 'CANCELLED' } },
      data: { status: 'CANCELLED', cancelledAt: new Date() },
    })
    if (count === 0) {
      throw new DomainError(409, 'finance:entryAlreadyCancelled')
    }
    return this.findEntry(organizationId, entryId)
  }

  // ── Card fees ─────────────────────────────────────────────────────────────

  listCardFeeRules(organizationId: string) {
    return prisma.cardFeeRules.findMany({
      where: { organizationId },
      orderBy: [{ method: 'asc' }, { installmentsFrom: 'asc' }],
    })
  }

  /**
   * Creates or replaces the rule that starts at `installmentsFrom`. Ranges of
   * one method never overlap, so a sale matches at most one rule. Past sales
   * keep the fee recorded on them.
   */
  async upsertCardFeeRule(
    organizationId: string,
    input: {
      method: Exclude<PaymentMethod, 'CASH'>
      installmentsFrom: number
      installmentsTo: number
      feeBasisPoints: number
      settlementDays: number
    },
  ) {
    const { method, installmentsFrom, installmentsTo } = input
    if (method !== 'CREDIT_CARD' && installmentsTo !== 1) {
      throw new DomainError(422, 'finance:installmentsOnlyCredit')
    }
    return prisma.$transaction(async tx => {
      // Serialises the overlap check of one store.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`card-fee:${organizationId}`}))`
      const overlap = await tx.cardFeeRules.findFirst({
        where: {
          organizationId,
          method,
          installmentsFrom: { not: installmentsFrom, lte: installmentsTo },
          installmentsTo: { gte: installmentsFrom },
        },
      })
      if (overlap) throw new DomainError(409, 'finance:feeRuleOverlap')
      return tx.cardFeeRules.upsert({
        where: {
          organizationId_method_installmentsFrom: {
            organizationId,
            method,
            installmentsFrom,
          },
        },
        create: { organizationId, ...input },
        update: {
          installmentsTo,
          feeBasisPoints: input.feeBasisPoints,
          settlementDays: input.settlementDays,
        },
      })
    })
  }

  /**
   * Money realized before `from`: paid entries by payment date plus sale money
   * settled before `from` (and not after today). There is no bank balance in
   * the system, so this is the running total of what was recorded.
   */
  private async realizedBefore(
    organizationId: string,
    from: string,
    today: string,
    timezone: string,
    rules: CardFeeRules[],
  ): Promise<number> {
    const local = localTimeSql(Prisma.sql`s."occurredAt"`, timezone)
    const recent = addDays(from, -MAX_SETTLEMENT_DAYS)
    const [entries, settled, pending, returned] = await Promise.all([
      prisma.$queryRaw<{ amount: bigint | null }[]>`
        SELECT SUM(CASE WHEN e."direction"::text = 'RECEIVABLE' THEN 1 ELSE -1 END
                   * COALESCE(e."paidAmountCents", e."amountCents")) AS "amount"
          FROM "financial_entries" e
         WHERE e."organizationId" = ${organizationId}::uuid
           AND e."status" = 'PAID'
           AND e."salePaymentId" IS NULL
           AND e."paidAt" < ${startOfDaySql(from, timezone)}`,
      // Older than the longest settlement time: settled whatever the rule.
      prisma.$queryRaw<{ amount: bigint | null }[]>`
        SELECT SUM(p."amountCents" - p."feeCents") AS "amount"
          FROM "sale_payments" p JOIN "sales" s ON s."id" = p."saleId"
         WHERE s."organizationId" = ${organizationId}::uuid
           AND s."status" = 'COMPLETED'
           AND s."occurredAt" < ${startOfDaySql(recent, timezone)}`,
      prisma.$queryRaw<
        {
          day: string
          method: PaymentMethod
          installments: number
          amount: bigint
        }[]
      >`SELECT to_char(${local}, 'YYYY-MM-DD') AS "day",
               p."method"::text AS "method", p."installments",
               SUM(p."amountCents" - p."feeCents") AS "amount"
          FROM "sale_payments" p JOIN "sales" s ON s."id" = p."saleId"
         WHERE s."organizationId" = ${organizationId}::uuid
           AND s."status" = 'COMPLETED'
           AND s."occurredAt" >= ${startOfDaySql(recent, timezone)}
           AND s."occurredAt" < ${startOfDaySql(from, timezone)}
         GROUP BY 1, 2, 3`,
      // Money given back to customers (cash, Pix or card) before the range.
      prisma.$queryRaw<{ amount: bigint | null }[]>`
        SELECT SUM(rt."totalCents") AS "amount" FROM "returns" rt
         WHERE rt."organizationId" = ${organizationId}::uuid
           AND rt."createdAt" < ${startOfDaySql(from, timezone)}`,
    ])
    let total =
      Number(entries[0]?.amount ?? 0) +
      Number(settled[0]?.amount ?? 0) -
      Number(returned[0]?.amount ?? 0)
    for (const row of pending) {
      const settles = addDays(row.day, settlementDays(rules, row))
      if (settles < from && settles <= today) total += Number(row.amount)
    }
    return total
  }

  async deleteCardFeeRule(organizationId: string, ruleId: string) {
    const { count } = await prisma.cardFeeRules.deleteMany({
      where: { id: ruleId, organizationId },
    })
    if (count === 0) throw notFound('finance:feeRuleNotFound')
  }

  // ── Cash flow ─────────────────────────────────────────────────────────────

  /**
   * Per day of the range:
   * - forecast: entries by due date, plus sale money by its settlement date.
   *   Each entry counts once with the opening balance: one paid before the
   *   range is left out, one paid in it but due outside goes on the paid day,
   *   and an open one overdue before the range goes on the first day. Paid
   *   entries count what was really paid;
   * - returns: money given back goes out on the day of the return, in both;
   * - realized: entries by payment date, plus sale money whose settlement date
   *   has already arrived.
   * Cash and Pix settle on the day of the sale; a card settles
   * `settlementDays` later, net of its fee (ADR 0012).
   */
  async cashFlow(organizationId: string, from: string, to: string) {
    const timezone = await storeTimezone(organizationId)
    const today = localDate(new Date(), timezone)
    const rules = await this.listCardFeeRules(organizationId)
    const local = localTimeSql(Prisma.sql`s."occurredAt"`, timezone)
    const [due, paid, sales, returned] = await Promise.all([
      // By due date. Not what was paid before the range (already in the
      // opening balance). An open entry overdue before the range lands on its
      // first day. A paid one counts what was really paid, like the balance.
      prisma.$queryRaw<
        { day: string; direction: Direction; amount: bigint }[]
      >`SELECT to_char(GREATEST(e."dueDate", ${from}::date), 'YYYY-MM-DD') AS "day",
               e."direction"::text AS "direction",
               SUM(COALESCE(e."paidAmountCents", e."amountCents")) AS "amount"
          FROM "financial_entries" e
         WHERE e."organizationId" = ${organizationId}::uuid
           AND e."salePaymentId" IS NULL
           AND e."dueDate" <= ${to}::date
           AND (e."status" = 'OPEN'
             OR (e."status" = 'PAID'
                 AND e."paidAt" >= ${startOfDaySql(from, timezone)}
                 AND (e."dueDate" >= ${from}::date
                   OR e."paidAt" >= ${startOfDaySql(addDays(to, 1), timezone)})))
         GROUP BY 1, 2`,
      prisma.$queryRaw<
        {
          day: string
          direction: Direction
          amount: bigint
          dueOutside: bigint | null
        }[]
      >`SELECT to_char(${localTimeSql(Prisma.sql`e."paidAt"`, timezone)}, 'YYYY-MM-DD') AS "day",
               e."direction"::text AS "direction",
               SUM(COALESCE(e."paidAmountCents", e."amountCents")) AS "amount",
               SUM(COALESCE(e."paidAmountCents", e."amountCents"))
                 FILTER (WHERE e."dueDate" NOT BETWEEN ${from}::date AND ${to}::date)
                 AS "dueOutside"
          FROM "financial_entries" e
         WHERE e."organizationId" = ${organizationId}::uuid
           AND e."status" = 'PAID'
           AND e."salePaymentId" IS NULL
           AND e."paidAt" >= ${startOfDaySql(from, timezone)}
           AND e."paidAt" < ${startOfDaySql(addDays(to, 1), timezone)}
         GROUP BY 1, 2`,
      prisma.$queryRaw<
        {
          day: string
          method: PaymentMethod
          installments: number
          amount: bigint
        }[]
      >`SELECT to_char(${local}, 'YYYY-MM-DD') AS "day",
               p."method"::text AS "method", p."installments",
               SUM(p."amountCents" - p."feeCents") AS "amount"
          FROM "sale_payments" p JOIN "sales" s ON s."id" = p."saleId"
         WHERE s."organizationId" = ${organizationId}::uuid
           AND s."status" = 'COMPLETED'
           AND s."occurredAt" >= ${startOfDaySql(addDays(from, -MAX_SETTLEMENT_DAYS), timezone)}
           AND s."occurredAt" < ${startOfDaySql(addDays(to, 1), timezone)}
         GROUP BY 1, 2, 3`,
      // Money given back on the day of the return, whatever the sale day.
      prisma.$queryRaw<{ day: string; amount: bigint }[]>`
        SELECT to_char(${localTimeSql(Prisma.sql`rt."createdAt"`, timezone)}, 'YYYY-MM-DD') AS "day",
               SUM(rt."totalCents") AS "amount"
          FROM "returns" rt
         WHERE rt."organizationId" = ${organizationId}::uuid
           AND rt."createdAt" >= ${startOfDaySql(from, timezone)}
           AND rt."createdAt" < ${startOfDaySql(addDays(to, 1), timezone)}
         GROUP BY 1`,
    ])

    const days = new Map<
      string,
      {
        date: string
        forecastInCents: number
        forecastOutCents: number
        realizedInCents: number
        realizedOutCents: number
      }
    >()
    for (let date = from; date <= to; date = addDays(date, 1)) {
      days.set(date, {
        date,
        forecastInCents: 0,
        forecastOutCents: 0,
        realizedInCents: 0,
        realizedOutCents: 0,
      })
    }
    for (const row of due) {
      const day = days.get(row.day)
      if (!day) continue
      if (row.direction === 'RECEIVABLE') {
        day.forecastInCents += Number(row.amount)
      } else day.forecastOutCents += Number(row.amount)
    }
    for (const row of paid) {
      const day = days.get(row.day)
      if (!day) continue
      // Paid in the range but due outside it: no due day here to forecast it
      // on, so it is forecast on the day it was paid.
      const dueOutside = Number(row.dueOutside ?? 0)
      if (row.direction === 'RECEIVABLE') {
        day.realizedInCents += Number(row.amount)
        day.forecastInCents += dueOutside
      } else {
        day.realizedOutCents += Number(row.amount)
        day.forecastOutCents += dueOutside
      }
    }
    for (const row of returned) {
      const day = days.get(row.day)
      if (!day) continue
      day.forecastOutCents += Number(row.amount)
      day.realizedOutCents += Number(row.amount)
    }
    for (const row of sales) {
      const settles = addDays(row.day, settlementDays(rules, row))
      const day = days.get(settles)
      if (!day) continue
      day.forecastInCents += Number(row.amount)
      if (settles <= today) day.realizedInCents += Number(row.amount)
    }

    const openingBalanceCents = await this.realizedBefore(
      organizationId,
      from,
      today,
      timezone,
      rules,
    )

    const list = [...days.values()]
    const total = (key: Exclude<keyof (typeof list)[number], 'date'>) =>
      list.reduce((sum, day) => sum + day[key], 0)
    return {
      from,
      to,
      openingBalanceCents,
      days: list,
      totals: {
        forecastInCents: total('forecastInCents'),
        forecastOutCents: total('forecastOutCents'),
        realizedInCents: total('realizedInCents'),
        realizedOutCents: total('realizedOutCents'),
      },
    }
  }

  // ── Profit and loss ───────────────────────────────────────────────────────

  /**
   * Month view by competence: sales by sale date, entries by due date (paid
   * amount once paid). Supplier payments are left out of expenses because the
   * goods already count as cost of goods sold (ADR 0012).
   */
  async profitAndLoss(organizationId: string, month: string) {
    const range = monthRange(month)
    const [sales, entries] = await Promise.all([
      getSalesTotals(organizationId, range),
      prisma.financialEntries.findMany({
        where: {
          organizationId,
          status: { not: 'CANCELLED' },
          salePaymentId: null,
          purchaseId: null,
          dueDate: { gte: dateValue(range.from), lte: dateValue(range.to) },
        },
        include: entryInclude,
      }),
    ])

    const byCategory = new Map<
      string,
      { categoryId: string; name: string; amountCents: number }
    >()
    let expensesCents = 0
    let otherIncomeCents = 0
    for (const entry of entries) {
      const key = entry.category.systemKey
      const amount = entry.paidAmountCents ?? entry.amountCents
      if (entry.direction === 'RECEIVABLE') {
        if (key !== 'sales') otherIncomeCents += amount
        continue
      }
      if (key === 'suppliers') continue
      expensesCents += amount
      const row = byCategory.get(entry.categoryId) ?? {
        categoryId: entry.categoryId,
        name: entry.category.name,
        amountCents: 0,
      }
      row.amountCents += amount
      byCategory.set(entry.categoryId, row)
    }

    const netRevenueCents = sales.revenueCents - sales.cardFeeCents
    const marginCents = netRevenueCents - sales.cogsCents
    return {
      month,
      revenueCents: sales.revenueCents,
      returnsCents: sales.returnsCents,
      cardFeeCents: sales.cardFeeCents,
      netRevenueCents,
      cogsCents: sales.cogsCents,
      marginCents,
      marginBps: marginBps(marginCents, netRevenueCents),
      otherIncomeCents,
      expensesCents,
      expensesByCategory: [...byCategory.values()].sort(
        (a, b) => b.amountCents - a.amountCents,
      ),
      resultCents: marginCents + otherIncomeCents - expensesCents,
    }
  }
}
