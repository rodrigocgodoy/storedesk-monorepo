import type { CardFeeRules, FinancialCategories } from '@repo/database'
import { z } from 'zod'
import { tp } from '@/utils/fastify.js'
import { requireStore, storeGuard } from '@/utils/store.js'
import { dayOf } from '@/utils/store-time.js'
import {
  cardFeeRuleParamsSchema,
  cardFeeRuleSchema,
  cashFlowQuerySchema,
  cashFlowResponseSchema,
  categoryParamsSchema,
  categorySchema,
  createCategoryBodySchema,
  createEntryBodySchema,
  entryParamsSchema,
  entrySchema,
  financeErrorSchema,
  listCardFeeRulesResponseSchema,
  listCategoriesQuerySchema,
  listCategoriesResponseSchema,
  listEntriesQuerySchema,
  listEntriesResponseSchema,
  profitAndLossQuerySchema,
  profitAndLossResponseSchema,
  settleEntryBodySchema,
  updateCategoryBodySchema,
  updateEntryBodySchema,
  upsertCardFeeRuleBodySchema,
} from './schemas.js'
import type { EntryRow } from './service.js'

const errors = {
  400: financeErrorSchema,
  401: financeErrorSchema,
  403: financeErrorSchema,
  404: financeErrorSchema,
}
const conflicts = {
  ...errors,
  409: financeErrorSchema,
  422: financeErrorSchema,
}

const read = { finance: ['read' as const] }
const manage = { finance: ['manage' as const] }
const manageFees = { cardFee: ['manage' as const] }

function entryView(e: EntryRow, today: string) {
  return {
    id: e.id,
    direction: e.direction,
    status: e.status,
    description: e.description,
    categoryId: e.categoryId,
    categoryName: e.category.name,
    supplierId: e.supplierId,
    supplierName: e.supplier?.name ?? null,
    amountCents: e.amountCents,
    dueDate: dayOf(e.dueDate),
    overdue: e.status === 'OPEN' && dayOf(e.dueDate) < today,
    paidAt: e.paidAt?.toISOString() ?? null,
    paidAmountCents: e.paidAmountCents,
    paymentMethod: e.paymentMethod,
    notes: e.notes,
    createdAt: e.createdAt.toISOString(),
    cancelledAt: e.cancelledAt?.toISOString() ?? null,
  }
}

const categoryView = (c: FinancialCategories) => ({
  id: c.id,
  name: c.name,
  kind: c.kind,
  systemKey: c.systemKey,
  archived: c.archivedAt !== null,
})

const ruleView = (r: CardFeeRules) => ({
  id: r.id,
  method: r.method,
  installmentsFrom: r.installmentsFrom,
  installmentsTo: r.installmentsTo,
  feeBasisPoints: r.feeBasisPoints,
  settlementDays: r.settlementDays,
})

export const financeRoute = tp(async scope => {
  const { finance } = scope.services

  // ── Entries ───────────────────────────────────────────────────────────────

  scope.get(
    '/financial-entries',
    {
      preValidation: storeGuard(scope, read),
      schema: {
        tags: ['Finance'],
        operationId: 'listFinancialEntries',
        summary: 'Accounts payable and receivable, by due date',
        querystring: listEntriesQuerySchema,
        response: { 200: listEntriesResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, read)
      if (!ctx) return reply
      const { items, total, amountCents, today } = await finance.listEntries(
        ctx.organizationId,
        request.query,
      )
      return reply.status(200).send({
        items: items.map(e => entryView(e, today)),
        total,
        amountCents,
        page: request.query.page,
        pageSize: request.query.pageSize,
      })
    },
  )

  scope.post(
    '/financial-entries',
    {
      preValidation: storeGuard(scope, manage),
      schema: {
        tags: ['Finance'],
        operationId: 'createFinancialEntry',
        summary: 'Create a payable or receivable',
        body: createEntryBodySchema,
        response: { 201: entrySchema, ...conflicts },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, manage)
      if (!ctx) return reply
      const entry = await finance.createEntry(
        ctx.organizationId,
        ctx.userId,
        request.body,
      )
      const today = await finance.today(ctx.organizationId)
      return reply.status(201).send(entryView(entry, today))
    },
  )

  scope.patch(
    '/financial-entries/:entryId',
    {
      preValidation: storeGuard(scope, manage),
      schema: {
        tags: ['Finance'],
        operationId: 'updateFinancialEntry',
        summary: 'Edit an open entry',
        params: entryParamsSchema,
        body: updateEntryBodySchema,
        response: { 200: entrySchema, ...conflicts },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, manage)
      if (!ctx) return reply
      const entry = await finance.updateEntry(
        ctx.organizationId,
        request.params.entryId,
        request.body,
      )
      const today = await finance.today(ctx.organizationId)
      return reply.status(200).send(entryView(entry, today))
    },
  )

  scope.post(
    '/financial-entries/:entryId/settle',
    {
      preValidation: storeGuard(scope, manage),
      schema: {
        tags: ['Finance'],
        operationId: 'settleFinancialEntry',
        summary: 'Mark an open entry as paid or received',
        params: entryParamsSchema,
        body: settleEntryBodySchema,
        response: { 200: entrySchema, ...conflicts },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, manage)
      if (!ctx) return reply
      const entry = await finance.settleEntry(
        ctx.organizationId,
        request.params.entryId,
        request.body,
      )
      const today = await finance.today(ctx.organizationId)
      return reply.status(200).send(entryView(entry, today))
    },
  )

  scope.post(
    '/financial-entries/:entryId/cancel',
    {
      preValidation: storeGuard(scope, manage),
      schema: {
        tags: ['Finance'],
        operationId: 'cancelFinancialEntry',
        summary: 'Cancel an entry; it stops counting anywhere',
        params: entryParamsSchema,
        response: { 200: entrySchema, ...conflicts },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, manage)
      if (!ctx) return reply
      const entry = await finance.cancelEntry(
        ctx.organizationId,
        request.params.entryId,
      )
      const today = await finance.today(ctx.organizationId)
      return reply.status(200).send(entryView(entry, today))
    },
  )

  // ── Categories ────────────────────────────────────────────────────────────

  scope.get(
    '/financial-categories',
    {
      preValidation: storeGuard(scope, read),
      schema: {
        tags: ['Finance'],
        operationId: 'listFinancialCategories',
        summary: 'Categories; the default ones are created on first use',
        querystring: listCategoriesQuerySchema,
        response: { 200: listCategoriesResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, read)
      if (!ctx) return reply
      const items = await finance.listCategories(
        ctx.organizationId,
        request.query,
      )
      return reply.status(200).send({ items: items.map(categoryView) })
    },
  )

  scope.post(
    '/financial-categories',
    {
      preValidation: storeGuard(scope, manage),
      schema: {
        tags: ['Finance'],
        operationId: 'createFinancialCategory',
        summary: 'Create a category',
        body: createCategoryBodySchema,
        response: { 201: categorySchema, ...conflicts },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, manage)
      if (!ctx) return reply
      const category = await finance.createCategory(
        ctx.organizationId,
        request.body,
      )
      return reply.status(201).send(categoryView(category))
    },
  )

  scope.patch(
    '/financial-categories/:categoryId',
    {
      preValidation: storeGuard(scope, manage),
      schema: {
        tags: ['Finance'],
        operationId: 'updateFinancialCategory',
        summary: 'Rename or archive a category',
        params: categoryParamsSchema,
        body: updateCategoryBodySchema,
        response: { 200: categorySchema, ...conflicts },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, manage)
      if (!ctx) return reply
      const category = await finance.updateCategory(
        ctx.organizationId,
        request.params.categoryId,
        request.body,
      )
      return reply.status(200).send(categoryView(category))
    },
  )

  // ── Card fees ─────────────────────────────────────────────────────────────

  scope.get(
    '/card-fee-rules',
    {
      preValidation: storeGuard(scope, read),
      schema: {
        tags: ['Finance'],
        operationId: 'listCardFeeRules',
        summary: 'Fee and settlement time per payment method',
        response: { 200: listCardFeeRulesResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, read)
      if (!ctx) return reply
      const items = await finance.listCardFeeRules(ctx.organizationId)
      return reply.status(200).send({ items: items.map(ruleView) })
    },
  )

  scope.put(
    '/card-fee-rules',
    {
      preValidation: storeGuard(scope, manageFees),
      schema: {
        tags: ['Finance'],
        operationId: 'upsertCardFeeRule',
        summary: 'Create or replace a fee rule (owner only)',
        body: upsertCardFeeRuleBodySchema,
        response: { 200: cardFeeRuleSchema, ...conflicts },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, manageFees)
      if (!ctx) return reply
      const rule = await finance.upsertCardFeeRule(
        ctx.organizationId,
        request.body,
      )
      return reply.status(200).send(ruleView(rule))
    },
  )

  scope.delete(
    '/card-fee-rules/:ruleId',
    {
      preValidation: storeGuard(scope, manageFees),
      schema: {
        tags: ['Finance'],
        operationId: 'deleteCardFeeRule',
        summary: 'Delete a fee rule (owner only); past sales keep their fee',
        params: cardFeeRuleParamsSchema,
        response: { 204: z.null(), ...conflicts, 404: conflicts[409] },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, manageFees)
      if (!ctx) return reply
      await finance.deleteCardFeeRule(ctx.organizationId, request.params.ruleId)
      return reply.status(204).send(null)
    },
  )

  // ── Cash flow and profit and loss ─────────────────────────────────────────

  scope.get(
    '/finance/cash-flow',
    {
      preValidation: storeGuard(scope, read),
      schema: {
        tags: ['Finance'],
        operationId: 'getCashFlow',
        summary: 'Forecast and realized money in and out, per day',
        querystring: cashFlowQuerySchema,
        response: { 200: cashFlowResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, read)
      if (!ctx) return reply
      const { from, to } = request.query
      return reply
        .status(200)
        .send(await finance.cashFlow(ctx.organizationId, from, to))
    },
  )

  scope.get(
    '/finance/profit-and-loss',
    {
      preValidation: storeGuard(scope, read),
      schema: {
        tags: ['Finance'],
        operationId: 'getProfitAndLoss',
        summary:
          'Revenue, cost of goods, margin, expenses and result of a month',
        querystring: profitAndLossQuerySchema,
        response: { 200: profitAndLossResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, read)
      if (!ctx) return reply
      return reply
        .status(200)
        .send(
          await finance.profitAndLoss(ctx.organizationId, request.query.month),
        )
    },
  )
})
