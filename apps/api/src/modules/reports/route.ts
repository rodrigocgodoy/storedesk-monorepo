import { tp } from '@/utils/fastify.js'
import { pageMeta } from '@/utils/pagination.js'
import { requireStore, storeGuard } from '@/utils/store.js'
import {
  dashboardQuerySchema,
  dashboardResponseSchema,
  lowStockQuerySchema,
  lowStockResponseSchema,
  productProfitQuerySchema,
  productProfitResponseSchema,
  rangeQuerySchema,
  reportErrorSchema,
  salesSummaryResponseSchema,
  topProductsQuerySchema,
  topProductsResponseSchema,
} from './schemas.js'
import {
  getDashboard,
  getLowStock,
  getProductSales,
  getSalesSummary,
} from './service.js'

const errors = {
  400: reportErrorSchema,
  401: reportErrorSchema,
  403: reportErrorSchema,
}

const read = { report: ['read' as const] }

export const reportsRoute = tp(async scope => {
  scope.get(
    '/reports/dashboard',
    {
      preValidation: storeGuard(scope, read),
      schema: {
        tags: ['Reports'],
        operationId: 'getDashboard',
        summary: 'Home screen numbers for today, the last 7 days or the month',
        querystring: dashboardQuerySchema,
        response: { 200: dashboardResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, read)
      if (!ctx) return reply
      return reply
        .status(200)
        .send(await getDashboard(ctx.organizationId, request.query.period))
    },
  )

  scope.get(
    '/reports/sales-summary',
    {
      preValidation: storeGuard(scope, read),
      schema: {
        tags: ['Reports'],
        operationId: 'getSalesSummary',
        summary: 'Sales totals of a period, per day and per payment method',
        querystring: rangeQuerySchema,
        response: { 200: salesSummaryResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, read)
      if (!ctx) return reply
      return reply
        .status(200)
        .send(await getSalesSummary(ctx.organizationId, request.query))
    },
  )

  scope.get(
    '/reports/top-products',
    {
      preValidation: storeGuard(scope, read),
      schema: {
        tags: ['Reports'],
        operationId: 'getTopProducts',
        summary: 'Best selling products of a period',
        querystring: topProductsQuerySchema,
        response: { 200: topProductsResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, read)
      if (!ctx) return reply
      const { from, to, sortBy, limit } = request.query
      const { items } = await getProductSales(
        ctx.organizationId,
        { from, to },
        { sortBy, limit },
      )
      return reply.status(200).send({ items })
    },
  )

  scope.get(
    '/reports/product-profit',
    {
      preValidation: storeGuard(scope, read),
      schema: {
        tags: ['Reports'],
        operationId: 'getProductProfit',
        summary:
          'Quantity, revenue, cost, gross profit and margin per product in a period',
        querystring: productProfitQuerySchema,
        response: { 200: productProfitResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, read)
      if (!ctx) return reply
      const { from, to, sortBy, page, pageSize } = request.query
      const { skip, take } = pageMeta(page, pageSize)
      const result = await getProductSales(
        ctx.organizationId,
        { from, to },
        { sortBy, limit: take, offset: skip },
      )
      return reply.status(200).send({ ...result, page, pageSize })
    },
  )

  scope.get(
    '/reports/low-stock',
    {
      preValidation: storeGuard(scope, read),
      schema: {
        tags: ['Reports'],
        operationId: 'getLowStock',
        summary: 'Variants at or below their minimum stock',
        querystring: lowStockQuerySchema,
        response: { 200: lowStockResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, read)
      if (!ctx) return reply
      return reply
        .status(200)
        .send(await getLowStock(ctx.organizationId, request.query.limit))
    },
  )
})
