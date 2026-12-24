import { randomUUID } from 'node:crypto'
import { prisma } from '@repo/database'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { buildTestApp } from './helpers/build-app.js'
import { createUser, describeDb, resetDb } from './helpers/db.js'
import {
  as,
  createStore,
  installTestSession,
  type Json,
  type TestMember,
  type TestStore,
} from './helpers/store.js'

describeDb('sale review and counter controls (integração)', () => {
  let app: FastifyInstance
  let a: TestStore
  let b: TestStore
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
    b = await createStore('B')
    seq = 0
  })

  async function seedVariant(stockMilli = 10_000) {
    const organizationId = a.organizationId
    const product = await prisma.products.create({
      data: { organizationId, name: `Product ${++seq}`, unit: 'UNIT' },
    })
    const variant = await prisma.productVariants.create({
      data: {
        organizationId,
        productId: product.id,
        sku: `SKU-${seq}-${randomUUID().slice(0, 6)}`,
        priceCents: 1000,
        costCents: 400,
      },
    })
    await prisma.stockLevels.create({
      data: {
        organizationId,
        variantId: variant.id,
        quantityMilli: stockMilli,
      },
    })
    return variant
  }

  const openSession = async (who: TestMember, float = 10_000) =>
    (
      await as(app, who).post('/cash-sessions', { openingFloatCents: float })
    ).json() as Json

  /** One unit paid in cash, exact. */
  const saleBody = (
    variantId: string,
    over: Record<string, unknown> = {},
    { price = 1000, discount = 0 } = {},
  ) => ({
    clientRequestId: randomUUID(),
    code: `C1-${String(++seq).padStart(6, '0')}`,
    items: [
      {
        variantId,
        quantityMilli: 1000,
        unitPriceCents: price,
        discountCents: discount,
      },
    ],
    payments: [{ method: 'CASH', amountCents: price - discount }],
    ...over,
  })
  const offline = { origin: 'OFFLINE_SYNC' }

  const sell = async (who: TestMember, body: object) => {
    const res = await as(app, who).post('/sales', body)
    return { status: res.statusCode, body: res.json() as Json }
  }

  /** The sale as the manager sees it. */
  const seen = async (id: string) =>
    (await as(app, a.manager).get(`/sales/${id}`)).json() as Json

  const setPin = (who: TestMember, pin: string) =>
    as(app, who).put('/approval-pin', { pin })

  const auditActions = async () =>
    (
      await prisma.auditLogs.findMany({
        where: { organizationId: a.organizationId },
        orderBy: { createdAt: 'asc' },
      })
    ).map(l => l.action)

  // ── H1: what gets flagged ─────────────────────────────────────────────────

  it('a clean offline sale is not flagged', async () => {
    const v = await seedVariant()
    await openSession(a.cashier)
    const res = await sell(
      a.cashier,
      saleBody(v.id, offline, { discount: 100 }),
    )
    expect(res.status).toBe(201)
    expect(await seen(res.body.id)).toMatchObject({
      needsReview: false,
      reviewReasons: [],
    })
  })

  it('discount above the limit: flagged offline, refused online', async () => {
    const v = await seedVariant()
    await openSession(a.cashier)
    const online = await sell(a.cashier, saleBody(v.id, {}, { discount: 900 }))
    expect(online.status).toBe(403)
    const res = await sell(
      a.cashier,
      saleBody(v.id, offline, { discount: 900 }),
    )
    expect(res.status).toBe(201)
    expect(await seen(res.body.id)).toMatchObject({
      needsReview: true,
      reviewReasons: ['DISCOUNT_ABOVE_LIMIT'],
      discountApprovedById: null,
    })
  })

  it('offline discount: a right PIN or the shift owner approves; nothing else does', async () => {
    const v = await seedVariant()
    await setPin(a.manager, '4321')
    await openSession(a.cashier)
    const discounted = (extra: object = {}) =>
      saleBody(v.id, { ...offline, ...extra }, { discount: 500 })

    const pin = await sell(a.cashier, discounted({ approval: { pin: '4321' } }))
    expect(await seen(pin.body.id)).toMatchObject({
      reviewReasons: [],
      discountApprovedById: a.manager.userId,
    })
    const wrong = await sell(
      a.cashier,
      discounted({ approval: { pin: '0000' } }),
    )
    expect(wrong.status).toBe(201)
    expect(wrong.body.id).toBeDefined()
    expect((await seen(wrong.body.id)).needsReview).toBe(true)

    // the owner sends the cashier's queue: that approves nothing
    const session = await prisma.cashSessions.findFirstOrThrow()
    const relayed = await sell(
      a.owner,
      discounted({ cashSessionId: session.id }),
    )
    expect(relayed.status).toBe(201)
    expect(relayed.body).toMatchObject({
      needsReview: true,
      discountApprovedById: null,
    })

    await as(app, a.cashier).post(`/cash-sessions/${session.id}/close`, {
      countedCents: 10_000,
    })
    await openSession(a.owner)
    const own = await sell(a.owner, discounted())
    expect(own.body).toMatchObject({
      needsReview: false,
      discountApprovedById: a.owner.userId,
    })
  })

  it('price different from the catalog: flagged offline, refused online', async () => {
    const v = await seedVariant()
    await openSession(a.cashier)
    const online = await sell(a.cashier, saleBody(v.id, {}, { price: 1 }))
    expect(online.status).toBe(409)
    const res = await sell(a.cashier, saleBody(v.id, offline, { price: 1 }))
    expect((await seen(res.body.id)).reviewReasons).toEqual(['PRICE_MISMATCH'])
  })

  it('archived or inactive item: flagged offline, refused online', async () => {
    const v = await seedVariant()
    await openSession(a.cashier)
    for (const data of [{ archivedAt: new Date() }, { isActive: false }]) {
      await prisma.productVariants.update({
        where: { id: v.id },
        data: { archivedAt: null, isActive: true, ...data },
      })
      expect((await sell(a.cashier, saleBody(v.id))).status).toBe(409)
      const res = await sell(a.cashier, saleBody(v.id, offline))
      expect((await seen(res.body.id)).reviewReasons).toEqual([
        'ITEM_UNAVAILABLE',
      ])
    }
  })

  it('a sale time before the session opened or in the future is flagged', async () => {
    const v = await seedVariant()
    await openSession(a.cashier)
    const at = (ms: number) => new Date(Date.now() + ms).toISOString()
    const cases = [
      { occurredAt: '2020-01-01T10:00:00.000Z', flagged: true },
      { occurredAt: at(3_600_000), flagged: true },
      // within the tolerance for device clocks
      { occurredAt: at(-60_000), flagged: false },
    ]
    for (const { occurredAt, flagged } of cases) {
      const res = await sell(
        a.cashier,
        saleBody(v.id, { ...offline, occurredAt }),
      )
      expect(res.status).toBe(201)
      expect((await seen(res.body.id)).reviewReasons).toEqual(
        flagged ? ['OUTSIDE_SESSION_WINDOW'] : [],
      )
    }
  })

  it('offline stock conflict is flagged; an approved online override is not', async () => {
    const v = await seedVariant(0)
    await setPin(a.manager, '4321')
    await openSession(a.cashier)
    const refused = await sell(a.cashier, saleBody(v.id))
    expect(refused.status).toBe(409)
    const approved = await sell(
      a.cashier,
      saleBody(v.id, { stockOverride: true, approval: { pin: '4321' } }),
    )
    expect(approved.status).toBe(201)
    expect(await seen(approved.body.id)).toMatchObject({
      hasStockConflict: true,
      needsReview: false,
      stockOverrideById: a.manager.userId,
    })
    const res = await sell(a.cashier, saleBody(v.id, offline))
    expect(await seen(res.body.id)).toMatchObject({
      hasStockConflict: true,
      reviewReasons: ['STOCK_CONFLICT'],
    })
  })

  // ── H1: who sees and resolves ─────────────────────────────────────────────

  it('owner and manager list and review; the cashier neither sees nor resolves', async () => {
    const v = await seedVariant()
    await openSession(a.cashier)
    const clean = await sell(a.cashier, saleBody(v.id))
    const odd = await sell(a.cashier, saleBody(v.id, offline, { price: 1 }))
    const url = `/sales/${odd.body.id}/review`

    for (const key of ['needsReview', 'reviewReasons', 'reviewedById']) {
      expect(odd.body).not.toHaveProperty(key)
    }
    const mine = (await as(app, a.cashier).get('/sales')).json() as Json
    expect(mine.items[0]).not.toHaveProperty('needsReview')
    expect(
      (await as(app, a.cashier).get('/sales?needsReview=true')).statusCode,
    ).toBe(403)
    expect((await as(app, a.cashier).post(url)).statusCode).toBe(403)

    const ids = async (flag: boolean) =>
      (
        (
          await as(app, a.owner).get(`/sales?needsReview=${flag}`)
        ).json() as Json
      ).items.map((s: Json) => s.id)
    expect(await ids(true)).toEqual([odd.body.id])
    expect(await ids(false)).toEqual([clean.body.id])

    // another store cannot reach it
    expect((await as(app, b.owner).post(url)).statusCode).toBe(404)
    const other = (
      await as(app, b.owner).get('/sales?needsReview=true')
    ).json() as Json
    expect(other.items).toEqual([])

    const done = await as(app, a.manager).post(url, { note: 'Preço antigo' })
    expect(done.statusCode).toBe(200)
    expect(done.json()).toMatchObject({
      needsReview: false,
      reviewReasons: ['PRICE_MISMATCH'],
      reviewedById: a.manager.userId,
      reviewNote: 'Preço antigo',
    })
    expect((done.json() as Json).reviewedAt).toEqual(expect.any(String))
    expect((done.json() as Json).reviewedByName).toEqual(expect.any(String))
    expect(await ids(true)).toEqual([])

    const again = await as(app, a.owner).post(url)
    expect(again.statusCode).toBe(409)
    expect(again.json()).toMatchObject({ code: 'sale_already_reviewed' })
    const nothing = await as(app, a.owner).post(
      `/sales/${clean.body.id}/review`,
    )
    expect(nothing.statusCode).toBe(422)
    expect(nothing.json()).toMatchObject({ code: 'sale_nothing_to_review' })
    expect(await auditActions()).toContain('sale.review')
  })

  // ── M6: approver and audit trail ──────────────────────────────────────────

  it('a cancel approved by PIN returns who approved and is audited', async () => {
    const v = await seedVariant()
    await setPin(a.manager, '4321')
    await openSession(a.cashier)
    const sale = await sell(a.cashier, saleBody(v.id))
    const res = await as(app, a.cashier).post(`/sales/${sale.body.id}/cancel`, {
      reason: 'Cliente desistiu',
      approval: { pin: '4321' },
    })
    expect(res.statusCode).toBe(200)
    expect((await seen(sale.body.id)).cancelApprovedById).toBe(a.manager.userId)
    const log = await prisma.auditLogs.findFirstOrThrow({
      where: { action: 'sale.cancel' },
    })
    expect(log).toMatchObject({
      actorId: a.cashier.userId,
      targetId: sale.body.id,
      metadata: expect.objectContaining({ approvedById: a.manager.userId }),
    })
  })

  it('counter actions leave an audit trail without the PIN', async () => {
    await setPin(a.manager, '4321')
    const register = await as(app, a.owner).post('/registers', {
      name: 'Balcão 2',
      code: 'B2',
    })
    expect(register.statusCode).toBe(201)
    await as(app, a.owner).patch(`/registers/${(register.json() as Json).id}`, {
      name: 'Fundo',
    })
    const session = await openSession(a.cashier)
    const move = {
      type: 'SUPPLY',
      amountCents: 500,
      reason: 'Troco',
      clientRequestId: randomUUID(),
    }
    const movements = `/cash-sessions/${session.id}/movements`
    await as(app, a.cashier).post(movements, move)
    await as(app, a.cashier).post(movements, move) // replay: one row only
    await as(app, a.cashier).post(movements, {
      type: 'WITHDRAWAL',
      amountCents: 100,
      reason: 'Sangria',
    })
    await as(app, a.cashier).post(`/cash-sessions/${session.id}/close`, {
      countedCents: 10_400,
    })
    await as(app, a.manager).post('/products/quick', {
      name: 'Bala',
      priceCents: 50,
      barcode: '7891234567895',
    })
    expect(await auditActions()).toEqual([
      'approval_pin.set',
      'register.create',
      'register.update',
      'cash_session.open',
      'cash_movement.supply',
      'cash_movement.withdrawal',
      'cash_session.close',
      'product.quick_create',
    ])
    const logs = await prisma.auditLogs.findMany()
    expect(JSON.stringify(logs.map(l => l.metadata))).not.toContain('4321')
  })

  // ── L1: withdrawals ───────────────────────────────────────────────────────

  it('refuses a withdrawal above the drawer, also when two race', async () => {
    const session = await openSession(a.cashier, 1000)
    const url = `/cash-sessions/${session.id}/movements`
    const take = (amountCents: number, clientRequestId = randomUUID()) =>
      as(app, a.cashier).post(url, {
        type: 'WITHDRAWAL',
        amountCents,
        reason: 'Sangria',
        clientRequestId,
      })

    const over = await take(1001)
    expect(over.statusCode).toBe(422)
    expect(over.json()).toMatchObject({ code: 'cash_withdrawal_above_drawer' })
    expect(over.body).not.toContain('1000')
    expect(await auditActions()).toContain('cash_movement.withdrawal_refused')

    const race = await Promise.all([take(700), take(700)])
    expect(race.map(r => r.statusCode).sort()).toEqual([201, 422])

    // emptying the drawer is fine, and so is sending that request again
    const id = randomUUID()
    expect((await take(300, id)).statusCode).toBe(201)
    expect((await take(300, id)).statusCode).toBeLessThan(300)
  })

  // ── M9 and same-PIN rule ──────────────────────────────────────────────────

  const check = async (who: TestMember, pin: string) =>
    (await as(app, who).post('/approvals/check', { pin })).statusCode

  async function moreCashiers(n: number): Promise<TestMember[]> {
    const members: TestMember[] = []
    for (let i = 0; i < n; i++) {
      const user = await createUser()
      await prisma.member.create({
        data: {
          userId: user.id,
          organizationId: a.organizationId,
          role: 'cashier',
        },
      })
      members.push({ userId: user.id, organizationId: a.organizationId })
    }
    return members
  }

  it('a right PIN resets the requester count', async () => {
    await setPin(a.manager, '4321')
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < 4; i++) {
        expect(await check(a.cashier, '0000')).toBe(403)
      }
      expect(await check(a.cashier, '4321')).toBe(200)
    }
  })

  it('a locked store does not lock out a requester with no wrong attempt', async () => {
    await setPin(a.manager, '4321')
    const clerks = await moreCashiers(5)
    for (const clerk of clerks.slice(0, 4)) {
      for (let i = 0; i < 5; i++) await check(clerk, '0000')
    }
    // the per-requester lock stays
    expect(await check(clerks[0] as TestMember, '4321')).toBe(429)
    // no attempt of their own: not locked
    expect(await check(a.owner, '4321')).toBe(200)
    // two wrong attempts of their own, and the store lock applies to them
    expect(await check(clerks[4] as TestMember, '0000')).toBe(403)
    expect(await check(clerks[4] as TestMember, '0000')).toBe(403)
    expect(await check(clerks[4] as TestMember, '0000')).toBe(429)
    expect(await check(a.cashier, '4321')).toBe(200)
  }, 30_000)

  it('when owner and manager share a PIN, the owner approves', async () => {
    await setPin(a.manager, '4321')
    await setPin(a.owner, '4321')
    await prisma.users.update({
      where: { id: a.owner.userId },
      data: { name: 'Dona da loja' },
    })
    const res = await as(app, a.cashier).post('/approvals/check', {
      pin: '4321',
    })
    expect(res.json()).toMatchObject({ approverName: 'Dona da loja' })
  })

  // ── L10: quick product ────────────────────────────────────────────────────

  it('quick product with price 0 is refused', async () => {
    const res = await as(app, a.manager).post('/products/quick', {
      name: 'De graça',
      priceCents: 0,
      barcode: '7891234567895',
    })
    expect(res.statusCode).toBe(400)
    expect(await prisma.products.count()).toBe(0)
  })
})
