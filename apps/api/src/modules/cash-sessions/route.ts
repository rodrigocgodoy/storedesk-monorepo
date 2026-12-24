import type { FastifyRequest } from 'fastify'
import { AUDIT_ACTIONS } from '@/modules/audit/actions.js'
import { requestMeta } from '@/modules/audit/request.js'
import { getSessionsGrossProfit } from '@/modules/reports/service.js'
import { DomainError } from '@/utils/domain-error.js'
import { tp } from '@/utils/fastify.js'
import { requireStore, type StoreContext, storeGuard } from '@/utils/store.js'
import {
  addMovementBodySchema,
  cashErrorSchema,
  closeSessionBodySchema,
  createRegisterBodySchema,
  listRegistersResponseSchema,
  listSessionsQuerySchema,
  listSessionsResponseSchema,
  movementResponseSchema,
  openSessionBodySchema,
  registerParamsSchema,
  registerSchema,
  sessionDetailSchema,
  sessionParamsSchema,
  sessionViewSchema,
  updateRegisterBodySchema,
} from './schemas.js'
import { canReview, type SessionWithRegister } from './service.js'

const errors = {
  400: cashErrorSchema,
  401: cashErrorSchema,
  403: cashErrorSchema,
  404: cashErrorSchema,
}

type Names = Map<string, string>
const nameOf = (names: Names, id: string) => ({ id, name: names.get(id) ?? '' })

function operatorView(s: SessionWithRegister) {
  return {
    id: s.id,
    registerId: s.registerId,
    registerCode: s.register.code,
    registerName: s.register.name,
    status: s.status,
    openedAt: s.openedAt.toISOString(),
    closedAt: s.closedAt?.toISOString() ?? null,
    openingFloatCents: s.openingFloatCents,
  }
}

function reviewView(
  s: SessionWithRegister,
  names: Names,
  profits: Map<string, number>,
  liveExpected?: number,
) {
  const expected = s.expectedCents ?? liveExpected ?? null
  return {
    ...operatorView(s),
    openedBy: nameOf(names, s.openedById),
    closedBy: s.closedById ? nameOf(names, s.closedById) : null,
    countedCents: s.countedCents,
    expectedCents: expected,
    differenceCents: s.differenceCents,
    countBreakdown: (s.countBreakdown as Record<string, number> | null) ?? null,
    closingNotes: s.closingNotes,
    grossProfitCents: profits.get(s.id) ?? 0,
  }
}

const movementView = (m: {
  id: string
  type: 'OPENING_FLOAT' | 'SALE' | 'REFUND' | 'WITHDRAWAL' | 'SUPPLY'
  amountCents: number
  reason: string | null
  userId: string
  saleId: string | null
  occurredAt: Date
}) => ({
  id: m.id,
  type: m.type,
  amountCents: m.amountCents,
  reason: m.reason,
  userId: m.userId,
  saleId: m.saleId,
  occurredAt: m.occurredAt.toISOString(),
})

/** Registers, cash sessions and cash movements (ADR 0006, ADR 0010). */
export const cashSessionsRoute = tp(async scope => {
  const { cashSessions, audit } = scope.services

  const trail = (
    request: FastifyRequest,
    ctx: StoreContext,
    action: string,
    targetType: 'cash_session' | 'register',
    targetId: string,
    metadata: Record<string, unknown>,
  ) =>
    audit.record({
      action,
      actorId: ctx.userId,
      organizationId: ctx.organizationId,
      targetType,
      targetId,
      metadata,
      ...requestMeta(request),
    })

  /** The shape the caller may see: operators never get the expected amount. */
  async function viewFor(ctx: StoreContext, s: SessionWithRegister) {
    if (!canReview(ctx)) return operatorView(s)
    const names = await cashSessions.names([s.openedById, s.closedById])
    const live =
      s.status === 'OPEN' ? await cashSessions.liveExpected(s.id) : undefined
    const profits = await getSessionsGrossProfit(ctx.organizationId, [s.id])
    return reviewView(s, names, profits, live)
  }

  // ── Registers ─────────────────────────────────────────────────────────────

  scope.get(
    '/registers',
    {
      preValidation: storeGuard(scope, { register: ['read'] }),
      schema: {
        tags: ['Cash'],
        operationId: 'listRegisters',
        summary: 'List the registers (cash drawers) of the store',
        response: { 200: listRegistersResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        register: ['read'],
      })
      if (!ctx) return reply
      const items = await cashSessions.listRegisters(ctx.organizationId)
      return reply.status(200).send({
        items: items.map(r => ({
          id: r.id,
          name: r.name,
          code: r.code,
          isActive: r.isActive,
        })),
      })
    },
  )

  scope.post(
    '/registers',
    {
      preValidation: storeGuard(scope, { register: ['manage'] }),
      schema: {
        tags: ['Cash'],
        operationId: 'createRegister',
        summary: 'Create a register (owner)',
        body: createRegisterBodySchema,
        response: { 201: registerSchema, ...errors, 409: cashErrorSchema },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        register: ['manage'],
      })
      if (!ctx) return reply
      const r = await cashSessions.createRegister(
        ctx.organizationId,
        request.body,
      )
      await trail(
        request,
        ctx,
        AUDIT_ACTIONS.registerCreate,
        'register',
        r.id,
        {
          name: r.name,
          code: r.code,
        },
      )
      return reply
        .status(201)
        .send({ id: r.id, name: r.name, code: r.code, isActive: r.isActive })
    },
  )

  scope.patch(
    '/registers/:registerId',
    {
      preValidation: storeGuard(scope, { register: ['manage'] }),
      schema: {
        tags: ['Cash'],
        operationId: 'updateRegister',
        summary: 'Rename or deactivate a register (owner)',
        params: registerParamsSchema,
        body: updateRegisterBodySchema,
        response: { 200: registerSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        register: ['manage'],
      })
      if (!ctx) return reply
      const r = await cashSessions.updateRegister(
        ctx.organizationId,
        request.params.registerId,
        request.body,
      )
      await trail(
        request,
        ctx,
        AUDIT_ACTIONS.registerUpdate,
        'register',
        r.id,
        {
          name: r.name,
          isActive: r.isActive,
        },
      )
      return reply
        .status(200)
        .send({ id: r.id, name: r.name, code: r.code, isActive: r.isActive })
    },
  )

  // ── Sessions ──────────────────────────────────────────────────────────────

  scope.post(
    '/cash-sessions',
    {
      preValidation: storeGuard(scope, { cashSession: ['open'] }),
      schema: {
        tags: ['Cash'],
        operationId: 'openCashSession',
        summary: 'Open a cash session with the counted opening float',
        body: openSessionBodySchema,
        response: { 201: sessionViewSchema, ...errors, 409: cashErrorSchema },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        cashSession: ['open'],
      })
      if (!ctx) return reply
      const session = await cashSessions.open(ctx, request.body)
      await trail(
        request,
        ctx,
        AUDIT_ACTIONS.cashSessionOpen,
        'cash_session',
        session.id,
        {
          name: session.register.name,
          openingFloatCents: session.openingFloatCents,
        },
      )
      return reply.status(201).send(await viewFor(ctx, session))
    },
  )

  scope.get(
    '/cash-sessions/current',
    {
      preValidation: storeGuard(scope, { cashSession: ['open'] }),
      schema: {
        tags: ['Cash'],
        operationId: 'getCurrentCashSession',
        summary:
          'My open cash session (404 `cash_session_none_open` when none)',
        response: { 200: sessionViewSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        cashSession: ['open'],
      })
      if (!ctx) return reply
      const session = await cashSessions.current(ctx)
      return reply.status(200).send(await viewFor(ctx, session))
    },
  )

  scope.post(
    '/cash-sessions/:sessionId/movements',
    {
      preValidation: storeGuard(scope, { cashSession: ['open'] }),
      schema: {
        tags: ['Cash'],
        operationId: 'addCashMovement',
        summary: 'Sangria (withdrawal) or suprimento (supply); idempotent',
        params: sessionParamsSchema,
        body: addMovementBodySchema,
        response: {
          200: movementResponseSchema,
          201: movementResponseSchema,
          ...errors,
          403: cashErrorSchema,
          409: cashErrorSchema,
          422: cashErrorSchema,
          429: cashErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        cashSession: ['open'],
      })
      if (!ctx) return reply
      const { sessionId } = request.params
      const { type, amountCents, reason } = request.body
      const record = (action: string, extra: Record<string, unknown> = {}) =>
        trail(request, ctx, action, 'cash_session', sessionId, {
          amountCents,
          reason,
          ...extra,
        })
      let result: Awaited<ReturnType<typeof cashSessions.addMovement>>
      try {
        result = await cashSessions.addMovement(ctx, sessionId, request.body)
      } catch (error) {
        // Refusals are kept too: retrying amounts would probe the drawer.
        if (
          error instanceof DomainError &&
          type === 'WITHDRAWAL' &&
          (error.data?.code === 'cash_withdrawal_above_drawer' ||
            String(error.data?.code).startsWith('approval_'))
        ) {
          await record(AUDIT_ACTIONS.cashWithdrawalRefused, {
            code: error.data?.code,
          })
        }
        throw error
      }
      const { movement, replayed } = result
      if (!replayed) {
        await record(
          type === 'WITHDRAWAL'
            ? AUDIT_ACTIONS.cashWithdrawal
            : AUDIT_ACTIONS.cashSupply,
          movement.approvedById ? { approvedById: movement.approvedById } : {},
        )
      }
      return reply
        .status(replayed ? 200 : 201)
        .send({ movement: movementView(movement) })
    },
  )

  scope.post(
    '/cash-sessions/:sessionId/close',
    {
      preValidation: storeGuard(scope, { cashSession: ['open'] }),
      schema: {
        tags: ['Cash'],
        operationId: 'closeCashSession',
        summary:
          'Close with a blind count; only owner and manager get the difference back',
        params: sessionParamsSchema,
        body: closeSessionBodySchema,
        response: { 200: sessionViewSchema, ...errors, 409: cashErrorSchema },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        cashSession: ['open'],
      })
      if (!ctx) return reply
      const session = await cashSessions.close(
        ctx,
        request.params.sessionId,
        request.body,
      )
      await trail(
        request,
        ctx,
        AUDIT_ACTIONS.cashSessionClose,
        'cash_session',
        session.id,
        {
          name: session.register.name,
          // Differs from the actor when a manager closes a forgotten shift.
          openedById: session.openedById,
          countedCents: session.countedCents,
          expectedCents: session.expectedCents,
          differenceCents: session.differenceCents,
        },
      )
      return reply.status(200).send(await viewFor(ctx, session))
    },
  )

  scope.get(
    '/cash-sessions',
    {
      preValidation: storeGuard(scope, { cashSession: ['review'] }),
      schema: {
        tags: ['Cash'],
        operationId: 'listCashSessions',
        summary: 'List open and closed sessions with their differences',
        querystring: listSessionsQuerySchema,
        response: { 200: listSessionsResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        cashSession: ['review'],
      })
      if (!ctx) return reply
      const { items, total } = await cashSessions.list(
        ctx.organizationId,
        request.query,
      )
      const names = await cashSessions.names(
        items.flatMap(s => [s.openedById, s.closedById]),
      )
      const profits = await getSessionsGrossProfit(
        ctx.organizationId,
        items.map(s => s.id),
      )
      const live = new Map(
        await Promise.all(
          items
            .filter(s => s.status === 'OPEN')
            .map(
              async s => [s.id, await cashSessions.liveExpected(s.id)] as const,
            ),
        ),
      )
      return reply.status(200).send({
        items: items.map(s => reviewView(s, names, profits, live.get(s.id))),
        total,
        page: request.query.page,
        pageSize: request.query.pageSize,
      })
    },
  )

  scope.get(
    '/cash-sessions/:sessionId',
    {
      preValidation: storeGuard(scope, { cashSession: ['review'] }),
      schema: {
        tags: ['Cash'],
        operationId: 'getCashSession',
        summary: 'One session with movements and totals by payment method',
        params: sessionParamsSchema,
        response: { 200: sessionDetailSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        cashSession: ['review'],
      })
      if (!ctx) return reply
      const { session, payments, salesCount, cancelledSalesCount } =
        await cashSessions.detail(ctx.organizationId, request.params.sessionId)
      const names = await cashSessions.names([
        session.openedById,
        session.closedById,
        ...session.movements.map(m => m.userId),
      ])
      const profits = await getSessionsGrossProfit(ctx.organizationId, [
        session.id,
      ])
      const live =
        session.status === 'OPEN'
          ? await cashSessions.liveExpected(session.id)
          : undefined
      return reply.status(200).send({
        ...reviewView(session, names, profits, live),
        movements: session.movements.map(m => ({
          ...movementView(m),
          userName: names.get(m.userId) ?? '',
        })),
        paymentsByMethod: payments.map(p => ({
          method: p.method,
          amountCents: p._sum.amountCents ?? 0,
          count: p._count._all,
        })),
        salesCount,
        cancelledSalesCount,
      })
    },
  )
})
