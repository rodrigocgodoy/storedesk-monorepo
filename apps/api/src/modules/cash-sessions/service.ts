import type { CashSessions, Registers } from '@repo/database'
import { Prisma, prisma } from '@repo/database'
import type { ApprovalService } from '@/modules/approvals/service.js'
import { DomainError, notFound } from '@/utils/domain-error.js'
import { pageMeta } from '@/utils/pagination.js'
import { roleCan, type StoreContext } from '@/utils/store.js'

type Tx = Prisma.TransactionClient

/** Refusals after which a session's withdrawals need a manager (ADR 0010). */
const MAX_REFUSED_WITHDRAWALS = 3

const DEFAULT_REGISTER = { code: 'C1', name: 'Caixa 1' }

/** Can this caller see expected cash and differences? (owner and manager) */
export const canReview = (ctx: StoreContext) =>
  roleCan(ctx.role, { cashSession: ['review'] })

export type SessionWithRegister = CashSessions & { register: Registers }

/**
 * Locks the session row for the rest of the transaction and returns it.
 * `share` is for writers that only need the session to stay OPEN (sales, cash
 * movements); `FOR UPDATE` is for closing, which waits for them to finish so
 * the expected amount never misses a sale that committed a moment later.
 */
export async function lockSession(
  tx: Tx,
  organizationId: string,
  sessionId: string,
  mode: 'share' | 'update',
): Promise<CashSessions> {
  const rows = await tx.$queryRaw<{ id: string }[]>(
    mode === 'share'
      ? Prisma.sql`SELECT "id" FROM "cash_sessions" WHERE "id" = ${sessionId}::uuid AND "organizationId" = ${organizationId}::uuid FOR SHARE`
      : Prisma.sql`SELECT "id" FROM "cash_sessions" WHERE "id" = ${sessionId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`,
  )
  if (rows.length === 0) throw notFound('cashSession:notFound')
  return tx.cashSessions.findUniqueOrThrow({ where: { id: sessionId } })
}

/** Cash sessions and registers of one store (ADR 0006, ADR 0010). */
export class CashSessionService {
  constructor(private readonly approvals: ApprovalService) {}

  // ── Registers ─────────────────────────────────────────────────────────────

  listRegisters(organizationId: string): Promise<Registers[]> {
    return prisma.registers.findMany({
      where: { organizationId },
      orderBy: { code: 'asc' },
    })
  }

  async createRegister(
    organizationId: string,
    input: { name: string; code: string },
  ): Promise<Registers> {
    try {
      return await prisma.registers.create({
        data: { organizationId, ...input },
      })
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new DomainError(409, 'cashSession:registerCodeTaken')
      }
      throw error
    }
  }

  async updateRegister(
    organizationId: string,
    registerId: string,
    input: { name?: string; isActive?: boolean },
  ): Promise<Registers> {
    const { count } = await prisma.registers.updateMany({
      where: { id: registerId, organizationId },
      data: input,
    })
    if (count === 0) throw notFound('cashSession:registerNotFound')
    return prisma.registers.findUniqueOrThrow({ where: { id: registerId } })
  }

  private async resolveRegister(
    organizationId: string,
    registerId?: string,
  ): Promise<Registers> {
    if (registerId) {
      const found = await prisma.registers.findFirst({
        where: { id: registerId, organizationId },
      })
      if (!found) throw notFound('cashSession:registerNotFound')
      if (!found.isActive) {
        throw new DomainError(409, 'cashSession:registerInactive')
      }
      return found
    }
    const first = await prisma.registers.findFirst({
      where: { organizationId, isActive: true },
      orderBy: { code: 'asc' },
    })
    if (first) return first
    // A store with no register yet works out of the box with "C1".
    return prisma.registers.upsert({
      where: {
        organizationId_code: { organizationId, code: DEFAULT_REGISTER.code },
      },
      create: { organizationId, ...DEFAULT_REGISTER },
      update: {},
    })
  }

  // ── Sessions ──────────────────────────────────────────────────────────────

  /**
   * Opens a shift. One OPEN session per operator per store AND one per register
   * (two partial unique indexes); the loser of a race gets the same 409 as
   * someone who simply asked twice.
   */
  async open(
    ctx: StoreContext,
    input: { registerId?: string; openingFloatCents: number },
  ): Promise<SessionWithRegister> {
    const register = await this.resolveRegister(
      ctx.organizationId,
      input.registerId,
    )
    try {
      return await prisma.$transaction(async tx => {
        const session = await tx.cashSessions.create({
          data: {
            organizationId: ctx.organizationId,
            registerId: register.id,
            openedById: ctx.userId,
            openingFloatCents: input.openingFloatCents,
          },
        })
        await tx.cashMovements.create({
          data: {
            organizationId: ctx.organizationId,
            cashSessionId: session.id,
            type: 'OPENING_FLOAT',
            amountCents: input.openingFloatCents,
            userId: ctx.userId,
          },
        })
        return { ...session, register }
      })
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const mine = await prisma.cashSessions.findFirst({
          where: {
            organizationId: ctx.organizationId,
            openedById: ctx.userId,
            status: 'OPEN',
          },
          select: { id: true },
        })
        if (mine) {
          throw new DomainError(409, 'cashSession:alreadyOpen', {
            code: 'cash_session_already_open',
            cashSessionId: mine.id,
          })
        }
        throw new DomainError(409, 'cashSession:registerBusy', {
          code: 'cash_register_busy',
          holder: await this.holderOf(ctx.organizationId, register),
        })
      }
      throw error
    }
  }

  /**
   * Who is holding a busy register, for any operator: name and opening time
   * only, never amounts. Undefined if the session was closed in the meantime.
   */
  private async holderOf(organizationId: string, register: Registers) {
    const session = await prisma.cashSessions.findFirst({
      where: { organizationId, registerId: register.id, status: 'OPEN' },
      select: { openedById: true, openedAt: true },
    })
    if (!session) return undefined
    const names = await this.names([session.openedById])
    return {
      name: names.get(session.openedById) ?? '',
      openedAt: session.openedAt.toISOString(),
      registerCode: register.code,
    }
  }

  /** The caller's open session, or 404. */
  async current(ctx: StoreContext): Promise<SessionWithRegister> {
    const session = await prisma.cashSessions.findFirst({
      where: {
        organizationId: ctx.organizationId,
        openedById: ctx.userId,
        status: 'OPEN',
      },
      include: { register: true },
    })
    if (!session) {
      throw new DomainError(404, 'cashSession:noneOpen', {
        code: 'cash_session_none_open',
      })
    }
    return session
  }

  /** A session the caller may work on: theirs, or any for owner and manager. */
  private async findForWork(
    ctx: StoreContext,
    sessionId: string,
  ): Promise<SessionWithRegister> {
    const session = await prisma.cashSessions.findFirst({
      where: { id: sessionId, organizationId: ctx.organizationId },
      include: { register: true },
    })
    // Another cashier's session looks the same as a missing one.
    if (!session || (!canReview(ctx) && session.openedById !== ctx.userId)) {
      throw notFound('cashSession:notFound')
    }
    return session
  }

  async addMovement(
    ctx: StoreContext,
    sessionId: string,
    input: {
      type: 'WITHDRAWAL' | 'SUPPLY'
      amountCents: number
      reason: string
      clientRequestId?: string
      approval?: { pin: string }
    },
  ) {
    const current = await this.findForWork(ctx, sessionId)
    const find = () =>
      input.clientRequestId
        ? prisma.cashMovements.findUnique({
            where: {
              organizationId_clientRequestId: {
                organizationId: ctx.organizationId,
                clientRequestId: input.clientRequestId,
              },
            },
          })
        : Promise.resolve(null)

    const replay = await find()
    if (replay) {
      if (replay.cashSessionId !== sessionId) {
        throw new DomainError(409, 'cashSession:requestIdReused')
      }
      return { movement: replay, replayed: true }
    }
    // Checked before the transaction: scrypt is CPU work.
    const approvedById =
      input.type === 'WITHDRAWAL' &&
      current.status === 'OPEN' &&
      current.refusedWithdrawalCount >= MAX_REFUSED_WITHDRAWALS
        ? (await this.approvals.resolve(ctx, input.approval?.pin, 'withdrawal'))
            .approverId
        : null
    try {
      const movement = await prisma.$transaction(async tx => {
        // A withdrawal takes the session alone, so two of them cannot both
        // spend the same money.
        const session = await lockSession(
          tx,
          ctx.organizationId,
          sessionId,
          input.type === 'WITHDRAWAL' ? 'update' : 'share',
        )
        if (session.status !== 'OPEN') {
          throw new DomainError(422, 'cashSession:closed', {
            code: 'cash_session_closed',
          })
        }
        if (input.type === 'WITHDRAWAL') {
          // A parallel copy of this request may have committed while we waited.
          const done = input.clientRequestId
            ? await tx.cashMovements.findUnique({
                where: {
                  organizationId_clientRequestId: {
                    organizationId: ctx.organizationId,
                    clientRequestId: input.clientRequestId,
                  },
                },
              })
            : null
          if (!done) {
            // The count may have reached the limit while we waited for the lock.
            if (
              session.refusedWithdrawalCount >= MAX_REFUSED_WITHDRAWALS &&
              !approvedById
            ) {
              await this.approvals.resolve(ctx, undefined, 'withdrawal')
            }
            const drawer = await tx.cashMovements.aggregate({
              where: { cashSessionId: sessionId },
              _sum: { amountCents: true },
            })
            if (input.amountCents > (drawer._sum.amountCents ?? 0)) {
              // Returned, not thrown: the count must survive the refusal.
              await tx.cashSessions.update({
                where: { id: sessionId },
                data: { refusedWithdrawalCount: { increment: 1 } },
              })
              return null
            }
          }
        }
        return tx.cashMovements.create({
          data: {
            organizationId: ctx.organizationId,
            cashSessionId: sessionId,
            type: input.type,
            amountCents:
              input.type === 'WITHDRAWAL'
                ? -input.amountCents
                : input.amountCents,
            reason: input.reason,
            userId: ctx.userId,
            approvedById,
            clientRequestId: input.clientRequestId,
          },
        })
      })
      // No amount in the error: the cashier must not learn the expected.
      if (!movement) {
        throw new DomainError(422, 'cashSession:withdrawalAboveDrawer', {
          code: 'cash_withdrawal_above_drawer',
        })
      }
      return { movement, replayed: false }
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const again = await find()
        if (again && again.cashSessionId === sessionId) {
          return { movement: again, replayed: true }
        }
        throw new DomainError(409, 'cashSession:requestIdReused')
      }
      throw error
    }
  }

  /**
   * Blind close (ADR 0006). The operator sends the counted amount; the server
   * freezes the expected amount and the difference. Whether the caller may SEE
   * them is the route's decision (`canReview`).
   */
  async close(
    ctx: StoreContext,
    sessionId: string,
    input: {
      countedCents: number
      countBreakdown?: Record<string, number>
      notes?: string
    },
  ): Promise<SessionWithRegister> {
    await this.findForWork(ctx, sessionId)
    if (input.countBreakdown) {
      const sum = Object.entries(input.countBreakdown).reduce(
        (total, [face, count]) => total + Number(face) * count,
        0,
      )
      if (sum !== input.countedCents) {
        throw new DomainError(400, 'cashSession:breakdownMismatch', {
          code: 'cash_count_breakdown_mismatch',
        })
      }
    }
    return prisma.$transaction(async tx => {
      const session = await lockSession(
        tx,
        ctx.organizationId,
        sessionId,
        'update',
      )
      if (session.status !== 'OPEN') {
        throw new DomainError(409, 'cashSession:alreadyClosed', {
          code: 'cash_session_already_closed',
        })
      }
      const sum = await tx.cashMovements.aggregate({
        where: { cashSessionId: sessionId },
        _sum: { amountCents: true },
      })
      const expectedCents = sum._sum.amountCents ?? 0
      const updated = await tx.cashSessions.update({
        where: { id: sessionId },
        data: {
          status: 'CLOSED',
          closedAt: new Date(),
          closedById: ctx.userId,
          countedCents: input.countedCents,
          countBreakdown: input.countBreakdown ?? Prisma.JsonNull,
          expectedCents,
          differenceCents: input.countedCents - expectedCents,
          closingNotes: input.notes ?? null,
        },
        include: { register: true },
      })
      return updated
    })
  }

  /** Expected cash right now: the signed sum of every movement. */
  async liveExpected(sessionId: string): Promise<number> {
    const sum = await prisma.cashMovements.aggregate({
      where: { cashSessionId: sessionId },
      _sum: { amountCents: true },
    })
    return sum._sum.amountCents ?? 0
  }

  async list(
    organizationId: string,
    query: {
      status?: 'OPEN' | 'CLOSED'
      operatorId?: string
      registerId?: string
      from?: string
      to?: string
      onlyDifferences?: 'true' | 'false'
      page: number
      pageSize: number
    },
  ) {
    const where: Prisma.CashSessionsWhereInput = {
      organizationId,
      status: query.status,
      openedById: query.operatorId,
      registerId: query.registerId,
      openedAt: {
        gte: query.from ? new Date(query.from) : undefined,
        lt: query.to ? new Date(query.to) : undefined,
      },
      ...(query.onlyDifferences === 'true'
        ? {
            AND: [
              { differenceCents: { not: null } },
              { NOT: { differenceCents: 0 } },
            ],
          }
        : {}),
    }
    const [items, total] = await Promise.all([
      prisma.cashSessions.findMany({
        where,
        include: { register: true },
        orderBy: { openedAt: 'desc' },
        ...pageMeta(query.page, query.pageSize),
      }),
      prisma.cashSessions.count({ where }),
    ])
    return { items, total }
  }

  async detail(organizationId: string, sessionId: string) {
    const session = await prisma.cashSessions.findFirst({
      where: { id: sessionId, organizationId },
      include: {
        register: true,
        movements: { orderBy: { occurredAt: 'asc' } },
      },
    })
    if (!session) throw notFound('cashSession:notFound')
    const payments = await prisma.salePayments.groupBy({
      by: ['method'],
      where: {
        organizationId,
        sale: { cashSessionId: sessionId, status: 'COMPLETED' },
      },
      _sum: { amountCents: true },
      _count: { _all: true },
    })
    const [salesCount, cancelledSalesCount] = await Promise.all([
      prisma.sales.count({
        where: { cashSessionId: sessionId, status: 'COMPLETED' },
      }),
      prisma.sales.count({
        where: { cashSessionId: sessionId, status: 'CANCELLED' },
      }),
    ])
    return { session, payments, salesCount, cancelledSalesCount }
  }

  /** User names for a set of ids (names only; never e-mail). */
  async names(ids: (string | null)[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter((v): v is string => v !== null))]
    const users = await prisma.users.findMany({
      where: { id: { in: unique } },
      select: { id: true, name: true },
    })
    return new Map(users.map(u => [u.id, u.name]))
  }
}
