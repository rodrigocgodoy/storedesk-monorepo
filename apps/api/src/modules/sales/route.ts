import { AUDIT_ACTIONS } from '@/modules/audit/actions.js'
import { requestMeta } from '@/modules/audit/request.js'
import { DomainError } from '@/utils/domain-error.js'
import { tp } from '@/utils/fastify.js'
import {
  requireStore,
  roleCan,
  type StoreContext,
  storeGuard,
} from '@/utils/store.js'
import {
  cancelSaleBodySchema,
  cancelSaleResponseSchema,
  createReturnBodySchema,
  createReturnResponseSchema,
  createSaleBodySchema,
  listSalesQuerySchema,
  listSalesResponseSchema,
  receiptSchema,
  reviewSaleBodySchema,
  saleErrorSchema,
  saleParamsSchema,
  saleSchema,
} from './schemas.js'
import type { SaleDetail } from './service.js'

type ReturnRow = Omit<SaleDetail['returns'][number], never>

const saleReturn = (r: ReturnRow) => ({
  id: r.id,
  saleId: r.saleId,
  refundMethod: r.refundMethod,
  totalCents: r.totalCents,
  reason: r.reason,
  createdById: r.createdById,
  approvedById: r.approvedById,
  cashSessionId: r.cashSessionId,
  createdAt: r.createdAt.toISOString(),
  items: r.items.map(i => ({
    id: i.id,
    saleItemId: i.saleItemId,
    quantityMilli: i.quantityMilli,
    amountCents: i.amountCents,
    restock: i.restock,
  })),
})

const errors = {
  400: saleErrorSchema,
  401: saleErrorSchema,
  403: saleErrorSchema,
  404: saleErrorSchema,
}

/** Cost fields (unit cost, card fee) only for roles that may read costs. */
const seesCost = (ctx: StoreContext) =>
  roleCan(ctx.role, { stockCost: ['read'] })

const seesReview = (ctx: StoreContext) =>
  roleCan(ctx.role, { sale: ['review'] })

/** Ids whose names a sale view shows. */
const peopleOf = (s: { cashierId: string; reviewedById: string | null }) => [
  s.cashierId,
  ...(s.reviewedById ? [s.reviewedById] : []),
]

function reviewFields(
  s: Omit<SaleDetail, 'items' | 'payments' | 'cashSession' | 'returns'>,
  names: Map<string, string>,
) {
  return {
    needsReview: s.reviewReasons.length > 0 && s.reviewedAt === null,
    reviewReasons: s.reviewReasons,
    reviewedAt: s.reviewedAt?.toISOString() ?? null,
    reviewedById: s.reviewedById,
    reviewedByName: s.reviewedById ? (names.get(s.reviewedById) ?? '') : null,
    reviewNote: s.reviewNote,
  }
}

function summary(
  ctx: StoreContext,
  s: Omit<SaleDetail, 'items' | 'payments' | 'cashSession' | 'returns'> & {
    payments: Pick<SaleDetail['payments'][number], 'method'>[]
    cashSession: { register: { code: string } }
  },
  itemsCount: number,
  names: Map<string, string>,
) {
  return {
    id: s.id,
    code: s.code,
    origin: s.origin,
    status: s.status,
    cashSessionId: s.cashSessionId,
    cashierId: s.cashierId,
    cashierName: names.get(s.cashierId) ?? '',
    registerCode: s.cashSession.register.code,
    paymentMethods: [...new Set(s.payments.map(p => p.method))],
    occurredAt: s.occurredAt.toISOString(),
    createdAt: s.createdAt.toISOString(),
    subtotalCents: s.subtotalCents,
    itemDiscountCents: s.itemDiscountCents,
    orderDiscountCents: s.orderDiscountCents,
    totalCents: s.totalCents,
    changeCents: s.changeCents,
    hasStockConflict: s.hasStockConflict,
    ...(seesReview(ctx) ? reviewFields(s, names) : {}),
    itemsCount,
  }
}

function detail(ctx: StoreContext, s: SaleDetail, names: Map<string, string>) {
  const cost = seesCost(ctx)
  return {
    ...summary(ctx, s, s.items.length, names),
    clientRequestId: s.clientRequestId,
    discountApprovedById: s.discountApprovedById,
    stockOverrideById: s.stockOverrideById,
    cancelledAt: s.cancelledAt?.toISOString() ?? null,
    cancelledById: s.cancelledById,
    cancelApprovedById: s.cancelApprovedById,
    cancelReason: s.cancelReason,
    items: s.items.map(i => ({
      id: i.id,
      variantId: i.variantId,
      description: i.description,
      unit: i.unit,
      quantityMilli: i.quantityMilli,
      unitPriceCents: i.unitPriceCents,
      discountCents: i.discountCents,
      orderDiscountShareCents: i.orderDiscountShareCents,
      totalCents: i.totalCents,
      returnedQuantityMilli: i.returnedQuantityMilli,
      ...(cost ? { unitCostCents: i.unitCostCents } : {}),
    })),
    payments: s.payments.map(p => ({
      id: p.id,
      method: p.method,
      amountCents: p.amountCents,
      tenderedCents: p.tenderedCents,
      installments: p.installments,
      authorizationCode: p.authorizationCode,
      ...(cost ? { feeCents: p.feeCents } : {}),
    })),
    returns: s.returns.map(saleReturn),
  }
}

/** Sales at the counter: create (idempotent), read, cancel, receipt data. */
export const salesRoute = tp(async scope => {
  const { sales, audit } = scope.services

  scope.post(
    '/sales',
    {
      preValidation: storeGuard(scope, { sale: ['create'] }),
      schema: {
        tags: ['Sales'],
        operationId: 'createSale',
        summary:
          'Create a sale; idempotent by clientRequestId (201 first time, 200 on replay)',
        body: createSaleBodySchema,
        response: {
          200: saleSchema,
          201: saleSchema,
          ...errors,
          409: saleErrorSchema,
          422: saleErrorSchema,
          429: saleErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        sale: ['create'],
      })
      if (!ctx) return reply
      const { sale, replayed, priceWarnings } = await sales.create(
        ctx,
        request.body,
      )
      for (const w of priceWarnings) {
        request.log.warn(
          { saleCode: sale.code, ...w },
          'offline sale charged a price different from the catalog',
        )
      }
      const names = await sales.names(peopleOf(sale))
      return reply.status(replayed ? 200 : 201).send(detail(ctx, sale, names))
    },
  )

  scope.get(
    '/sales',
    {
      preValidation: storeGuard(scope, { sale: ['read'] }),
      schema: {
        tags: ['Sales'],
        operationId: 'listSales',
        summary:
          'List sales by date, session and operator (cashiers see their own sessions only)',
        querystring: listSalesQuerySchema,
        response: { 200: listSalesResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        sale: ['read'],
      })
      if (!ctx) return reply
      if (request.query.needsReview && !seesReview(ctx)) {
        throw new DomainError(403, 'sale:reviewForbidden', {
          code: 'sale_review_forbidden',
        })
      }
      const { items, total } = await sales.list(ctx, request.query)
      const names = await sales.names(items.flatMap(peopleOf))
      return reply.status(200).send({
        items: items.map(s => summary(ctx, s, s._count.items, names)),
        total,
        page: request.query.page,
        pageSize: request.query.pageSize,
      })
    },
  )

  scope.get(
    '/sales/:saleId',
    {
      preValidation: storeGuard(scope, { sale: ['read'] }),
      schema: {
        tags: ['Sales'],
        operationId: 'getSale',
        summary: 'Get a sale with items and payments',
        params: saleParamsSchema,
        response: { 200: saleSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        sale: ['read'],
      })
      if (!ctx) return reply
      const sale = await sales.getDetail(ctx, request.params.saleId)
      const names = await sales.names(peopleOf(sale))
      return reply.status(200).send(detail(ctx, sale, names))
    },
  )

  scope.post(
    '/sales/:saleId/cancel',
    {
      preValidation: storeGuard(scope, { sale: ['read'] }),
      schema: {
        tags: ['Sales'],
        operationId: 'cancelSale',
        summary:
          'Cancel a sale: stock and cash come back through new movements (a cashier needs a manager PIN)',
        params: saleParamsSchema,
        body: cancelSaleBodySchema,
        response: {
          200: cancelSaleResponseSchema,
          ...errors,
          409: saleErrorSchema,
          429: saleErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        sale: ['read'],
      })
      if (!ctx) return reply
      const { sale, refunds } = await sales.cancel(
        ctx,
        request.params.saleId,
        request.body,
      )
      await audit.record({
        action: AUDIT_ACTIONS.saleCancel,
        actorId: ctx.userId,
        organizationId: ctx.organizationId,
        targetType: 'sale',
        targetId: sale.id,
        metadata: {
          name: sale.code,
          totalCents: sale.totalCents,
          reason: request.body.reason,
          approvedById: sale.cancelApprovedById,
        },
        ...requestMeta(request),
      })
      const names = await sales.names(peopleOf(sale))
      return reply.status(200).send({ ...detail(ctx, sale, names), refunds })
    },
  )

  scope.post(
    '/sales/:saleId/returns',
    {
      preValidation: storeGuard(scope, { sale: ['read'] }),
      schema: {
        tags: ['Sales'],
        operationId: 'createSaleReturn',
        summary:
          'Take goods of a sale back, whole or in part: stock returns, cash leaves the drawer (a cashier needs a manager PIN). Idempotent by clientRequestId (201 first time, 200 on replay)',
        params: saleParamsSchema,
        body: createReturnBodySchema,
        response: {
          200: createReturnResponseSchema,
          201: createReturnResponseSchema,
          ...errors,
          409: saleErrorSchema,
          422: saleErrorSchema,
          429: saleErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        sale: ['read'],
      })
      if (!ctx) return reply
      const { saleReturn: created, replayed } = await sales.createReturn(
        ctx,
        request.params.saleId,
        request.body,
      )
      const sale = await sales.getDetail(ctx, request.params.saleId)
      if (!replayed) {
        await audit.record({
          action: AUDIT_ACTIONS.saleReturn,
          actorId: ctx.userId,
          organizationId: ctx.organizationId,
          targetType: 'sale',
          targetId: sale.id,
          metadata: {
            name: sale.code,
            returnId: created.id,
            totalCents: created.totalCents,
            refundMethod: created.refundMethod,
            reason: created.reason,
            items: created.items.length,
            approvedById: created.approvedById,
          },
          ...requestMeta(request),
        })
      }
      const names = await sales.names(peopleOf(sale))
      return reply.status(replayed ? 200 : 201).send({
        ...saleReturn(created),
        handledBy:
          created.refundMethod === 'CASH'
            ? ('CASH_DRAWER' as const)
            : ('MANUAL' as const),
        sale: detail(ctx, sale, names),
      })
    },
  )

  scope.post(
    '/sales/:saleId/review',
    {
      preValidation: storeGuard(scope, { sale: ['review'] }),
      schema: {
        tags: ['Sales'],
        operationId: 'reviewSale',
        summary: 'Mark a flagged sale as reviewed (owner and manager)',
        params: saleParamsSchema,
        body: reviewSaleBodySchema,
        response: {
          200: saleSchema,
          ...errors,
          409: saleErrorSchema,
          422: saleErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        sale: ['review'],
      })
      if (!ctx) return reply
      const sale = await sales.review(
        ctx,
        request.params.saleId,
        request.body.note,
      )
      await audit.record({
        action: AUDIT_ACTIONS.saleReview,
        actorId: ctx.userId,
        organizationId: ctx.organizationId,
        targetType: 'sale',
        targetId: sale.id,
        metadata: {
          name: sale.code,
          reasons: sale.reviewReasons,
          note: sale.reviewNote,
        },
        ...requestMeta(request),
      })
      const names = await sales.names(peopleOf(sale))
      return reply.status(200).send(detail(ctx, sale, names))
    },
  )

  scope.get(
    '/sales/:saleId/receipt',
    {
      preValidation: storeGuard(scope, { sale: ['read'] }),
      schema: {
        tags: ['Sales'],
        operationId: 'getSaleReceipt',
        summary: 'Data for the 80 mm receipt (no fiscal document)',
        params: saleParamsSchema,
        response: { 200: receiptSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        sale: ['read'],
      })
      if (!ctx) return reply
      const { sale, storeName, settings } = await sales.receipt(
        ctx,
        request.params.saleId,
      )
      const names = await sales.names(peopleOf(sale))
      return reply.status(200).send({
        store: {
          name: storeName,
          legalName: settings?.legalName ?? null,
          document: settings?.document ?? null,
          phone: settings?.phone ?? null,
          address: settings?.address ?? null,
          footer: settings?.receiptFooter ?? null,
        },
        code: sale.code,
        status: sale.status,
        occurredAt: sale.occurredAt.toISOString(),
        registerCode: sale.cashSession.register.code,
        cashierName: names.get(sale.cashierId) ?? '',
        items: sale.items.map(i => ({
          description: i.description,
          unit: i.unit,
          quantityMilli: i.quantityMilli,
          unitPriceCents: i.unitPriceCents,
          discountCents: i.discountCents,
          orderDiscountShareCents: i.orderDiscountShareCents,
          totalCents: i.totalCents,
        })),
        subtotalCents: sale.subtotalCents,
        itemDiscountCents: sale.itemDiscountCents,
        orderDiscountCents: sale.orderDiscountCents,
        totalCents: sale.totalCents,
        changeCents: sale.changeCents,
        payments: sale.payments.map(p => ({
          method: p.method,
          amountCents: p.amountCents,
          tenderedCents: p.tenderedCents,
          installments: p.installments,
        })),
      })
    },
  )
})
