import { randomBytes } from 'node:crypto'
import {
  Prisma,
  prisma,
  type RefundMethod,
  type SaleReviewReason,
} from '@repo/database'
import { roundHalfUp } from '@repo/money/money'
import type { ApprovalService } from '@/modules/approvals/service.js'
import { lockSession } from '@/modules/cash-sessions/service.js'
import { assertDemoQuota } from '@/modules/demo/quota.js'
import { applyMovement, decrementStock } from '@/modules/stock/ledger.js'
import {
  assertQuantityFitsUnit,
  type StockService,
} from '@/modules/stock/service.js'
import { DomainError, notFound } from '@/utils/domain-error.js'
import { pageMeta } from '@/utils/pagination.js'
import type { StoreContext } from '@/utils/store.js'
import { calculateSale, cardFeeCents } from './calc.js'

const DAY_MS = 86_400_000
/** Device clocks drift; a few minutes are not worth a manager's time. */
const CLOCK_SKEW_MS = 5 * 60_000

const detailInclude = {
  items: { orderBy: [{ position: 'asc' }, { id: 'asc' }] },
  payments: { orderBy: { createdAt: 'asc' } },
  cashSession: {
    select: { openedById: true, register: { select: { code: true } } },
  },
  returns: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include: { items: { orderBy: { id: 'asc' } } },
  },
} satisfies Prisma.SalesInclude

export type SaleDetail = Prisma.SalesGetPayload<{
  include: typeof detailInclude
}>

export type CreateSaleInput = {
  clientRequestId: string
  code: string
  origin: 'ONLINE' | 'OFFLINE_SYNC'
  cashSessionId?: string
  occurredAt?: string
  items: {
    variantId: string
    quantityMilli: number
    unitPriceCents: number
    discountCents: number
  }[]
  orderDiscountCents: number
  payments: {
    method: 'CASH' | 'PIX' | 'DEBIT_CARD' | 'CREDIT_CARD'
    amountCents: number
    tenderedCents?: number
    installments: number
    authorizationCode?: string
  }[]
  stockOverride: boolean
  approval?: { pin: string }
}

export type PriceWarning = {
  variantId: string
  chargedCents: number
  catalogCents: number
}

export type ListSalesInput = {
  from?: string
  to?: string
  cashSessionId?: string
  operatorId?: string
  status?: 'COMPLETED' | 'CANCELLED'
  hasStockConflict?: 'true' | 'false'
  needsReview?: 'true' | 'false'
  registerId?: string
  paymentMethod?: 'CASH' | 'PIX' | 'DEBIT_CARD' | 'CREDIT_CARD'
  q?: string
  page: number
  pageSize: number
}

function isUniqueViolation(
  error: unknown,
): error is Prisma.PrismaClientKnownRequestError {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  )
}

/** Sales of one store (ADR 0002, 0003, 0004, 0010). */
export type ReturnInput = {
  clientRequestId: string
  items: { saleItemId: string; quantityMilli: number; restock: boolean }[]
  refundMethod: 'CASH' | 'PIX' | 'CARD_REVERSAL'
  reason: string
  approval?: { pin: string }
}

const returnNotCompleted = () =>
  new DomainError(409, 'sale:returnNotCompleted', {
    code: 'return_sale_not_completed',
  })

export class SaleService {
  constructor(
    private readonly approvals: ApprovalService,
    private readonly stock: StockService,
  ) {}

  private findByRequest(organizationId: string, clientRequestId: string) {
    return prisma.sales.findUnique({
      where: {
        organizationId_clientRequestId: { organizationId, clientRequestId },
      },
      include: detailInclude,
    })
  }

  /** A replayed id answers with the sale only to who made it, or to a manager. */
  private assertMayReplay(ctx: StoreContext, sale: { cashierId: string }) {
    if (ctx.role === 'cashier' && sale.cashierId !== ctx.userId) {
      throw new DomainError(409, 'sale:requestIdReused', {
        code: 'sale_request_id_reused',
      })
    }
  }

  /** A cashier sees only sales of sessions they opened; a missing one is a 404. */
  private scopeFor(ctx: StoreContext): Prisma.SalesWhereInput {
    return ctx.role === 'cashier'
      ? { cashSession: { openedById: ctx.userId } }
      : {}
  }

  /**
   * Creates the sale (see `createOnce`). A sale replayed from the offline queue
   * (`OFFLINE_SYNC`) whose provisional number is already taken, by a sale of
   * another device, gets the next free number of the same register instead of
   * a refusal: the server owns the final number, and the device reads it from
   * the response. An online sale keeps the 409.
   */
  async create(ctx: StoreContext, input: CreateSaleInput) {
    let attempt = input
    for (let tries = 0; ; tries++) {
      try {
        return await this.createOnce(ctx, attempt)
      } catch (error) {
        const taken =
          error instanceof DomainError && error.key === 'sale:codeTaken'
        if (!taken || input.origin !== 'OFFLINE_SYNC' || tries >= 5) throw error
        attempt = {
          ...attempt,
          code: await this.nextFreeCode(ctx.organizationId, attempt.code),
        }
      }
    }
  }

  /**
   * `<register>-<next number>` after the highest number of that register in
   * the store, zero-padded to six digits like the device does.
   */
  private async nextFreeCode(
    organizationId: string,
    code: string,
  ): Promise<string> {
    const match = /^(.*)-(\d+)$/.exec(code)
    const prefix = match?.[1] ?? code
    const rows = await prisma.sales.findMany({
      where: { organizationId, code: { startsWith: `${prefix}-` } },
      select: { code: true },
    })
    let highest = Number(match?.[2] ?? 0)
    for (const row of rows) {
      const tail = /-(\d+)$/.exec(row.code)
      if (tail) highest = Math.max(highest, Number(tail[1]))
    }
    return `${prefix}-${String(highest + 1).padStart(6, '0')}`
  }

  /**
   * Creates the sale in ONE transaction: sale, items, payments, the cash
   * movement and the stock movements. Retrying with the same `clientRequestId`
   * returns the stored sale and writes nothing (ADR 0004).
   */
  private async createOnce(ctx: StoreContext, input: CreateSaleInput) {
    const { organizationId } = ctx
    const existing = await this.findByRequest(
      organizationId,
      input.clientRequestId,
    )
    if (existing) {
      this.assertMayReplay(ctx, existing)
      return { sale: existing, replayed: true, priceWarnings: [] }
    }

    await assertDemoQuota('sales', organizationId)

    const online = input.origin === 'ONLINE'
    const occurredAt = input.occurredAt
      ? new Date(input.occurredAt)
      : new Date()
    if (occurredAt.getTime() > Date.now() + DAY_MS) {
      throw new DomainError(422, 'sale:futureDate', {
        code: 'sale_future_date',
      })
    }
    const calc = calculateSale(
      input.items,
      input.orderDiscountCents,
      input.payments,
    )

    // Variants of THIS store only.
    const variantIds = [...new Set(input.items.map(i => i.variantId))]
    const variants = await prisma.productVariants.findMany({
      where: { id: { in: variantIds }, organizationId },
      include: { product: { select: { name: true, unit: true } } },
    })
    const byId = new Map(variants.map(v => [v.id, v]))
    const missing = variantIds.filter(id => !byId.has(id))
    if (missing.length > 0) {
      throw new DomainError(422, 'sale:variantNotFound', {
        code: 'sale_variant_not_found',
        variants: missing.map(variantId => ({ variantId })),
      })
    }
    const priceWarnings: PriceWarning[] = []
    const stale: { variantId: string; currentPriceCents: number }[] = []
    let unavailable = false
    for (const item of input.items) {
      const variant = byId.get(item.variantId)
      if (!variant) continue
      assertQuantityFitsUnit(variant.product.unit, item.quantityMilli)
      if (variant.archivedAt || !variant.isActive) {
        if (online) {
          throw new DomainError(409, 'sale:variantUnavailable', {
            code: 'sale_variant_unavailable',
            variants: [{ variantId: variant.id }],
          })
        }
        unavailable = true
      }
      if (item.unitPriceCents !== variant.priceCents) {
        if (online) {
          stale.push({
            variantId: variant.id,
            currentPriceCents: variant.priceCents,
          })
        } else {
          // The customer already paid this price (ADR 0004): keep it, tell the log.
          priceWarnings.push({
            variantId: variant.id,
            chargedCents: item.unitPriceCents,
            catalogCents: variant.priceCents,
          })
        }
      }
    }
    if (stale.length > 0) {
      throw new DomainError(409, 'sale:priceChanged', {
        code: 'sale_price_changed',
        variants: stale,
      })
    }

    // Manager approval (before the transaction: scrypt is CPU work).
    const needsDiscountApproval = online && calc.discountAboveLimit
    const needsStockApproval = online && input.stockOverride
    let discountApprovedById: string | null = null
    let overrideApproverId: string | null = null
    if (needsDiscountApproval || needsStockApproval) {
      const { approverId } = await this.approvals.resolve(
        ctx,
        input.approval?.pin,
        needsDiscountApproval ? 'discount' : 'stock',
      )
      if (needsDiscountApproval) discountApprovedById = approverId
      if (needsStockApproval) overrideApproverId = approverId
    } else if (
      calc.discountAboveLimit &&
      input.approval &&
      ctx.role === 'cashier'
    ) {
      // Offline: a right PIN counts; a wrong one never refuses the sale.
      try {
        discountApprovedById = (
          await this.approvals.resolve(ctx, input.approval.pin, 'discount')
        ).approverId
      } catch (error) {
        if (!(error instanceof DomainError)) throw error
      }
    }

    const settingAllows = await this.stock.allowsNegativeStock(organizationId)
    const allowNegative =
      !online || settingAllows || overrideApproverId !== null

    // Session: the one given, or the caller's open one.
    let sessionId = input.cashSessionId
    if (!sessionId) {
      const mine = await prisma.cashSessions.findFirst({
        where: { organizationId, openedById: ctx.userId, status: 'OPEN' },
        select: { id: true },
      })
      if (!mine) {
        throw new DomainError(404, 'cashSession:noneOpen', {
          code: 'cash_session_none_open',
        })
      }
      sessionId = mine.id
    }
    const cashSessionId = sessionId

    try {
      const saleId = await prisma.$transaction(
        async tx => {
          const session = await lockSession(
            tx,
            organizationId,
            cashSessionId,
            'share',
          )
          if (ctx.role === 'cashier' && session.openedById !== ctx.userId) {
            throw notFound('cashSession:notFound')
          }
          if (session.status !== 'OPEN') {
            throw new DomainError(422, 'cashSession:closed', {
              code: 'cash_session_closed',
            })
          }

          // An owner or manager selling offline on their own shift approves
          // their own discount. Sending somebody else's queue approves nothing.
          let discountApproval = discountApprovedById
          if (
            !online &&
            calc.discountAboveLimit &&
            ctx.role !== 'cashier' &&
            session.openedById === ctx.userId
          ) {
            discountApproval ??= ctx.userId
          }

          // Everything odd is recorded for review; offline nothing is refused.
          const reasons: SaleReviewReason[] = []
          if (calc.discountAboveLimit && !discountApproval) {
            reasons.push('DISCOUNT_ABOVE_LIMIT')
          }
          if (priceWarnings.length > 0) reasons.push('PRICE_MISMATCH')
          if (unavailable) reasons.push('ITEM_UNAVAILABLE')
          if (
            occurredAt.getTime() < session.openedAt.getTime() - CLOCK_SKEW_MS ||
            occurredAt.getTime() > Date.now() + CLOCK_SKEW_MS
          ) {
            reasons.push('OUTSIDE_SESSION_WINDOW')
          }

          // The unique index on (store, clientRequestId) serialises a duplicate
          // that arrives while this one is still running.
          const sale = await tx.sales.create({
            data: {
              organizationId,
              clientRequestId: input.clientRequestId,
              code: input.code,
              origin: input.origin,
              cashSessionId,
              cashierId: ctx.userId,
              subtotalCents: calc.subtotalCents,
              itemDiscountCents: calc.itemDiscountCents,
              orderDiscountCents: calc.orderDiscountCents,
              totalCents: calc.totalCents,
              changeCents: calc.changeCents,
              discountApprovedById: discountApproval,
              reviewReasons: reasons,
              receiptToken: randomBytes(18).toString('base64url'),
              occurredAt,
            },
          })

          const lines: {
            variantId: string
            quantityMilli: number
            unlimited: boolean
            saleItemId: string
            unitCostCents: number
          }[] = []
          for (const [index, item] of input.items.entries()) {
            const variant = byId.get(item.variantId)
            const line = calc.lines[index]
            if (!variant || !line) continue
            const row = await tx.saleItems.create({
              data: {
                organizationId,
                saleId: sale.id,
                position: index,
                variantId: variant.id,
                description: [variant.product.name, variant.name]
                  .filter(Boolean)
                  .join(' '),
                unit: variant.product.unit,
                quantityMilli: item.quantityMilli,
                unitPriceCents: item.unitPriceCents,
                unitCostCents: variant.costCents,
                discountCents: line.discountCents,
                orderDiscountShareCents: line.orderDiscountShareCents,
                totalCents: line.totalCents,
              },
            })
            lines.push({
              variantId: variant.id,
              quantityMilli: item.quantityMilli,
              unlimited: variant.stockPending,
              saleItemId: row.id,
              unitCostCents: variant.costCents,
            })
          }

          const rules = await tx.cardFeeRules.findMany({
            where: { organizationId },
          })
          for (const p of input.payments) {
            const rule = rules.find(
              r =>
                r.method === p.method &&
                r.installmentsFrom <= p.installments &&
                p.installments <= r.installmentsTo,
            )
            await tx.salePayments.create({
              data: {
                organizationId,
                saleId: sale.id,
                method: p.method,
                amountCents: p.amountCents,
                tenderedCents:
                  p.method === 'CASH'
                    ? (p.tenderedCents ?? p.amountCents)
                    : null,
                installments: p.method === 'CREDIT_CARD' ? p.installments : 1,
                feeCents: rule
                  ? cardFeeCents(p.amountCents, rule.feeBasisPoints)
                  : 0,
                settlementDays: rule?.settlementDays ?? 0,
                authorizationCode: p.authorizationCode,
              },
            })
          }
          if (calc.cashCents > 0) {
            await tx.cashMovements.create({
              data: {
                organizationId,
                cashSessionId,
                type: 'SALE',
                amountCents: calc.cashCents,
                userId: ctx.userId,
                saleId: sale.id,
                occurredAt,
              },
            })
          }

          // Stock last: its row locks are held for the shortest time.
          const movements = await decrementStock(tx, organizationId, lines, {
            allowNegative,
            userId: ctx.userId,
            occurredAt,
          })
          // A balance nobody counted yet going below zero is not a conflict.
          const conflict = movements.some(
            m =>
              m.balanceAfterMilli < 0 && !byId.get(m.variantId)?.stockPending,
          )
          // A conflict a manager allowed online is not something to review.
          if (conflict && !online) reasons.push('STOCK_CONFLICT')
          if (conflict || overrideApproverId) {
            await tx.sales.update({
              where: { id: sale.id },
              data: {
                hasStockConflict: conflict,
                stockOverrideById: conflict ? overrideApproverId : null,
                reviewReasons: reasons,
              },
            })
          }
          return sale.id
        },
        { timeout: 30_000 },
      )
      return {
        sale: await this.getDetail(ctx, saleId),
        replayed: false,
        priceWarnings,
      }
    } catch (error) {
      if (isUniqueViolation(error)) {
        // The same request won a race against this one: answer with its sale.
        const winner = await this.findByRequest(
          organizationId,
          input.clientRequestId,
        )
        if (winner) {
          this.assertMayReplay(ctx, winner)
          return { sale: winner, replayed: true, priceWarnings: [] }
        }
        throw new DomainError(409, 'sale:codeTaken', {
          code: 'sale_code_taken',
        })
      }
      throw error
    }
  }

  async getDetail(ctx: StoreContext, saleId: string): Promise<SaleDetail> {
    const sale = await prisma.sales.findFirst({
      where: {
        id: saleId,
        organizationId: ctx.organizationId,
        ...this.scopeFor(ctx),
      },
      include: detailInclude,
    })
    if (!sale) throw notFound('sale:notFound')
    return sale
  }

  async list(ctx: StoreContext, query: ListSalesInput) {
    const where: Prisma.SalesWhereInput = {
      organizationId: ctx.organizationId,
      ...this.scopeFor(ctx),
      status: query.status,
      cashSessionId: query.cashSessionId,
      cashierId: query.operatorId,
      // Under AND so it never replaces the cashier scope on `cashSession`.
      AND: query.registerId
        ? [{ cashSession: { registerId: query.registerId } }]
        : undefined,
      payments: query.paymentMethod
        ? { some: { method: query.paymentMethod } }
        : undefined,
      hasStockConflict:
        query.hasStockConflict === undefined
          ? undefined
          : query.hasStockConflict === 'true',
      occurredAt: {
        gte: query.from ? new Date(query.from) : undefined,
        lt: query.to ? new Date(query.to) : undefined,
      },
      code: query.q ? { contains: query.q, mode: 'insensitive' } : undefined,
      ...(query.needsReview === 'true'
        ? { reviewReasons: { isEmpty: false }, reviewedAt: null }
        : {}),
      ...(query.needsReview === 'false'
        ? {
            OR: [
              { reviewReasons: { isEmpty: true } },
              { reviewedAt: { not: null } },
            ],
          }
        : {}),
    }
    const [items, total] = await Promise.all([
      prisma.sales.findMany({
        where,
        include: {
          _count: { select: { items: true } },
          payments: {
            select: { method: true },
            orderBy: { createdAt: 'asc' },
          },
          cashSession: { select: { register: { select: { code: true } } } },
        },
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        ...pageMeta(query.page, query.pageSize),
      }),
      prisma.sales.count({ where }),
    ])
    return { items, total }
  }

  /** Marks a flagged sale as looked at: once, with who, when and a note. */
  async review(ctx: StoreContext, saleId: string, note?: string) {
    const target = await this.getDetail(ctx, saleId)
    // A second pair of eyes: only the owner may review a sale they made.
    if (ctx.role === 'manager' && target.cashierId === ctx.userId) {
      throw new DomainError(403, 'sale:reviewOwnSale', {
        code: 'sale_review_own',
      })
    }
    const { count } = await prisma.sales.updateMany({
      where: {
        id: saleId,
        organizationId: ctx.organizationId,
        reviewedAt: null,
        reviewReasons: { isEmpty: false },
      },
      data: {
        reviewedAt: new Date(),
        reviewedById: ctx.userId,
        reviewNote: note ?? null,
      },
    })
    const sale = await this.getDetail(ctx, saleId)
    if (count === 0) {
      if (sale.reviewedAt) {
        throw new DomainError(409, 'sale:alreadyReviewed', {
          code: 'sale_already_reviewed',
        })
      }
      throw new DomainError(422, 'sale:nothingToReview', {
        code: 'sale_nothing_to_review',
      })
    }
    return sale
  }

  /**
   * Cancels a sale (never deletes): the status flips once, the goods go back
   * through SALE_CANCEL movements and the cash that left the drawer comes back
   * as a REFUND movement. A cashier needs a manager PIN.
   */
  async cancel(
    ctx: StoreContext,
    saleId: string,
    input: { reason: string; approval?: { pin: string } },
  ) {
    const { organizationId } = ctx
    await this.getDetail(ctx, saleId) // 404 for other stores and other cashiers' sales
    const { approverId } = await this.approvals.resolve(
      ctx,
      input.approval?.pin,
      'cancel',
    )

    await prisma.$transaction(
      async tx => {
        // The status flip is the claim: a second cancel finds nothing to update.
        const claimed = await tx.sales.updateMany({
          where: { id: saleId, organizationId, status: 'COMPLETED' },
          data: {
            status: 'CANCELLED',
            cancelledAt: new Date(),
            cancelledById: ctx.userId,
            cancelReason: input.reason,
            cancelApprovedById: approverId,
          },
        })
        if (claimed.count === 0) {
          throw new DomainError(409, 'sale:alreadyCancelled', {
            code: 'sale_already_cancelled',
          })
        }
        const sale = await tx.sales.findUniqueOrThrow({
          where: { id: saleId },
          include: { items: true, payments: true },
        })
        if (
          sale.items.some(i => i.returnedQuantityMilli > 0) ||
          (await tx.returns.count({ where: { saleId } })) > 0
        ) {
          throw new DomainError(409, 'sale:hasReturns', {
            code: 'sale_has_returns',
          })
        }

        const ordered = [...sale.items].sort((a, b) =>
          a.variantId < b.variantId ? -1 : a.variantId > b.variantId ? 1 : 0,
        )
        for (const item of ordered) {
          await applyMovement(
            tx,
            organizationId,
            item.variantId,
            'SALE_CANCEL',
            item.quantityMilli,
            {
              allowNegative: true,
              userId: ctx.userId,
              saleItemId: item.id,
              unitCostCents: item.unitCostCents,
              reason: input.reason,
            },
          )
        }

        const cash = sale.payments
          .filter(p => p.method === 'CASH')
          .reduce((total, p) => total + p.amountCents, 0)
        if (cash > 0) {
          // The drawer of the original shift if it is still open, otherwise the
          // caller's own open one.
          const original = await tx.cashSessions.findUniqueOrThrow({
            where: { id: sale.cashSessionId },
          })
          let refundSessionId = original.status === 'OPEN' ? original.id : null
          if (!refundSessionId) {
            const mine = await tx.cashSessions.findFirst({
              where: { organizationId, openedById: ctx.userId, status: 'OPEN' },
              select: { id: true },
            })
            refundSessionId = mine?.id ?? null
          }
          if (!refundSessionId) {
            throw new DomainError(409, 'sale:noSessionForRefund', {
              code: 'sale_no_session_for_refund',
            })
          }
          await lockSession(tx, organizationId, refundSessionId, 'share')
          await tx.cashMovements.create({
            data: {
              organizationId,
              cashSessionId: refundSessionId,
              type: 'REFUND',
              amountCents: -cash,
              reason: input.reason,
              userId: ctx.userId,
              approvedById: approverId,
              saleId,
            },
          })
        }
      },
      { timeout: 30_000 },
    )

    const sale = await this.getDetail(ctx, saleId)
    const refunds = sale.payments.map(p => ({
      method: p.method,
      amountCents: p.amountCents,
      handledBy:
        p.method === 'CASH' ? ('CASH_DRAWER' as const) : ('MANUAL' as const),
    }))
    return { sale, refunds }
  }

  /**
   * Takes goods of a completed sale back, in whole or in part, in ONE
   * transaction (ADR 0014): the return and its items, the stock coming back as
   * RETURN movements and, for a cash refund, a REFUND movement of an open
   * drawer. Pix and card refunds are only recorded: they are paid by hand.
   * A cashier needs a manager PIN. Retrying with the same `clientRequestId`
   * returns the stored return and writes nothing.
   */
  async createReturn(ctx: StoreContext, saleId: string, input: ReturnInput) {
    const { organizationId } = ctx
    const stored = await this.replayOfReturn(ctx, saleId, input.clientRequestId)
    if (stored) return { saleReturn: stored, replayed: true }

    const sale = await this.getDetail(ctx, saleId) // 404 for other stores and cashiers
    if (sale.status !== 'COMPLETED') throw returnNotCompleted()
    const methods = new Set(sale.payments.map(p => p.method))
    const paidWith =
      input.refundMethod === 'PIX'
        ? methods.has('PIX')
        : input.refundMethod === 'CARD_REVERSAL'
          ? methods.has('DEBIT_CARD') || methods.has('CREDIT_CARD')
          : true
    if (!paidWith) {
      throw new DomainError(422, 'sale:returnMethodNotUsed', {
        code: 'return_method_not_used',
      })
    }
    const lines = new Map(sale.items.map(i => [i.id, i]))
    for (const wanted of input.items) {
      const item = lines.get(wanted.saleItemId)
      if (!item) {
        throw new DomainError(422, 'sale:returnItemNotFound', {
          code: 'return_item_not_found',
        })
      }
      assertQuantityFitsUnit(item.unit, wanted.quantityMilli)
    }
    const { approverId } = await this.approvals.resolve(
      ctx,
      input.approval?.pin,
      'return',
    )

    try {
      const created = await prisma.$transaction(
        async tx => {
          // The sale row is the lock: returns and a cancel of one sale take
          // turns, so the quantities below are the committed ones.
          const rows = await tx.$queryRaw<{ status: string }[]>`
            SELECT "status"::text AS "status" FROM "sales"
             WHERE "id" = ${saleId}::uuid AND "organizationId" = ${organizationId}::uuid
               FOR UPDATE`
          if (rows[0]?.status !== 'COMPLETED') throw returnNotCompleted()

          const items = await tx.saleItems.findMany({ where: { saleId } })
          const refunded = await tx.returnItems.groupBy({
            by: ['saleItemId'],
            where: { saleItem: { saleId } },
            _sum: { amountCents: true },
          })
          const refundedOf = new Map(
            refunded.map(r => [r.saleItemId, r._sum.amountCents ?? 0]),
          )
          const byId = new Map(items.map(i => [i.id, i]))

          const priced = input.items.map(wanted => {
            const item = byId.get(wanted.saleItemId)
            if (!item) throw new DomainError(404, 'sale:returnItemNotFound')
            const left = item.quantityMilli - item.returnedQuantityMilli
            if (wanted.quantityMilli > left) {
              throw new DomainError(422, 'sale:returnExceedsSold', {
                code: 'return_exceeds_sold',
                saleItemId: item.id,
                remainingMilli: left,
              })
            }
            // Pro rata of the line total; the last unit takes the remainder,
            // so the lines of a sale never refund more than the customer paid.
            const open = item.totalCents - (refundedOf.get(item.id) ?? 0)
            const amountCents =
              wanted.quantityMilli === left
                ? open
                : Math.min(
                    open,
                    roundHalfUp(
                      item.totalCents * wanted.quantityMilli,
                      item.quantityMilli,
                    ),
                  )
            return { item, wanted, amountCents }
          })
          const totalCents = priced.reduce((sum, p) => sum + p.amountCents, 0)

          const saleReturn = await tx.returns.create({
            data: {
              organizationId,
              saleId,
              refundMethod: input.refundMethod as RefundMethod,
              totalCents,
              reason: input.reason,
              createdById: ctx.userId,
              approvedById: approverId,
              clientRequestId: input.clientRequestId,
              items: {
                create: priced.map(p => ({
                  organizationId,
                  saleItemId: p.item.id,
                  quantityMilli: p.wanted.quantityMilli,
                  amountCents: p.amountCents,
                  restock: p.wanted.restock,
                })),
              },
            },
            include: { items: { orderBy: { id: 'asc' } } },
          })
          for (const p of priced) {
            await tx.saleItems.update({
              where: { id: p.item.id },
              data: {
                returnedQuantityMilli: { increment: p.wanted.quantityMilli },
              },
            })
          }

          // Same lock order as the sales: by variant.
          const back = priced
            .filter(p => p.wanted.restock)
            .sort((a, b) =>
              a.item.variantId < b.item.variantId
                ? -1
                : a.item.variantId > b.item.variantId
                  ? 1
                  : 0,
            )
          for (const p of back) {
            const returnItem = saleReturn.items.find(
              r => r.saleItemId === p.item.id,
            )
            await applyMovement(
              tx,
              organizationId,
              p.item.variantId,
              'RETURN',
              p.wanted.quantityMilli,
              {
                allowNegative: true,
                userId: ctx.userId,
                returnItemId: returnItem?.id,
                unitCostCents: p.item.unitCostCents,
                reason: input.reason,
              },
            )
          }

          if (input.refundMethod === 'CASH' && totalCents > 0) {
            const sessionId = await this.refundSessionOf(tx, ctx, sale)
            await lockSession(tx, organizationId, sessionId, 'share')
            await tx.cashMovements.create({
              data: {
                organizationId,
                cashSessionId: sessionId,
                type: 'REFUND',
                amountCents: -totalCents,
                reason: input.reason,
                userId: ctx.userId,
                approvedById: approverId,
                saleId,
                returnId: saleReturn.id,
              },
            })
            return tx.returns.update({
              where: { id: saleReturn.id },
              data: { cashSessionId: sessionId },
              include: { items: { orderBy: { id: 'asc' } } },
            })
          }
          return saleReturn
        },
        { timeout: 30_000 },
      )
      return { saleReturn: created, replayed: false }
    } catch (error) {
      // A concurrent retry with the same id committed first.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const winner = await this.replayOfReturn(
          ctx,
          saleId,
          input.clientRequestId,
        )
        if (winner) return { saleReturn: winner, replayed: true }
      }
      throw error
    }
  }

  /** The drawer of the sale's shift if still open, otherwise the caller's own. */
  private async refundSessionOf(
    tx: Prisma.TransactionClient,
    ctx: StoreContext,
    sale: { cashSessionId: string },
  ): Promise<string> {
    const original = await tx.cashSessions.findUniqueOrThrow({
      where: { id: sale.cashSessionId },
    })
    if (original.status === 'OPEN') return original.id
    const mine = await tx.cashSessions.findFirst({
      where: {
        organizationId: ctx.organizationId,
        openedById: ctx.userId,
        status: 'OPEN',
      },
      select: { id: true },
    })
    if (!mine) {
      throw new DomainError(409, 'sale:noSessionForRefund', {
        code: 'sale_no_session_for_refund',
      })
    }
    return mine.id
  }

  /** The stored return of a replayed id: only to who made it, or to a manager. */
  private async replayOfReturn(
    ctx: StoreContext,
    saleId: string,
    clientRequestId: string,
  ) {
    const stored = await prisma.returns.findUnique({
      where: {
        organizationId_clientRequestId: {
          organizationId: ctx.organizationId,
          clientRequestId,
        },
      },
      include: { items: { orderBy: { id: 'asc' } } },
    })
    if (!stored) return null
    if (
      stored.saleId !== saleId ||
      (ctx.role === 'cashier' && stored.createdById !== ctx.userId)
    ) {
      throw new DomainError(409, 'sale:returnRequestIdReused', {
        code: 'return_request_id_reused',
      })
    }
    return stored
  }

  async receipt(ctx: StoreContext, saleId: string) {
    const sale = await this.getDetail(ctx, saleId)
    const [org, settings] = await Promise.all([
      prisma.organization.findUnique({
        where: { id: ctx.organizationId },
        select: { name: true },
      }),
      prisma.storeSettings.findUnique({
        where: { organizationId: ctx.organizationId },
      }),
    ])
    return { sale, storeName: org?.name ?? '', settings }
  }

  async names(ids: string[]): Promise<Map<string, string>> {
    const users = await prisma.users.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: { id: true, name: true },
    })
    return new Map(users.map(u => [u.id, u.name]))
  }
}
