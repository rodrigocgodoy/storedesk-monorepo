import { type Prisma, prisma } from '@repo/database'
import { assertDemoQuota } from '@/modules/demo/quota.js'
import { DomainError, notFound } from '@/utils/domain-error.js'
import { pageMeta } from '@/utils/pagination.js'
import { dateValue } from '@/utils/store-time.js'
import { ensureDefaultCategories } from '../finance/categories.js'
import { applyMovement } from '../stock/ledger.js'
import { assertQuantityFitsUnit } from '../stock/service.js'

const INT4_MAX = 2_147_483_647
/** Oldest receipt date accepted: five years back. */
const MAX_BACKDATE_DAYS = 5 * 366
const DAY_MS = 86_400_000

export type PurchaseItemInput = {
  variantId: string
  quantityMilli: number
  unitCostCents: number
}

export type CreatePurchaseInput = {
  supplierId?: string | null
  invoiceNumber?: string | null
  receivedAt?: string
  notes?: string | null
  items: PurchaseItemInput[]
  clientRequestId?: string
  payable?: { dueDate: string; amountCents?: number }
  /** Set only by the AI draft confirmation (unique: one purchase per draft). */
  aiDraftId?: string
}

type PayableInfo = { id: string; dueDate: string; amountCents: number }

const detailInclude = {
  supplier: { select: { name: true } },
  items: {
    orderBy: { id: 'asc' },
    include: {
      variant: {
        select: {
          sku: true,
          name: true,
          product: { select: { id: true, name: true } },
        },
      },
    },
  },
} satisfies Prisma.PurchasesInclude

export type PurchaseDetail = Prisma.PurchasesGetPayload<{
  include: typeof detailInclude
}>

/** Line total in cents: quantity (thousandths) x unit cost, rounded half up. */
export function lineTotalCents(quantityMilli: number, unitCostCents: number) {
  return (
    (BigInt(quantityMilli) * BigInt(unitCostCents) + BigInt(500)) / BigInt(1000)
  )
}

/**
 * Weighted average cost (ADR 0009). Stock at or below zero carries no value,
 * so the new unit cost becomes the cost; otherwise the old balance and the
 * received quantity are averaged by value, rounded half up to the cent.
 */
export function weightedAverageCost(
  oldBalanceMilli: number,
  oldCostCents: number,
  receivedMilli: number,
  unitCostCents: number,
): number {
  if (oldBalanceMilli <= 0) return unitCostCents
  const oldQty = BigInt(oldBalanceMilli)
  const inQty = BigInt(receivedMilli)
  const total = oldQty + inQty
  const value = oldQty * BigInt(oldCostCents) + inQty * BigInt(unitCostCents)
  return Number((value + total / BigInt(2)) / total)
}

/** Receiving goods (purchase entries) of one store. */
export class PurchaseService {
  /**
   * Registers a received purchase in ONE transaction: purchase and items, one
   * PURCHASE ledger movement per item (linked to its purchase item), the stock
   * level, and the variant's average cost.
   *
   * Lines are processed sorted by variant id so two receipts touching the same
   * variants always lock in the same order. The `stock_levels` row lock taken by
   * the movement is what serializes two receipts of one variant: the second
   * waits, then reads the cost the first committed.
   */
  async receive(
    organizationId: string,
    userId: string,
    input: CreatePurchaseInput,
  ) {
    const receivedAt = input.receivedAt
      ? new Date(input.receivedAt)
      : new Date()
    if (receivedAt.getTime() > Date.now() + DAY_MS) {
      throw new DomainError(400, 'purchase:futureDate')
    }
    // A receipt older than this is a typo (1990-01-01 was accepted), and a
    // back-dated one scrambles the movement history.
    if (receivedAt.getTime() < Date.now() - MAX_BACKDATE_DAYS * DAY_MS) {
      throw new DomainError(400, 'purchase:dateTooOld')
    }

    if (input.supplierId) {
      const supplier = await prisma.suppliers.findFirst({
        where: { id: input.supplierId, organizationId },
        select: { archivedAt: true },
      })
      if (!supplier) throw notFound('catalog:supplierNotFound')
      if (supplier.archivedAt) {
        throw new DomainError(409, 'purchase:supplierArchived')
      }
    }

    // A resend of the same receipt returns the first one: no second stock
    // entry and no second payable.
    if (input.clientRequestId) {
      const first = await this.replayOf(organizationId, input.clientRequestId)
      if (first) return first
    }
    // After the replay: a resend of a receipt that already exists is not new.
    await assertDemoQuota('purchases', organizationId)

    const variantIds = [...new Set(input.items.map(i => i.variantId))]
    const variants = await prisma.productVariants.findMany({
      where: { id: { in: variantIds }, organizationId },
      select: {
        id: true,
        archivedAt: true,
        product: { select: { unit: true } },
      },
    })
    if (variants.some(v => v.archivedAt)) {
      throw new DomainError(409, 'purchase:variantArchived')
    }
    const unitOf = new Map(variants.map(v => [v.id, v.product.unit]))
    for (const item of input.items) {
      const unit = unitOf.get(item.variantId)
      if (!unit) throw notFound('catalog:variantNotFound')
      assertQuantityFitsUnit(unit, item.quantityMilli)
    }

    const lines = input.items.map(item => ({
      ...item,
      totalCents: lineTotalCents(item.quantityMilli, item.unitCostCents),
    }))
    const total = lines.reduce((sum, l) => sum + l.totalCents, BigInt(0))
    if (lines.some(l => l.totalCents > INT4_MAX) || total > INT4_MAX) {
      throw new DomainError(400, 'purchase:totalTooLarge')
    }
    const sorted = [...lines].sort((a, b) =>
      a.variantId < b.variantId ? -1 : a.variantId > b.variantId ? 1 : 0,
    )

    if (input.payable) await ensureDefaultCategories(organizationId)

    try {
      return await this.receiveTx(organizationId, userId, input, {
        receivedAt,
        total,
        sorted,
      })
    } catch (e) {
      // Two sends of the same retry key at once: the loser returns the winner.
      if (input.clientRequestId && (e as { code?: string }).code === 'P2002') {
        const first = await this.replayOf(organizationId, input.clientRequestId)
        if (first) return first
      }
      throw e
    }
  }

  private async replayOf(organizationId: string, clientRequestId: string) {
    const found = await prisma.purchases.findFirst({
      where: { organizationId, clientRequestId },
      include: detailInclude,
    })
    if (!found) return null
    const entry = await prisma.financialEntries.findFirst({
      where: { organizationId, purchaseId: found.id },
      orderBy: { createdAt: 'asc' },
    })
    return {
      purchase: found,
      costChanges: [] as {
        variantId: string
        fromCents: number
        toCents: number
      }[],
      payable: entry ? this.payableOf(entry) : null,
      replayed: true,
    }
  }

  private payableOf(entry: {
    id: string
    dueDate: Date
    amountCents: number
  }): PayableInfo {
    return {
      id: entry.id,
      dueDate: entry.dueDate.toISOString().slice(0, 10),
      amountCents: entry.amountCents,
    }
  }

  private receiveTx(
    organizationId: string,
    userId: string,
    input: CreatePurchaseInput,
    prepared: {
      receivedAt: Date
      total: bigint
      sorted: (PurchaseItemInput & { totalCents: bigint })[]
    },
  ) {
    const { receivedAt, total, sorted } = prepared
    return prisma.$transaction(async tx => {
      const purchase = await tx.purchases.create({
        data: {
          organizationId,
          clientRequestId: input.clientRequestId ?? null,
          supplierId: input.supplierId ?? null,
          invoiceNumber: input.invoiceNumber ?? null,
          notes: input.notes ?? null,
          status: 'RECEIVED',
          aiDraftId: input.aiDraftId ?? null,
          orderedAt: null,
          receivedAt,
          receivedById: userId,
          createdById: userId,
          totalCents: Number(total),
        },
        select: { id: true },
      })

      const costChanges = new Map<string, { from: number; to: number }>()
      for (const line of sorted) {
        const item = await tx.purchaseItems.create({
          data: {
            organizationId,
            purchaseId: purchase.id,
            variantId: line.variantId,
            quantityMilli: line.quantityMilli,
            unitCostCents: line.unitCostCents,
            totalCents: Number(line.totalCents),
          },
          select: { id: true },
        })
        const movement = await applyMovement(
          tx,
          organizationId,
          line.variantId,
          'PURCHASE',
          line.quantityMilli,
          {
            allowNegative: true,
            userId,
            purchaseItemId: item.id,
            unitCostCents: line.unitCostCents,
            occurredAt: receivedAt,
          },
        )
        if (!movement) throw new DomainError(409, 'stock:balanceOutOfRange')

        // The stock row is locked until commit: this read sees the cost any
        // earlier receipt of the same variant committed.
        const variant = await tx.productVariants.findFirstOrThrow({
          where: { id: line.variantId, organizationId },
          select: { costCents: true },
        })
        const balanceBefore = movement.balanceAfterMilli - line.quantityMilli
        const newCost = weightedAverageCost(
          balanceBefore,
          variant.costCents,
          line.quantityMilli,
          line.unitCostCents,
        )
        if (newCost !== variant.costCents) {
          await tx.productVariants.updateMany({
            where: { id: line.variantId, organizationId },
            data: { costCents: newCost },
          })
        }
        const first = costChanges.get(line.variantId)
        costChanges.set(line.variantId, {
          from: first?.from ?? variant.costCents,
          to: newCost,
        })
      }

      let payable: PayableInfo | null = null
      if (input.payable) {
        const category = await tx.financialCategories.findFirstOrThrow({
          where: { organizationId, systemKey: 'suppliers' },
          select: { id: true },
        })
        const detailForName = input.invoiceNumber
          ? `Compra NF ${input.invoiceNumber}`
          : 'Compra de mercadoria'
        const entry = await tx.financialEntries.create({
          data: {
            organizationId,
            direction: 'PAYABLE',
            categoryId: category.id,
            description: detailForName,
            amountCents: input.payable.amountCents ?? Number(total),
            dueDate: dateValue(input.payable.dueDate),
            supplierId: input.supplierId ?? null,
            purchaseId: purchase.id,
            createdById: userId,
          },
        })
        payable = this.payableOf(entry)
      }

      const detail = await tx.purchases.findFirstOrThrow({
        where: { id: purchase.id, organizationId },
        include: detailInclude,
      })
      return {
        payable,
        replayed: false,
        purchase: detail,
        costChanges: [...costChanges].map(([variantId, c]) => ({
          variantId,
          fromCents: c.from,
          toCents: c.to,
        })),
      }
    })
  }

  /** Display names of the users who registered receipts, by user id. */
  async authorNames(userIds: (string | null)[]): Promise<Map<string, string>> {
    const ids = [...new Set(userIds.filter((id): id is string => !!id))]
    if (ids.length === 0) return new Map()
    const users = await prisma.users.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    })
    return new Map(users.map(u => [u.id, u.name]))
  }

  async list(
    organizationId: string,
    input: {
      supplierId?: string
      from?: string
      to?: string
      page: number
      pageSize: number
    },
  ) {
    const where: Prisma.PurchasesWhereInput = {
      organizationId,
      supplierId: input.supplierId,
      receivedAt:
        input.from || input.to
          ? {
              gte: input.from ? new Date(input.from) : undefined,
              lt: input.to ? new Date(input.to) : undefined,
            }
          : undefined,
    }
    const [rows, total] = await Promise.all([
      prisma.purchases.findMany({
        where,
        orderBy: [{ receivedAt: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
        include: {
          supplier: { select: { name: true } },
          _count: { select: { items: true } },
        },
        ...pageMeta(input.page, input.pageSize),
      }),
      prisma.purchases.count({ where }),
    ])
    return { items: rows, total }
  }

  async get(
    organizationId: string,
    purchaseId: string,
  ): Promise<PurchaseDetail> {
    const row = await prisma.purchases.findFirst({
      where: { id: purchaseId, organizationId },
      include: detailInclude,
    })
    if (!row) throw notFound('purchase:notFound')
    return row
  }
}
