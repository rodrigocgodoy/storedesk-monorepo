import { randomUUID } from 'node:crypto'
import { prisma } from '@repo/database'
import { hashPassword } from 'better-auth/crypto'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { buildTestApp } from './helpers/build-app.js'
import { describeDb, resetDb } from './helpers/db.js'
import {
  as,
  createStore,
  installTestSession,
  type Json,
  type TestMember,
  type TestStore,
} from './helpers/store.js'

describeDb('server fixes of the fourth QA round (integration)', () => {
  let app: FastifyInstance
  let a: TestStore
  let seq = 0

  beforeAll(async () => {
    app = await buildTestApp()
    installTestSession(app)
  })
  afterAll(() => app.close())
  beforeEach(async () => {
    await resetDb()
    app.services.approvals.resetLimits()
    a = await createStore('A')
    seq = 0
  })

  const openSession = async (who: TestMember, float = 10_000) =>
    (
      await as(app, who).post('/cash-sessions', { openingFloatCents: float })
    ).json() as Json

  const setPin = (who: TestMember, pin: string, proof: object = {}) =>
    as(app, who).put('/approval-pin', { pin, ...proof })

  const move = async (
    who: TestMember,
    sessionId: string,
    amountCents: number,
    extra: object = {},
  ) => {
    const res = await as(app, who).post(
      `/cash-sessions/${sessionId}/movements`,
      { type: 'WITHDRAWAL', amountCents, reason: 'safe', ...extra },
    )
    return { status: res.statusCode, body: res.json() as Json }
  }

  async function quickProduct() {
    const res = await as(app, a.manager).post('/products/quick', {
      name: 'Gum',
      priceCents: 1000,
      barcode: '7891234567895',
    })
    return res.json() as Json
  }

  const saleBody = (variantId: string, units = 1) => ({
    clientRequestId: randomUUID(),
    code: `C1-${String(++seq).padStart(6, '0')}`,
    items: [
      {
        variantId,
        quantityMilli: units * 1000,
        unitPriceCents: 1000,
        discountCents: 0,
      },
    ],
    payments: [{ method: 'CASH', amountCents: units * 1000 }],
  })

  const sell = async (who: TestMember, body: object) => {
    const res = await as(app, who).post('/sales', body)
    return { status: res.statusCode, body: res.json() as Json }
  }

  // ── Blind count ───────────────────────────────────────────────────────────

  it('after 3 refused withdrawals the session needs a manager, whatever the amount', async () => {
    await setPin(a.manager, '4321')
    const session = await openSession(a.cashier)
    for (const amount of [90_000, 50_000, 10_001]) {
      const res = await move(a.cashier, session.id, amount)
      expect(res.status).toBe(422)
      expect(res.body.code).toBe('cash_withdrawal_above_drawer')
    }
    // Same answer below and above the drawer: nothing left to probe.
    for (const amount of [1, 90_000]) {
      const res = await move(a.cashier, session.id, amount)
      expect(res.status).toBe(403)
      expect(res.body).toMatchObject({
        code: 'approval_required',
        reason: 'withdrawal',
      })
    }
    const wrong = await move(a.cashier, session.id, 100, {
      approval: { pin: '9999' },
    })
    expect(wrong.status).toBe(403)
    expect(wrong.body.code).toBe('approval_invalid_pin')

    const key = randomUUID()
    const approved = await move(a.cashier, session.id, 100, {
      approval: { pin: '4321' },
      clientRequestId: key,
    })
    expect(approved.status).toBe(201)
    const stored = await prisma.cashMovements.findUniqueOrThrow({
      where: { id: approved.body.movement.id },
    })
    expect(stored.approvedById).toBe(a.manager.userId)
    // A retry of the recorded one needs nothing.
    const retry = await move(a.cashier, session.id, 100, {
      clientRequestId: key,
    })
    expect(retry.status).toBe(200)

    // Supplies and the manager's own withdrawals are not held back.
    const supply = await move(a.cashier, session.id, 100, { type: 'SUPPLY' })
    expect(supply.status).toBe(201)
    expect((await move(a.manager, session.id, 100)).status).toBe(201)

    const refused = await prisma.auditLogs.count({
      where: { action: 'cash_movement.withdrawal_refused' },
    })
    expect(refused).toBe(6)
  })

  it('parallel probes cannot pass the limit', async () => {
    const session = await openSession(a.cashier)
    const results = await Promise.all(
      Array.from({ length: 8 }, () => move(a.cashier, session.id, 90_000)),
    )
    expect(results.filter(r => r.status === 422)).toHaveLength(3)
    expect(results.filter(r => r.status === 403)).toHaveLength(5)
  })

  // ── Lows ──────────────────────────────────────────────────────────────────

  it('a replayed sale id is answered only to its cashier or a manager', async () => {
    const product = await quickProduct()
    await openSession(a.cashier)
    const body = saleBody(product.variants[0].id)
    expect((await sell(a.cashier, body)).status).toBe(201)

    const other = await createStore('Other')
    await prisma.member.create({
      data: {
        userId: other.cashier.userId,
        organizationId: a.organizationId,
        role: 'cashier',
      },
    })
    const intruder = {
      userId: other.cashier.userId,
      organizationId: a.organizationId,
    }
    const refused = await sell(intruder, body)
    expect(refused.status).toBe(409)
    expect(refused.body.code).toBe('sale_request_id_reused')
    expect(refused.body.items).toBeUndefined()
    expect((await sell(a.cashier, body)).status).toBe(200)
    expect((await sell(a.manager, body)).status).toBe(200)
  })

  it('changing the PIN needs the current PIN or the password', async () => {
    expect((await setPin(a.manager, '4321')).statusCode).toBe(200)
    const bare = await setPin(a.manager, '5555')
    expect(bare.statusCode).toBe(403)
    expect(bare.json().code).toBe('approval_pin_confirmation_required')
    const wrong = await setPin(a.manager, '5555', { currentPin: '0000' })
    expect(wrong.json().code).toBe('approval_pin_confirmation_invalid')
    expect(
      (await setPin(a.manager, '5555', { currentPin: '4321' })).statusCode,
    ).toBe(200)

    await prisma.accounts.create({
      data: {
        userId: a.manager.userId,
        accountId: a.manager.userId,
        providerId: 'credential',
        password: await hashPassword('correct horse battery'),
      },
    })
    expect(
      (await setPin(a.manager, '6666', { password: 'nope' })).statusCode,
    ).toBe(403)
    expect(
      (await setPin(a.manager, '6666', { password: 'correct horse battery' }))
        .statusCode,
    ).toBe(200)

    for (let i = 0; i < 5; i++) {
      await setPin(a.manager, '7777', { currentPin: '0000' })
    }
    expect(
      (await setPin(a.manager, '7777', { currentPin: '6666' })).statusCode,
    ).toBe(429)
  })

  it('a manager cannot review their own sale; the owner can', async () => {
    const product = await quickProduct()
    await openSession(a.manager)
    const own = await sell(a.manager, {
      ...saleBody(product.variants[0].id),
      origin: 'OFFLINE_SYNC',
      occurredAt: new Date(Date.now() - 3_600_000).toISOString(),
    })
    expect(own.status).toBe(201)
    const url = `/sales/${own.body.id}/review`
    const refused = await as(app, a.manager).post(url)
    expect(refused.statusCode).toBe(403)
    expect(refused.json().code).toBe('sale_review_own')
    expect((await as(app, a.owner).post(url)).statusCode).toBe(200)
  })

  it('audit targets of drawer and PIN rows are readable', async () => {
    await setPin(a.manager, '4321')
    const session = await openSession(a.cashier)
    await move(a.cashier, session.id, 100)
    const { entries } = (await as(app, a.owner).get('/audit')).json() as Json
    const label = (action: string) =>
      entries.find((e: Json) => e.action === action).targetLabel
    expect(label('cash_movement.withdrawal')).toMatch(/^C1 · /)
    const manager = await prisma.users.findUniqueOrThrow({
      where: { id: a.manager.userId },
    })
    expect(label('approval_pin.set')).toBe(manager.name)
  })

  it('a busy store does not lock an operator out for one typo', async () => {
    await setPin(a.manager, '4321')
    const check = (pin: string, requester: string) =>
      app.services.approvals
        .verify(a.organizationId, requester, pin)
        .then(() => 200)
        .catch((e: { statusCode?: number; status?: number }) => {
          return e.statusCode ?? e.status
        })
    for (let i = 0; i < 20; i++) await check('0000', randomUUID())
    const me = a.cashier.userId
    expect(await check('0000', me)).toBe(403)
    expect(await check('4321', me)).toBe(200)
    // Two wrong ones in a row are still held back.
    await check('0000', me)
    await check('0000', me)
    expect(await check('4321', me)).toBe(429)
  })

  it('financial categories are unique ignoring case, per kind', async () => {
    const create = (name: string, kind: string) =>
      as(app, a.owner).post('/financial-categories', { name, kind })
    expect((await create('Fretes', 'EXPENSE')).statusCode).toBe(201)
    expect((await create('FRETES', 'EXPENSE')).statusCode).toBe(409)
    expect((await create('FRETES', 'INCOME')).statusCode).toBe(201)
    expect((await create('aluguel', 'EXPENSE')).statusCode).toBe(409)
  })

  it('a quick product sells past zero until its stock is counted', async () => {
    const product = await quickProduct()
    const variantId = product.variants[0].id
    expect(product.variants[0].stockPending).toBe(true)
    await openSession(a.cashier)
    for (const units of [1, 3]) {
      const res = await sell(a.cashier, saleBody(variantId, units))
      expect(res.status).toBe(201)
      expect(res.body.hasStockConflict).toBe(false)
    }
    const found = await as(app, a.cashier).get('/barcodes/7891234567895')
    expect(found.json()).toMatchObject({
      stockPending: true,
      quantityMilli: -4000,
    })

    const counted = await as(app, a.manager).post('/stock/adjustments', {
      variantId,
      type: 'ADJUSTMENT',
      countedMilli: 1000,
      reason: 'first count',
    })
    expect(counted.statusCode).toBe(201)
    const after = await as(app, a.cashier).get('/barcodes/7891234567895')
    expect(after.json()).toMatchObject({ stockPending: false })
    const over = await sell(a.cashier, saleBody(variantId, 2))
    expect(over.status).toBe(409)
    expect(over.body.code).toBe('stock_insufficient')
  })

  it('the sales list carries the register code and the payment methods', async () => {
    const product = await quickProduct()
    await openSession(a.cashier)
    await sell(a.cashier, {
      ...saleBody(product.variants[0].id, 2),
      payments: [
        { method: 'CASH', amountCents: 1000 },
        { method: 'PIX', amountCents: 1000 },
      ],
    })
    const { items } = (await as(app, a.manager).get('/sales')).json() as Json
    expect(items[0].registerCode).toBe('C1')
    expect([...items[0].paymentMethods].sort()).toEqual(['CASH', 'PIX'])
  })

  it('cash flow opens with what was realized before the period', async () => {
    const product = await quickProduct()
    await openSession(a.cashier)
    await sell(a.cashier, {
      ...saleBody(product.variants[0].id),
      origin: 'OFFLINE_SYNC',
      occurredAt: '2025-01-10T12:00:00.000Z',
    })
    await sell(a.cashier, saleBody(product.variants[0].id, 2))
    const flow = async (from: string) =>
      (
        await as(app, a.owner).get(`/finance/cash-flow?from=${from}&to=${from}`)
      ).json() as Json
    const today = new Date().toISOString().slice(0, 10)
    // Long settled (first query), and the day before the period.
    expect((await flow('2025-06-01')).openingBalanceCents).toBe(1000)
    expect((await flow('2025-01-11')).openingBalanceCents).toBe(1000)
    expect((await flow('2025-01-10')).openingBalanceCents).toBe(0)
    expect((await flow('2030-01-01')).openingBalanceCents).toBe(3000)
    expect((await flow(today)).openingBalanceCents).toBeGreaterThanOrEqual(1000)
  })

  it('only the owner deletes a fee rule', async () => {
    const rule = (
      await as(app, a.owner).put('/card-fee-rules', {
        method: 'PIX',
        feeBasisPoints: 99,
        settlementDays: 0,
      })
    ).json() as Json
    const url = `/card-fee-rules/${rule.id}`
    expect((await as(app, a.manager).delete(url)).statusCode).toBe(403)
    const stranger = await createStore('B')
    expect((await as(app, stranger.owner).delete(url)).statusCode).toBe(404)
    expect((await as(app, a.owner).delete(url)).statusCode).toBe(204)
    expect((await as(app, a.owner).delete(url)).statusCode).toBe(404)
  })
})
