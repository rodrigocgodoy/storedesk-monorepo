import { randomUUID } from 'node:crypto'
import { prisma } from '@repo/database'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { decrementStock } from '../src/modules/stock/ledger.js'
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

describeDb('sales API (integração)', () => {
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

  async function seedVariant(
    organizationId: string,
    opts: {
      stockMilli?: number
      priceCents?: number
      unit?: 'UNIT' | 'KG'
      costCents?: number
    } = {},
  ) {
    const product = await prisma.products.create({
      data: {
        organizationId,
        name: `Product ${++seq}`,
        unit: opts.unit ?? 'UNIT',
      },
    })
    const variant = await prisma.productVariants.create({
      data: {
        organizationId,
        productId: product.id,
        sku: `SKU-${seq}-${randomUUID().slice(0, 6)}`,
        priceCents: opts.priceCents ?? 1000,
        costCents: opts.costCents ?? 400,
      },
    })
    await prisma.stockLevels.create({
      data: {
        organizationId,
        variantId: variant.id,
        quantityMilli: opts.stockMilli ?? 10_000,
      },
    })
    return variant
  }

  const openSession = async (who: TestMember, float = 10_000) =>
    (
      await as(app, who).post('/cash-sessions', { openingFloatCents: float })
    ).json() as Json

  const stockOf = async (variantId: string) =>
    (await prisma.stockLevels.findUniqueOrThrow({ where: { variantId } }))
      .quantityMilli

  /** A one-line sale paid in cash, exact. Override anything with `over`. */
  const saleBody = (
    variantId: string,
    over: Record<string, unknown> = {},
    price = 1000,
    qty = 1000,
  ) => ({
    clientRequestId: randomUUID(),
    code: `C1-${String(++seq).padStart(6, '0')}`,
    items: [{ variantId, quantityMilli: qty, unitPriceCents: price }],
    payments: [
      { method: 'CASH', amountCents: Math.round((price * qty) / 1000) },
    ],
    ...over,
  })

  const sell = (who: TestMember, body: object) =>
    as(app, who).post('/sales', body)

  async function setPin(manager: TestMember, pin = '4321') {
    expect(
      (await as(app, manager).put('/approval-pin', { pin })).statusCode,
    ).toBe(200)
  }

  async function otherCashier(store: TestStore): Promise<TestMember> {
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

  // ── Money and payments ────────────────────────────────────────────────────

  it('split payment with change: totals, cash movement and stock movement', async () => {
    const v = await seedVariant(a.organizationId, {
      stockMilli: 5000,
      priceCents: 1990,
    })
    const session = await openSession(a.cashier)
    const res = await sell(
      a.cashier,
      saleBody(v.id, {
        items: [{ variantId: v.id, quantityMilli: 2000, unitPriceCents: 1990 }],
        payments: [
          { method: 'PIX', amountCents: 1000 },
          { method: 'CASH', amountCents: 2980, tenderedCents: 3000 },
        ],
      }),
    )
    expect(res.statusCode).toBe(201)
    const sale = res.json() as Json
    expect(sale).toMatchObject({
      status: 'COMPLETED',
      subtotalCents: 3980,
      totalCents: 3980,
      changeCents: 20,
      cashSessionId: session.id,
      hasStockConflict: false,
    })
    expect(sale.payments).toHaveLength(2)
    expect(await stockOf(v.id)).toBe(3000)
    const moves = await prisma.stockMovements.findMany({
      where: { variantId: v.id, type: 'SALE' },
    })
    expect(moves).toMatchObject([
      { quantityMilli: -2000, saleItemId: sale.items[0].id },
    ])
    // Drawer: float + cash net of change. Pix is not in the drawer.
    const manager = await as(app, a.manager).get(`/cash-sessions/${session.id}`)
    expect((manager.json() as Json).expectedCents).toBe(10_000 + 2980)
    expect((manager.json() as Json).paymentsByMethod).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ method: 'PIX', amountCents: 1000 }),
        expect.objectContaining({ method: 'CASH', amountCents: 2980 }),
      ]),
    )
  })

  it('weighed item rounds half-up and rejects fractions of a unit', async () => {
    const kg = await seedVariant(a.organizationId, {
      unit: 'KG',
      stockMilli: 10_000,
      priceCents: 3990,
    })
    const unit = await seedVariant(a.organizationId)
    await openSession(a.cashier)
    const ok = await sell(a.cashier, saleBody(kg.id, {}, 3990, 347))
    expect(ok.statusCode).toBe(201)
    expect((ok.json() as Json).totalCents).toBe(1385)
    const bad = await sell(a.cashier, saleBody(unit.id, {}, 1000, 1500))
    expect(bad.statusCode).toBe(400)
  })

  it('payments that miss the total by a cent are refused and nothing is written', async () => {
    const v = await seedVariant(a.organizationId)
    await openSession(a.cashier)
    const res = await sell(
      a.cashier,
      saleBody(v.id, { payments: [{ method: 'PIX', amountCents: 999 }] }),
    )
    expect(res.statusCode).toBe(422)
    expect(res.json()).toMatchObject({
      code: 'sale_payment_mismatch',
      totalCents: 1000,
      paidCents: 999,
    })
    expect(await prisma.sales.count()).toBe(0)
    expect(await stockOf(v.id)).toBe(10_000)
  })

  it('sale discount is spread over the lines and sums exactly', async () => {
    const v = await seedVariant(a.organizationId, { priceCents: 333 })
    await openSession(a.manager)
    const res = await sell(
      a.manager,
      saleBody(v.id, {
        items: [
          { variantId: v.id, quantityMilli: 1000, unitPriceCents: 333 },
          { variantId: v.id, quantityMilli: 1000, unitPriceCents: 333 },
          { variantId: v.id, quantityMilli: 1000, unitPriceCents: 333 },
        ],
        orderDiscountCents: 100,
        payments: [{ method: 'CASH', amountCents: 899 }],
      }),
    )
    expect(res.statusCode).toBe(201)
    const sale = res.json() as Json
    expect(sale.items.map((i: Json) => i.orderDiscountShareCents)).toEqual([
      34, 33, 33,
    ])
    expect(sale.items.reduce((t: number, i: Json) => t + i.totalCents, 0)).toBe(
      899,
    )
  })

  it('card fee comes from the store rules; cashier does not see fee or cost', async () => {
    const v = await seedVariant(a.organizationId, {
      priceCents: 10_000,
      costCents: 6000,
    })
    await prisma.cardFeeRules.create({
      data: {
        organizationId: a.organizationId,
        method: 'CREDIT_CARD',
        installmentsFrom: 1,
        installmentsTo: 12,
        feeBasisPoints: 299,
        settlementDays: 30,
      },
    })
    await openSession(a.cashier)
    const res = await sell(
      a.cashier,
      saleBody(
        v.id,
        {
          payments: [
            {
              method: 'CREDIT_CARD',
              amountCents: 10_000,
              installments: 3,
              authorizationCode: 'A1',
            },
          ],
        },
        10_000,
      ),
    )
    expect(res.statusCode).toBe(201)
    const body = res.json() as Json
    expect(body.items[0]).not.toHaveProperty('unitCostCents')
    expect(body.payments[0]).not.toHaveProperty('feeCents')
    expect(body.payments[0]).toMatchObject({
      installments: 3,
      authorizationCode: 'A1',
    })
    expect(JSON.stringify(body)).not.toMatch(/costCents|feeCents/)
    const row = await prisma.salePayments.findFirstOrThrow({})
    expect(row.feeCents).toBe(299)
    const asManager = (
      await as(app, a.manager).get(`/sales/${body.id}`)
    ).json() as Json
    expect(asManager.items[0].unitCostCents).toBe(6000)
    expect(asManager.payments[0].feeCents).toBe(299)
  })

  // ── Idempotency ───────────────────────────────────────────────────────────

  it('same clientRequestId twice: 201 then 200 with the same sale, one movement', async () => {
    const v = await seedVariant(a.organizationId, { stockMilli: 5000 })
    await openSession(a.cashier)
    const body = saleBody(v.id)
    const first = await sell(a.cashier, body)
    const second = await sell(a.cashier, body)
    expect(first.statusCode).toBe(201)
    expect(second.statusCode).toBe(200)
    expect((second.json() as Json).id).toBe((first.json() as Json).id)
    expect(await prisma.sales.count()).toBe(1)
    expect(await prisma.stockMovements.count({ where: { type: 'SALE' } })).toBe(
      1,
    )
    expect(await prisma.cashMovements.count({ where: { type: 'SALE' } })).toBe(
      1,
    )
    expect(await stockOf(v.id)).toBe(4000)
  })

  it('same clientRequestId in parallel: one sale, one 201, the rest 200', async () => {
    const v = await seedVariant(a.organizationId, { stockMilli: 5000 })
    await openSession(a.cashier)
    const body = saleBody(v.id)
    const results = await Promise.all(
      Array.from({ length: 6 }, () => sell(a.cashier, body)),
    )
    const codes = results.map(r => r.statusCode).sort()
    expect(codes).toEqual([200, 200, 200, 200, 200, 201])
    expect(new Set(results.map(r => (r.json() as Json).id)).size).toBe(1)
    expect(await prisma.sales.count()).toBe(1)
    expect(await prisma.stockMovements.count({ where: { type: 'SALE' } })).toBe(
      1,
    )
    expect(await stockOf(v.id)).toBe(4000)
  })

  it('another request id with a code already used is a 409, not a duplicate', async () => {
    const v = await seedVariant(a.organizationId)
    await openSession(a.cashier)
    const first = saleBody(v.id)
    await sell(a.cashier, first)
    const clash = await sell(a.cashier, saleBody(v.id, { code: first.code }))
    expect(clash.statusCode).toBe(409)
    expect(clash.json()).toMatchObject({ code: 'sale_code_taken' })
    expect(await prisma.sales.count()).toBe(1)
  })

  // ── Last unit ─────────────────────────────────────────────────────────────

  it('last unit, forced order: the second sale waits on the row lock, then gets 409', async () => {
    const v = await seedVariant(a.organizationId, { stockMilli: 1000 })
    await openSession(a.cashier)
    let release!: () => void
    const barrier = new Promise<void>(r => {
      release = r
    })
    let locked!: () => void
    const holding = new Promise<void>(r => {
      locked = r
    })
    // Connection A holds the stock row (as a sale in flight would).
    const holder = prisma.$transaction(
      async tx => {
        await decrementStock(
          tx,
          a.organizationId,
          [{ variantId: v.id, quantityMilli: 1000 }],
          { allowNegative: false },
        )
        locked()
        await barrier
      },
      { timeout: 60_000 },
    )
    await holding
    // Connection B: the real HTTP sale.
    const pending = sell(a.cashier, saleBody(v.id))
    await vi.waitFor(
      async () => {
        const waiting = await prisma.$queryRaw<{ n: bigint }[]>`
          SELECT count(*) AS n FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock'
             AND query ILIKE '%UPDATE "stock_levels"%'`
        expect(Number(waiting[0]?.n)).toBeGreaterThanOrEqual(1)
      },
      { timeout: 15_000, interval: 50 },
    )
    release()
    await holder
    const res = await pending
    expect(res.statusCode).toBe(409)
    expect(res.json()).toMatchObject({
      code: 'stock_insufficient',
      variants: [{ variantId: v.id, quantityMilli: 1000 }],
    })
    expect(await stockOf(v.id)).toBe(0)
    expect(await prisma.sales.count()).toBe(0) // the failed sale left nothing behind
    expect(await prisma.cashMovements.count({ where: { type: 'SALE' } })).toBe(
      0,
    )
  })

  it('two cashiers, one unit, in parallel: exactly one wins', async () => {
    const v = await seedVariant(a.organizationId, { stockMilli: 1000 })
    const second = await otherCashier(a)
    // C1 first, so it stays the default register of the first cashier.
    await as(app, a.owner).post('/registers', { name: 'Caixa 1', code: 'C1' })
    const r2 = (
      await as(app, a.owner).post('/registers', { name: 'Caixa 2', code: 'C2' })
    ).json() as Json
    await openSession(a.cashier)
    expect(
      (
        await as(app, second).post('/cash-sessions', {
          registerId: r2.id,
          openingFloatCents: 0,
        })
      ).statusCode,
    ).toBe(201)
    const results = await Promise.all([
      sell(a.cashier, saleBody(v.id)),
      sell(second, saleBody(v.id)),
    ])
    const statuses = results.map(r => r.statusCode).sort()
    expect(statuses).toEqual([201, 409])
    expect(await stockOf(v.id)).toBe(0)
    expect(
      await prisma.stockMovements.count({
        where: { variantId: v.id, type: 'SALE' },
      }),
    ).toBe(1)
  })

  // ── Offline, override and approvals ───────────────────────────────────────

  it('an offline sale is never refused for stock: recorded, flagged, negative balance', async () => {
    const v = await seedVariant(a.organizationId, { stockMilli: 0 })
    const session = await openSession(a.cashier)
    const occurredAt = '2026-12-24T10:00:00.000Z'
    const res = await sell(
      a.cashier,
      saleBody(v.id, {
        origin: 'OFFLINE_SYNC',
        cashSessionId: session.id,
        occurredAt,
      }),
    )
    expect(res.statusCode).toBe(201)
    expect(res.json()).toMatchObject({
      origin: 'OFFLINE_SYNC',
      hasStockConflict: true,
      occurredAt,
    })
    expect(await stockOf(v.id)).toBe(-1000)
    const review = (
      await as(app, a.manager).get('/sales?hasStockConflict=true')
    ).json() as Json
    expect(review.items).toHaveLength(1)
  })

  it('offline sale keeps the price charged even when the catalog differs; online refuses it', async () => {
    const v = await seedVariant(a.organizationId, { priceCents: 1000 })
    await openSession(a.cashier)
    const stale = await sell(a.cashier, saleBody(v.id, {}, 900))
    expect(stale.statusCode).toBe(409)
    expect(stale.json()).toMatchObject({
      code: 'sale_price_changed',
      variants: [{ variantId: v.id, currentPriceCents: 1000 }],
    })
    const offline = await sell(
      a.cashier,
      saleBody(v.id, { origin: 'OFFLINE_SYNC' }, 900),
    )
    expect(offline.statusCode).toBe(201)
    expect((offline.json() as Json).totalCents).toBe(900)
  })

  it('an offline sale into a session closed on the server is a 422', async () => {
    const v = await seedVariant(a.organizationId)
    const session = await openSession(a.cashier)
    await as(app, a.cashier).post(`/cash-sessions/${session.id}/close`, {
      countedCents: 10_000,
    })
    const res = await sell(
      a.cashier,
      saleBody(v.id, { origin: 'OFFLINE_SYNC', cashSessionId: session.id }),
    )
    expect(res.statusCode).toBe(422)
    expect(res.json()).toMatchObject({ code: 'cash_session_closed' })
    expect(await prisma.sales.count()).toBe(0)
  })

  it('selling without stock online needs a manager PIN (cashier) and records who approved', async () => {
    const v = await seedVariant(a.organizationId, { stockMilli: 0 })
    await setPin(a.manager)
    await openSession(a.cashier)
    // 1. plain attempt: 409 with the variants
    expect((await sell(a.cashier, saleBody(v.id))).statusCode).toBe(409)
    // 2. override asked without a PIN
    const noPin = await sell(a.cashier, saleBody(v.id, { stockOverride: true }))
    expect(noPin.statusCode).toBe(403)
    expect(noPin.json()).toMatchObject({
      code: 'approval_required',
      reason: 'stock',
    })
    // 3. wrong PIN
    const wrong = await sell(
      a.cashier,
      saleBody(v.id, { stockOverride: true, approval: { pin: '0000' } }),
    )
    expect(wrong.statusCode).toBe(403)
    expect(wrong.json()).toMatchObject({ code: 'approval_invalid_pin' })
    // 4. right PIN
    const ok = await sell(
      a.cashier,
      saleBody(v.id, { stockOverride: true, approval: { pin: '4321' } }),
    )
    expect(ok.statusCode).toBe(201)
    expect(ok.json()).toMatchObject({
      hasStockConflict: true,
      stockOverrideById: a.manager.userId,
    })
    expect(await stockOf(v.id)).toBe(-1000)
  })

  it('a manager or owner overrides stock without a PIN; the store setting also allows it', async () => {
    const v = await seedVariant(a.organizationId, { stockMilli: 0 })
    await openSession(a.manager)
    const res = await sell(a.manager, saleBody(v.id, { stockOverride: true }))
    expect(res.statusCode).toBe(201)
    expect((res.json() as Json).stockOverrideById).toBe(a.manager.userId)

    const w = await seedVariant(a.organizationId, { stockMilli: 0 })
    await prisma.storeSettings.create({
      data: { organizationId: a.organizationId, allowNegativeStock: true },
    })
    const free = await sell(a.manager, saleBody(w.id))
    expect(free.statusCode).toBe(201)
    expect((free.json() as Json).hasStockConflict).toBe(true)
  })

  it('discount above 10 % needs approval; exactly 10 % does not', async () => {
    const v = await seedVariant(a.organizationId, { stockMilli: 50_000 })
    await setPin(a.manager)
    await openSession(a.cashier)
    const discounted = (cents: number, extra: object = {}) =>
      saleBody(v.id, {
        items: [
          {
            variantId: v.id,
            quantityMilli: 1000,
            unitPriceCents: 1000,
            discountCents: cents,
          },
        ],
        payments: [{ method: 'PIX', amountCents: 1000 - cents }],
        ...extra,
      })
    expect((await sell(a.cashier, discounted(100))).statusCode).toBe(201)
    const need = await sell(a.cashier, discounted(101))
    expect(need.statusCode).toBe(403)
    expect(need.json()).toMatchObject({
      code: 'approval_required',
      reason: 'discount',
    })
    const ok = await sell(
      a.cashier,
      discounted(101, { approval: { pin: '4321' } }),
    )
    expect(ok.statusCode).toBe(201)
    expect(ok.json()).toMatchObject({ discountApprovedById: a.manager.userId })
    // the sale-level discount counts too
    const order = await sell(
      a.cashier,
      saleBody(v.id, {
        orderDiscountCents: 101,
        payments: [{ method: 'PIX', amountCents: 899 }],
      }),
    )
    expect(order.statusCode).toBe(403)
  })

  it('a manager discounts above the limit alone and becomes the approver', async () => {
    const v = await seedVariant(a.organizationId)
    await openSession(a.manager)
    const res = await sell(
      a.manager,
      saleBody(v.id, {
        orderDiscountCents: 500,
        payments: [{ method: 'PIX', amountCents: 500 }],
      }),
    )
    expect(res.statusCode).toBe(201)
    expect((res.json() as Json).discountApprovedById).toBe(a.manager.userId)
  })

  it('wrong PINs on the sale route are rate limited: 429 even with the right PIN', async () => {
    const v = await seedVariant(a.organizationId, { stockMilli: 50_000 })
    await setPin(a.manager)
    await openSession(a.cashier)
    const attempt = (pin: string) =>
      sell(
        a.cashier,
        saleBody(v.id, { stockOverride: true, approval: { pin } }),
      )
    for (let i = 0; i < 5; i++)
      expect((await attempt('0000')).statusCode).toBe(403)
    const blocked = await attempt('4321')
    expect(blocked.statusCode).toBe(429)
    expect(blocked.json()).toMatchObject({ code: 'approval_rate_limited' })
    expect(await prisma.sales.count()).toBe(0)
  })

  it('a PIN from another store approves nothing', async () => {
    const v = await seedVariant(a.organizationId, { stockMilli: 0 })
    await setPin(b.manager, '9999')
    await openSession(a.cashier)
    const res = await sell(
      a.cashier,
      saleBody(v.id, { stockOverride: true, approval: { pin: '9999' } }),
    )
    expect(res.statusCode).toBe(403)
  })

  // ── Sessions, roles, isolation ────────────────────────────────────────────

  it('no open session: 404 with a clear code; closed session: 422', async () => {
    const v = await seedVariant(a.organizationId)
    const none = await sell(a.cashier, saleBody(v.id))
    expect(none.statusCode).toBe(404)
    expect(none.json()).toMatchObject({ code: 'cash_session_none_open' })
    const session = await openSession(a.cashier)
    await as(app, a.cashier).post(`/cash-sessions/${session.id}/close`, {
      countedCents: 10_000,
    })
    const closed = await sell(
      a.cashier,
      saleBody(v.id, { cashSessionId: session.id }),
    )
    expect(closed.statusCode).toBe(422)
  })

  it("a cashier cannot sell into, list or read another operator's session", async () => {
    const v = await seedVariant(a.organizationId)
    const other = await otherCashier(a)
    // C1 first, so it stays the default register of the first cashier.
    await as(app, a.owner).post('/registers', { name: 'Caixa 1', code: 'C1' })
    const r2 = (
      await as(app, a.owner).post('/registers', { name: 'Caixa 2', code: 'C2' })
    ).json() as Json
    const mine = await openSession(a.cashier)
    const theirs = (
      await as(app, other).post('/cash-sessions', {
        registerId: r2.id,
        openingFloatCents: 0,
      })
    ).json() as Json
    const cross = await sell(
      a.cashier,
      saleBody(v.id, { cashSessionId: theirs.id }),
    )
    expect(cross.statusCode).toBe(404)
    const sale = (await sell(a.cashier, saleBody(v.id))).json() as Json
    expect(sale.cashSessionId).toBe(mine.id)
    expect((await as(app, other).get(`/sales/${sale.id}`)).statusCode).toBe(404)
    expect(((await as(app, other).get('/sales')).json() as Json).total).toBe(0)
    expect(
      ((await as(app, a.cashier).get('/sales')).json() as Json).total,
    ).toBe(1)
    expect(
      ((await as(app, a.manager).get('/sales')).json() as Json).total,
    ).toBe(1)
  })

  it('store isolation: another store cannot use my variants, read, cancel or list my sales', async () => {
    const mine = await seedVariant(a.organizationId)
    const theirs = await seedVariant(b.organizationId)
    await openSession(a.cashier)
    await openSession(b.cashier)
    const sale = (await sell(a.cashier, saleBody(mine.id))).json() as Json

    const foreign = await sell(b.cashier, saleBody(mine.id))
    expect(foreign.statusCode).toBe(422)
    expect(foreign.json()).toMatchObject({ code: 'sale_variant_not_found' })
    expect(await stockOf(mine.id)).toBe(9000)
    expect((await sell(a.cashier, saleBody(theirs.id))).statusCode).toBe(422)

    for (const who of [b.owner, b.manager, b.cashier]) {
      expect((await as(app, who).get(`/sales/${sale.id}`)).statusCode).toBe(404)
      expect(
        (await as(app, who).get(`/sales/${sale.id}/receipt`)).statusCode,
      ).toBe(404)
      expect(
        (await as(app, who).post(`/sales/${sale.id}/cancel`, { reason: 'x' }))
          .statusCode,
      ).toBe(404)
    }
    expect(((await as(app, b.owner).get('/sales')).json() as Json).total).toBe(
      0,
    )
    // same clientRequestId in another store is a different sale
    const body = saleBody(theirs.id)
    expect((await sell(b.cashier, body)).statusCode).toBe(201)
    expect(
      (await app.inject({ method: 'POST', url: '/sales', payload: body }))
        .statusCode,
    ).toBe(401)
  })

  // ── Cancel ────────────────────────────────────────────────────────────────

  it('cancel: stock and cash come back through new movements; nothing is deleted', async () => {
    const v = await seedVariant(a.organizationId, { stockMilli: 5000 })
    await setPin(a.manager)
    const session = await openSession(a.cashier)
    const sale = (
      await sell(
        a.cashier,
        saleBody(v.id, {
          items: [
            { variantId: v.id, quantityMilli: 2000, unitPriceCents: 1000 },
          ],
          payments: [
            { method: 'PIX', amountCents: 500 },
            { method: 'CASH', amountCents: 1500, tenderedCents: 2000 },
          ],
        }),
      )
    ).json() as Json
    expect(await stockOf(v.id)).toBe(3000)

    const noPin = await as(app, a.cashier).post(`/sales/${sale.id}/cancel`, {
      reason: 'wrong item',
    })
    expect(noPin.statusCode).toBe(403)
    expect(noPin.json()).toMatchObject({
      code: 'approval_required',
      reason: 'cancel',
    })
    expect(await stockOf(v.id)).toBe(3000)

    const res = await as(app, a.cashier).post(`/sales/${sale.id}/cancel`, {
      reason: 'wrong item',
      approval: { pin: '4321' },
    })
    expect(res.statusCode).toBe(200)
    const body = res.json() as Json
    expect(body).toMatchObject({
      status: 'CANCELLED',
      cancelReason: 'wrong item',
      cancelledById: a.cashier.userId,
    })
    expect(body.refunds).toEqual(
      expect.arrayContaining([
        { method: 'PIX', amountCents: 500, handledBy: 'MANUAL' },
        { method: 'CASH', amountCents: 1500, handledBy: 'CASH_DRAWER' },
      ]),
    )
    expect(await stockOf(v.id)).toBe(5000)
    const movements = await prisma.stockMovements.findMany({
      where: { variantId: v.id },
      orderBy: { createdAt: 'asc' },
    })
    expect(movements.map(m => m.type)).toEqual(['SALE', 'SALE_CANCEL'])
    expect(await prisma.sales.count()).toBe(1)
    expect(await prisma.saleItems.count()).toBe(1)
    const cash = await prisma.cashMovements.findMany({
      where: { cashSessionId: session.id },
      orderBy: { occurredAt: 'asc' },
    })
    expect(cash.map(c => [c.type, c.amountCents])).toEqual([
      ['OPENING_FLOAT', 10_000],
      ['SALE', 1500],
      ['REFUND', -1500],
    ])
    expect(cash[2]?.approvedById).toBe(a.manager.userId)
    const detail = (
      await as(app, a.manager).get(`/cash-sessions/${session.id}`)
    ).json() as Json
    expect(detail.expectedCents).toBe(10_000)
    expect(detail.cancelledSalesCount).toBe(1)

    // a second cancel (also two at once) changes nothing
    const again = await as(app, a.manager).post(`/sales/${sale.id}/cancel`, {
      reason: 'again',
    })
    expect(again.statusCode).toBe(409)
    expect(await stockOf(v.id)).toBe(5000)
  })

  it('two cancels at once: exactly one reverses', async () => {
    const v = await seedVariant(a.organizationId, { stockMilli: 5000 })
    await openSession(a.manager)
    const sale = (await sell(a.manager, saleBody(v.id))).json() as Json
    const results = await Promise.all([
      as(app, a.manager).post(`/sales/${sale.id}/cancel`, { reason: 'x' }),
      as(app, a.owner).post(`/sales/${sale.id}/cancel`, { reason: 'y' }),
    ])
    expect(results.map(r => r.statusCode).sort()).toEqual([200, 409])
    expect(await stockOf(v.id)).toBe(5000)
    expect(
      await prisma.stockMovements.count({ where: { type: 'SALE_CANCEL' } }),
    ).toBe(1)
    expect(
      await prisma.cashMovements.count({ where: { type: 'REFUND' } }),
    ).toBe(1)
  })

  it("cancelling after the shift closed refunds from the canceller's open session, or says so", async () => {
    const v = await seedVariant(a.organizationId)
    const session = await openSession(a.manager)
    const sale = (await sell(a.manager, saleBody(v.id))).json() as Json
    await as(app, a.manager).post(`/cash-sessions/${session.id}/close`, {
      countedCents: 11_000,
    })
    const none = await as(app, a.manager).post(`/sales/${sale.id}/cancel`, {
      reason: 'late',
    })
    expect(none.statusCode).toBe(409)
    expect(none.json()).toMatchObject({ code: 'sale_no_session_for_refund' })
    expect(
      ((await as(app, a.manager).get(`/sales/${sale.id}`)).json() as Json)
        .status,
    ).toBe('COMPLETED')
    const fresh = await openSession(a.manager, 0)
    expect(
      (
        await as(app, a.manager).post(`/sales/${sale.id}/cancel`, {
          reason: 'late',
        })
      ).statusCode,
    ).toBe(200)
    const refund = await prisma.cashMovements.findFirstOrThrow({
      where: { type: 'REFUND' },
    })
    expect(refund.cashSessionId).toBe(fresh.id)
    // the closed session is untouched
    const closed = await prisma.cashSessions.findUniqueOrThrow({
      where: { id: session.id },
    })
    expect(closed.expectedCents).toBe(11_000)
  })

  it("a cashier cannot cancel another operator's sale even with a PIN", async () => {
    const v = await seedVariant(a.organizationId)
    await setPin(a.manager)
    const other = await otherCashier(a)
    // C1 first, so it stays the default register of the first cashier.
    await as(app, a.owner).post('/registers', { name: 'Caixa 1', code: 'C1' })
    const r2 = (
      await as(app, a.owner).post('/registers', { name: 'Caixa 2', code: 'C2' })
    ).json() as Json
    await as(app, other).post('/cash-sessions', {
      registerId: r2.id,
      openingFloatCents: 0,
    })
    await openSession(a.cashier)
    const sale = (await sell(other, saleBody(v.id))).json() as Json
    const res = await as(app, a.cashier).post(`/sales/${sale.id}/cancel`, {
      reason: 'x',
      approval: { pin: '4321' },
    })
    expect(res.statusCode).toBe(404)
  })

  // ── Reads ─────────────────────────────────────────────────────────────────

  it('list filters by date, session, operator and status', async () => {
    const v = await seedVariant(a.organizationId, { stockMilli: 50_000 })
    const s1 = await openSession(a.manager)
    await sell(
      a.manager,
      saleBody(v.id, { occurredAt: '2026-12-20T12:00:00.000Z' }),
    )
    const second = (
      await sell(
        a.manager,
        saleBody(v.id, { occurredAt: '2026-12-22T12:00:00.000Z' }),
      )
    ).json() as Json
    await as(app, a.manager).post(`/sales/${second.id}/cancel`, { reason: 'x' })
    const get = async (qs: string) =>
      ((await as(app, a.owner).get(`/sales?${qs}`)).json() as Json).total
    expect(await get('')).toBe(2)
    expect(await get(`cashSessionId=${s1.id}`)).toBe(2)
    expect(await get(`operatorId=${a.manager.userId}`)).toBe(2)
    expect(await get(`operatorId=${a.cashier.userId}`)).toBe(0)
    expect(await get('from=2026-12-21T00:00:00.000Z')).toBe(1)
    expect(await get('to=2026-12-21T00:00:00.000Z')).toBe(1)
    expect(await get('status=CANCELLED')).toBe(1)
    expect(await get('q=c1-')).toBe(2)
  })

  it('receipt data: store header, items, payments; no cost fields', async () => {
    const v = await seedVariant(a.organizationId, {
      priceCents: 1990,
      costCents: 700,
    })
    await prisma.storeSettings.create({
      data: {
        organizationId: a.organizationId,
        legalName: 'Loja A LTDA',
        document: '12.345.678/0001-90',
        receiptFooter: 'Thank you',
      },
    })
    await openSession(a.cashier)
    const sale = (
      await sell(
        a.cashier,
        saleBody(
          v.id,
          {
            payments: [
              { method: 'CASH', amountCents: 1990, tenderedCents: 2000 },
            ],
          },
          1990,
        ),
      )
    ).json() as Json
    const res = await as(app, a.cashier).get(`/sales/${sale.id}/receipt`)
    expect(res.statusCode).toBe(200)
    const receipt = res.json() as Json
    expect(receipt).toMatchObject({
      store: { name: 'A', legalName: 'Loja A LTDA', footer: 'Thank you' },
      code: sale.code,
      registerCode: 'C1',
      totalCents: 1990,
      changeCents: 10,
      payments: [{ method: 'CASH', amountCents: 1990, tenderedCents: 2000 }],
    })
    expect(JSON.stringify(receipt)).not.toMatch(/cost|fee/i)
  })

  it('every new sales route refuses anonymous callers', async () => {
    for (const [method, url] of [
      ['GET', '/sales'],
      ['GET', `/sales/${randomUUID()}`],
      ['GET', `/sales/${randomUUID()}/receipt`],
      ['POST', `/sales/${randomUUID()}/cancel`],
    ] as const) {
      const res = await app.inject({
        method,
        url,
        payload: method === 'POST' ? {} : undefined,
      })
      expect(res.statusCode).toBe(401)
    }
  })
})
