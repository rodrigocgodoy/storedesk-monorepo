import { tp } from '@/utils/fastify.js'
import { requireStore, storeGuard } from '@/utils/store.js'
import {
  createPurchaseBodySchema,
  createPurchaseResponseSchema,
  listPurchasesQuerySchema,
  listPurchasesResponseSchema,
  purchaseErrorSchema,
  purchaseParamsSchema,
  purchaseSchema,
} from './schemas.js'
import type { PurchaseDetail } from './service.js'

type Summary = {
  id: string
  status: PurchaseDetail['status']
  supplierId: string | null
  supplier: { name: string } | null
  invoiceNumber: string | null
  notes: string | null
  receivedAt: Date | null
  totalCents: number
  createdAt: Date
  receivedById: string | null
}

type Names = Map<string, string>

function toSummary(p: Summary, itemsCount: number, names: Names) {
  return {
    id: p.id,
    status: p.status,
    supplierId: p.supplierId,
    supplierName: p.supplier?.name ?? null,
    receivedByName: names.get(p.receivedById ?? '') ?? null,
    invoiceNumber: p.invoiceNumber,
    notes: p.notes,
    receivedAt: p.receivedAt?.toISOString() ?? null,
    totalCents: p.totalCents,
    itemsCount,
    createdAt: p.createdAt.toISOString(),
  }
}

function toPurchase(p: PurchaseDetail, names: Names) {
  return {
    ...toSummary(p, p.items.length, names),
    items: p.items.map(i => ({
      id: i.id,
      variantId: i.variantId,
      productId: i.variant.product.id,
      productName: i.variant.product.name,
      sku: i.variant.sku,
      variantName: i.variant.name,
      quantityMilli: i.quantityMilli,
      unitCostCents: i.unitCostCents,
      totalCents: i.totalCents,
    })),
  }
}

const errors = {
  400: purchaseErrorSchema,
  401: purchaseErrorSchema,
  403: purchaseErrorSchema,
  404: purchaseErrorSchema,
}

/**
 * Purchases (goods received from a supplier). Owner and manager only: every
 * response carries costs, so cashiers get 403 and never see a cost field.
 */
export const purchasesRoute = tp(async scope => {
  const { purchases } = scope.services

  scope.post(
    '/purchases',
    {
      preValidation: storeGuard(scope, { stock: ['adjust'] }),
      schema: {
        tags: ['Purchases'],
        operationId: 'receivePurchase',
        summary: 'Register received goods: stock in, ledger and average cost',
        body: createPurchaseBodySchema,
        response: {
          200: createPurchaseResponseSchema,
          201: createPurchaseResponseSchema,
          ...errors,
          409: purchaseErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        stock: ['adjust'],
      })
      if (!ctx) return reply
      const { purchase, costChanges, payable, replayed } =
        await purchases.receive(ctx.organizationId, ctx.userId, request.body)
      const names = await purchases.authorNames([purchase.receivedById])
      return reply
        .status(replayed ? 200 : 201)
        .send({ ...toPurchase(purchase, names), costChanges, payable })
    },
  )

  scope.get(
    '/purchases',
    {
      preValidation: storeGuard(scope, { stockCost: ['read'] }),
      schema: {
        tags: ['Purchases'],
        operationId: 'listPurchases',
        summary: 'List purchases',
        querystring: listPurchasesQuerySchema,
        response: { 200: listPurchasesResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        stockCost: ['read'],
      })
      if (!ctx) return reply
      const { items, total } = await purchases.list(
        ctx.organizationId,
        request.query,
      )
      const names = await purchases.authorNames(items.map(p => p.receivedById))
      return reply.status(200).send({
        items: items.map(p => toSummary(p, p._count.items, names)),
        total,
        page: request.query.page,
        pageSize: request.query.pageSize,
      })
    },
  )

  scope.get(
    '/purchases/:purchaseId',
    {
      preValidation: storeGuard(scope, { stockCost: ['read'] }),
      schema: {
        tags: ['Purchases'],
        operationId: 'getPurchase',
        summary: 'Get a purchase with its items',
        params: purchaseParamsSchema,
        response: { 200: purchaseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        stockCost: ['read'],
      })
      if (!ctx) return reply
      const purchase = await purchases.get(
        ctx.organizationId,
        request.params.purchaseId,
      )
      const names = await purchases.authorNames([purchase.receivedById])
      return reply.status(200).send(toPurchase(purchase, names))
    },
  )
})
