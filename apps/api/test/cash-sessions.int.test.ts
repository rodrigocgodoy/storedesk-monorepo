import { randomUUID } from 'node:crypto'
import { prisma } from '@repo/database'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { buildTestApp } from './helpers/build-app.js'
import { describeDb, resetDb } from './helpers/db.js'
import {
  as,
  createStore,
  installTestSession,
  type Json,
  type TestStore,
} from './helpers/store.js'

describeDb('cash sessions (integração)', () => {
  let app: FastifyInstance
  let a: TestStore
  let b: TestStore

  beforeAll(async () => {
    app = await buildTestApp()
    installTestSession(app)
  })
  afterAll(() => app.close())
  beforeEach(async () => {
    await resetDb()
    a = await createStore('A')
    b = await createStore('B')
  })

  const open = (who: TestStore['cashier'], openingFloatCents = 10_000) =>
    as(app, who).post('/cash-sessions', { openingFloatCents })

  it('opens with the float and creates the default register on first use', async () => {
    const res = await open(a.cashier)
    expect(res.statusCode).toBe(201)
    const body = res.json() as Json
    expect(body).toMatchObject({
      status: 'OPEN',
      registerCode: 'C1',
      openingFloatCents: 10_000,
    })
    // The operator view never carries the expected amount.
    expect(body).not.toHaveProperty('expectedCents')
    const movements = await prisma.cashMovements.findMany({
      where: { cashSessionId: body.id },
    })
    expect(movements).toMatchObject([
      { type: 'OPENING_FLOAT', amountCents: 10_000 },
    ])
  })

  it('a busy register tells any operator who holds it, and nothing else', async () => {
    await prisma.users.update({
      where: { id: a.manager.userId },
      data: { name: 'Gerente Ana' },
    })
    const held = (await open(a.manager)).json() as Json
    const busy = await open(a.cashier)
    expect(busy.statusCode).toBe(409)
    expect((busy.json() as Json).holder).toEqual({
      name: 'Gerente Ana',
      openedAt: held.openedAt,
      registerCode: 'C1',
    })
    expect(busy.json()).not.toHaveProperty('cashSessionId')
    expect(busy.body).not.toMatch(/Cents/)
    // Another store's register is its own: nothing leaks across.
    expect((await open(b.cashier)).statusCode).toBe(201)
  })

  it('owner or manager closes a forgotten session of another operator, audited', async () => {
    const forgotten = (await open(a.cashier)).json() as Json
    const res = await as(app, a.manager).post(
      `/cash-sessions/${forgotten.id}/close`,
      { countedCents: 10_000, notes: 'Esquecido aberto' },
    )
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({
      status: 'CLOSED',
      openedBy: { id: a.cashier.userId },
      closedBy: { id: a.manager.userId },
    })
    const log = await prisma.auditLogs.findFirstOrThrow({
      where: { action: 'cash_session.close' },
    })
    expect(log).toMatchObject({
      actorId: a.manager.userId,
      targetId: forgotten.id,
      metadata: expect.objectContaining({ openedById: a.cashier.userId }),
    })
    expect((await open(a.manager)).statusCode).toBe(201)
  })

  it('one open session per operator and per register; parallel opens give one winner', async () => {
    expect((await open(a.cashier)).statusCode).toBe(201)
    const again = await open(a.cashier)
    expect(again.statusCode).toBe(409)
    expect(again.json()).toMatchObject({ code: 'cash_session_already_open' })
    // Another operator on the same (only) register: busy.
    const busy = await open(a.manager)
    expect(busy.statusCode).toBe(409)
    expect(busy.json()).toMatchObject({ code: 'cash_register_busy' })

    // A second register lets the manager open in parallel with a double click.
    const r2 = (
      await as(app, a.owner).post('/registers', {
        name: 'Caixa 2',
        code: 'c2',
      })
    ).json() as Json
    expect(r2.code).toBe('C2')
    const results = await Promise.all([
      as(app, a.manager).post('/cash-sessions', {
        registerId: r2.id,
        openingFloatCents: 500,
      }),
      as(app, a.manager).post('/cash-sessions', {
        registerId: r2.id,
        openingFloatCents: 500,
      }),
    ])
    expect(results.map(r => r.statusCode).sort()).toEqual([201, 409])
    expect(
      await prisma.cashSessions.count({
        where: { organizationId: a.organizationId, status: 'OPEN' },
      }),
    ).toBe(2)
  })

  it('current session: mine, or 404', async () => {
    const none = await as(app, a.cashier).get('/cash-sessions/current')
    expect(none.statusCode).toBe(404)
    expect(none.json()).toMatchObject({ code: 'cash_session_none_open' })
    await open(a.cashier)
    const res = await as(app, a.cashier).get('/cash-sessions/current')
    expect(res.statusCode).toBe(200)
    expect(res.json()).not.toHaveProperty('expectedCents')
  })

  it('supply and withdrawal need a reason, are signed, and replay by clientRequestId', async () => {
    const session = (await open(a.cashier)).json() as Json
    const url = `/cash-sessions/${session.id}/movements`
    const noReason = await as(app, a.cashier).post(url, {
      type: 'WITHDRAWAL',
      amountCents: 100,
    })
    expect(noReason.statusCode).toBe(400)

    const clientRequestId = randomUUID()
    const first = await as(app, a.cashier).post(url, {
      type: 'WITHDRAWAL',
      amountCents: 2_500,
      reason: 'safe',
      clientRequestId,
    })
    expect(first.statusCode).toBe(201)
    expect((first.json() as Json).movement.amountCents).toBe(-2_500)
    const replay = await as(app, a.cashier).post(url, {
      type: 'WITHDRAWAL',
      amountCents: 2_500,
      reason: 'safe',
      clientRequestId,
    })
    expect(replay.statusCode).toBe(200)
    expect((replay.json() as Json).movement.id).toBe(
      (first.json() as Json).movement.id,
    )
    await as(app, a.cashier).post(url, {
      type: 'SUPPLY',
      amountCents: 1_000,
      reason: 'more change',
    })
    const total = await prisma.cashMovements.aggregate({
      where: { cashSessionId: session.id },
      _sum: { amountCents: true },
    })
    expect(total._sum.amountCents).toBe(10_000 - 2_500 + 1_000)
  })

  it('blind close: cashier gets no numbers, manager sees the difference', async () => {
    const session = (await open(a.cashier)).json() as Json
    await as(app, a.cashier).post(`/cash-sessions/${session.id}/movements`, {
      type: 'WITHDRAWAL',
      amountCents: 2_000,
      reason: 'safe',
    })
    // expected = 10000 - 2000 = 8000; the cashier counted 7500 (500 missing)
    const closed = await as(app, a.cashier).post(
      `/cash-sessions/${session.id}/close`,
      { countedCents: 7_500, countBreakdown: { '5000': 1, '500': 5 } },
    )
    expect(closed.statusCode).toBe(200)
    const body = closed.json() as Json
    expect(body.status).toBe('CLOSED')
    for (const hidden of ['expectedCents', 'differenceCents', 'countedCents']) {
      expect(body).not.toHaveProperty(hidden)
    }

    const row = await prisma.cashSessions.findUniqueOrThrow({
      where: { id: session.id },
    })
    expect(row).toMatchObject({
      countedCents: 7_500,
      expectedCents: 8_000,
      differenceCents: -500,
    })

    const detail = (
      await as(app, a.manager).get(`/cash-sessions/${session.id}`)
    ).json() as Json
    expect(detail).toMatchObject({
      expectedCents: 8_000,
      countedCents: 7_500,
      differenceCents: -500,
    })
    expect(detail.movements).toHaveLength(2)

    const list = (
      await as(app, a.manager).get('/cash-sessions?onlyDifferences=true')
    ).json() as Json
    expect(list.items).toHaveLength(1)
    expect(list.items[0].differenceCents).toBe(-500)

    // Immutable afterwards.
    const again = await as(app, a.cashier).post(
      `/cash-sessions/${session.id}/close`,
      { countedCents: 8_000 },
    )
    expect(again.statusCode).toBe(409)
    const late = await as(app, a.cashier).post(
      `/cash-sessions/${session.id}/movements`,
      { type: 'SUPPLY', amountCents: 1, reason: 'late' },
    )
    expect(late.statusCode).toBe(422)
  })

  it('a count per note that does not add up is refused', async () => {
    const session = (await open(a.cashier)).json() as Json
    const res = await as(app, a.cashier).post(
      `/cash-sessions/${session.id}/close`,
      { countedCents: 10_000, countBreakdown: { '5000': 1 } },
    )
    expect(res.statusCode).toBe(400)
    expect(res.json()).toMatchObject({ code: 'cash_count_breakdown_mismatch' })
  })

  it('roles and store isolation', async () => {
    const mine = (await open(a.cashier)).json() as Json
    // Cashier cannot review, list or read details; nor touch registers admin.
    expect((await as(app, a.cashier).get('/cash-sessions')).statusCode).toBe(
      403,
    )
    expect(
      (await as(app, a.cashier).get(`/cash-sessions/${mine.id}`)).statusCode,
    ).toBe(403)
    expect(
      (await as(app, a.cashier).post('/registers', { name: 'x', code: 'x' }))
        .statusCode,
    ).toBe(403)
    expect(
      (await as(app, a.manager).post('/registers', { name: 'x', code: 'x' }))
        .statusCode,
    ).toBe(403)
    expect((await as(app, a.cashier).get('/registers')).statusCode).toBe(200)

    // Another cashier of the same store does not see or close it.
    const other = await createOtherCashier(a)
    expect(
      (
        await as(app, other).post(`/cash-sessions/${mine.id}/close`, {
          countedCents: 0,
        })
      ).statusCode,
    ).toBe(404)
    // Another store: 404 for everything, including the owner's review routes.
    expect(
      (await as(app, b.owner).get(`/cash-sessions/${mine.id}`)).statusCode,
    ).toBe(404)
    expect(
      (
        await as(app, b.manager).post(`/cash-sessions/${mine.id}/close`, {
          countedCents: 0,
        })
      ).statusCode,
    ).toBe(404)
    expect(
      ((await as(app, b.owner).get('/cash-sessions')).json() as Json).total,
    ).toBe(0)
    // Anonymous
    const anon = await app.inject({ method: 'GET', url: '/cash-sessions' })
    expect(anon.statusCode).toBe(401)
  })

  async function createOtherCashier(store: TestStore) {
    const { createUser } = await import('./helpers/db.js')
    const user = await createUser()
    await prisma.member.create({
      data: {
        userId: user.id,
        organizationId: store.organizationId,
        role: 'cashier',
      },
    })
    return { userId: user.id, organizationId: store.organizationId }
  }
})
