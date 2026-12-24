import { prisma } from '@repo/database'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { buildTestApp } from './helpers/build-app.js'
import { describeDb, resetDb } from './helpers/db.js'
import {
  as,
  createStore,
  installTestSession,
  type TestStore,
} from './helpers/store.js'

type Json = Record<string, any>

describeDb('stock API (integração)', () => {
  let app: FastifyInstance
  let a: TestStore
  let b: TestStore
  let variantId: string

  beforeAll(async () => {
    app = await buildTestApp()
    installTestSession(app)
  })
  afterAll(() => app.close())

  beforeEach(async () => {
    await resetDb()
    a = await createStore('Store A')
    b = await createStore('Store B')
    const res = await as(app, a.manager).post('/products', {
      name: 'Cap',
      variants: [
        {
          sku: 'CAP',
          priceCents: 3500,
          costCents: 1200,
          minStockMilli: 3000,
          openingStockMilli: 5000,
        },
      ],
    })
    variantId = (res.json() as Json).variants[0].id
  })

  const adjust = (who: Parameters<typeof as>[1], payload: object) =>
    as(app, who).post('/stock/adjustments', { variantId, ...payload })

  const level = async (): Promise<number> => {
    const row = await prisma.stockLevels.findUnique({ where: { variantId } })
    return row?.quantityMilli ?? 0
  }

  it('ADJUSTMENT and LOSS write signed movements with the running balance', async () => {
    const up = await adjust(a.manager, {
      type: 'ADJUSTMENT',
      quantityMilli: 2000,
      reason: 'Found a box',
    })
    expect(up.statusCode).toBe(201)
    expect(up.json()).toMatchObject({
      type: 'ADJUSTMENT',
      quantityMilli: 2000,
      balanceAfterMilli: 7000,
      reason: 'Found a box',
      unitCostCents: 1200,
    })
    const loss = await adjust(a.owner, {
      type: 'LOSS',
      quantityMilli: -1000,
      reason: 'Damaged',
    })
    expect(loss.json()).toMatchObject({ type: 'LOSS', balanceAfterMilli: 6000 })
    expect(await level()).toBe(6000)

    const history = (await as(app, a.manager)
      .get(`/stock/movements?variantId=${variantId}`)
      .then(r => r.json())) as Json
    expect(history.items.map((m: Json) => m.type)).toEqual(
      expect.arrayContaining(['OPENING', 'ADJUSTMENT', 'LOSS']),
    )
    const filtered = (await as(app, a.manager)
      .get(`/stock/movements?type=LOSS`)
      .then(r => r.json())) as Json
    expect(filtered.items).toHaveLength(1)
  })

  it('the balance always equals the sum of the ledger (ADR 0001)', async () => {
    await adjust(a.manager, {
      type: 'ADJUSTMENT',
      quantityMilli: 3000,
      reason: 'a',
    })
    await adjust(a.manager, { type: 'LOSS', quantityMilli: -2000, reason: 'b' })
    await adjust(a.manager, {
      type: 'ADJUSTMENT',
      quantityMilli: -1000,
      reason: 'c',
    })
    const sum = await prisma.stockMovements.aggregate({
      where: { variantId },
      _sum: { quantityMilli: true },
    })
    expect(sum._sum.quantityMilli).toBe(await level())
    const last = await prisma.stockMovements.findFirst({
      where: { variantId },
      orderBy: { createdAt: 'desc' },
    })
    expect(last?.balanceAfterMilli).toBe(await level())
  })

  it('requires a reason and a sensible sign', async () => {
    const noReason = await adjust(a.manager, {
      type: 'ADJUSTMENT',
      quantityMilli: 1000,
    })
    expect(noReason.statusCode).toBe(400)
    const blank = await adjust(a.manager, {
      type: 'LOSS',
      quantityMilli: -1000,
      reason: '   ',
    })
    expect(blank.statusCode).toBe(400)
    const zero = await adjust(a.manager, {
      type: 'ADJUSTMENT',
      quantityMilli: 0,
      reason: 'x',
    })
    expect(zero.statusCode).toBe(400)
    const positiveLoss = await adjust(a.manager, {
      type: 'LOSS',
      quantityMilli: 1000,
      reason: 'x',
    })
    expect(positiveLoss.statusCode).toBe(400)
    const fraction = await adjust(a.manager, {
      type: 'ADJUSTMENT',
      quantityMilli: 500,
      reason: 'x',
    })
    expect(fraction.statusCode).toBe(400)
    expect(await level()).toBe(5000)
  })

  it('refuses to go below zero unless the store allows negative stock', async () => {
    const refused = await adjust(a.manager, {
      type: 'LOSS',
      quantityMilli: -6000,
      reason: 'too much',
    })
    expect(refused.statusCode).toBe(409)
    expect(refused.json()).toMatchObject({
      code: 'stock_insufficient',
      variants: [{ variantId, quantityMilli: 6000 }],
    })
    expect(await level()).toBe(5000)
    expect(await prisma.stockMovements.count({ where: { variantId } })).toBe(1)

    await prisma.storeSettings.create({
      data: { organizationId: a.organizationId, allowNegativeStock: true },
    })
    const allowed = await adjust(a.manager, {
      type: 'LOSS',
      quantityMilli: -6000,
      reason: 'too much',
    })
    expect(allowed.statusCode).toBe(201)
    expect(await level()).toBe(-1000)
  })

  it('only owner and manager adjust or read the ledger; cashiers read levels', async () => {
    const payload = { type: 'ADJUSTMENT', quantityMilli: 1000, reason: 'x' }
    expect((await adjust(a.cashier, payload)).statusCode).toBe(403)
    expect((await as(app, a.cashier).get('/stock/movements')).statusCode).toBe(
      403,
    )
    expect((await as(app, a.cashier).get('/stock')).statusCode).toBe(200)
  })

  it('lists levels with the low-stock flag and filter; cashier gets no cost', async () => {
    await as(app, a.manager).post('/products', {
      name: 'Belt',
      variants: [
        {
          sku: 'BELT',
          priceCents: 2000,
          costCents: 700,
          minStockMilli: 1000,
          openingStockMilli: 8000,
        },
      ],
    })
    const all = (await as(app, a.manager)
      .get('/stock')
      .then(r => r.json())) as Json
    expect(all.total).toBe(2)
    expect(all.items.find((i: Json) => i.sku === 'CAP')).toMatchObject({
      quantityMilli: 5000,
      isLow: false,
      costCents: 1200,
    })

    await adjust(a.manager, { type: 'LOSS', quantityMilli: -3000, reason: 'x' })
    const low = (await as(app, a.manager)
      .get('/stock?lowStock=true')
      .then(r => r.json())) as Json
    expect(low.items.map((i: Json) => i.sku)).toEqual(['CAP'])

    const cashier = await as(app, a.cashier).get('/stock?lowStock=true')
    expect(cashier.body).not.toContain('costCents')
    expect((cashier.json() as Json).items[0].sku).toBe('CAP')
  })

  it("store B cannot see or change store A's stock", async () => {
    expect(
      (
        (await as(app, b.owner)
          .get('/stock')
          .then(r => r.json())) as Json
      ).total,
    ).toBe(0)
    const res = await adjust(b.owner, {
      type: 'ADJUSTMENT',
      quantityMilli: 1000,
      reason: 'x',
    })
    expect(res.statusCode).toBe(404)
    expect(await level()).toBe(5000)
  })
})
