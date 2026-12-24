import { tp } from '@/utils/fastify.js'
import { requireStore, roleCan, storeGuard } from '@/utils/store.js'
import {
  createStockAdjustmentBodySchema,
  listStockLevelsQuerySchema,
  listStockLevelsResponseSchema,
  listStockMovementsQuerySchema,
  listStockMovementsResponseSchema,
  stockConflictSchema,
  stockErrorSchema,
  stockMovementSchema,
} from './schemas.js'

/** Stock levels, the movement ledger and manual adjustments. */
export const stockRoute = tp(async scope => {
  const { stock } = scope.services

  scope.get(
    '/stock',
    {
      preValidation: storeGuard(scope, { stock: ['read'] }),
      schema: {
        tags: ['Stock'],
        operationId: 'listStockLevels',
        summary: 'List stock levels (cashiers do not receive cost)',
        querystring: listStockLevelsQuerySchema,
        response: {
          200: listStockLevelsResponseSchema,
          401: stockErrorSchema,
          403: stockErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        stock: ['read'],
      })
      if (!ctx) return reply
      const { items, total } = await stock.listLevels(
        ctx.organizationId,
        request.query,
      )
      const seesCost = roleCan(ctx.role, { stockCost: ['read'] })
      return reply.status(200).send({
        items: seesCost
          ? items
          : items.map(({ costCents: _cost, ...rest }) => rest),
        total,
        page: request.query.page,
        pageSize: request.query.pageSize,
      })
    },
  )

  scope.get(
    '/stock/movements',
    {
      preValidation: storeGuard(scope, { stock: ['history'] }),
      schema: {
        tags: ['Stock'],
        operationId: 'listStockMovements',
        summary: 'List the stock ledger (owner/manager)',
        querystring: listStockMovementsQuerySchema,
        response: {
          200: listStockMovementsResponseSchema,
          401: stockErrorSchema,
          403: stockErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        stock: ['history'],
      })
      if (!ctx) return reply
      const { items, total } = await stock.listMovements(
        ctx.organizationId,
        request.query,
      )
      return reply.status(200).send({
        items: items.map(m => ({
          id: m.id,
          variantId: m.variantId,
          type: m.type,
          quantityMilli: m.quantityMilli,
          balanceAfterMilli: m.balanceAfterMilli,
          unitCostCents: m.unitCostCents,
          reason: m.reason,
          userId: m.userId,
          occurredAt: m.occurredAt.toISOString(),
          productId: m.productId,
          productName: m.productName,
          variantName: m.variantName,
          sku: m.sku,
          unit: m.unit,
          userName: m.userName,
        })),
        total,
        page: request.query.page,
        pageSize: request.query.pageSize,
      })
    },
  )

  scope.post(
    '/stock/adjustments',
    {
      preValidation: storeGuard(scope, { stock: ['adjust'] }),
      schema: {
        tags: ['Stock'],
        operationId: 'createStockAdjustment',
        summary: 'Adjust stock manually (ADJUSTMENT or LOSS, reason required)',
        body: createStockAdjustmentBodySchema,
        response: {
          201: stockMovementSchema,
          400: stockErrorSchema,
          401: stockErrorSchema,
          403: stockErrorSchema,
          404: stockErrorSchema,
          409: stockConflictSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        stock: ['adjust'],
      })
      if (!ctx) return reply
      const movement = await stock.createAdjustment(
        ctx.organizationId,
        ctx.userId,
        request.body,
      )
      return reply.status(201).send({
        id: movement.id,
        variantId: movement.variantId,
        type: movement.type,
        quantityMilli: movement.quantityMilli,
        balanceAfterMilli: movement.balanceAfterMilli,
        unitCostCents: movement.unitCostCents,
        reason: movement.reason,
        userId: movement.userId,
        occurredAt: movement.occurredAt.toISOString(),
      })
    },
  )
})
