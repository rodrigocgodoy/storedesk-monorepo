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
  type TestMember,
  type TestStore,
} from './helpers/store.js'

describeDb('sale returns (integração)', () => {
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

  const openSession = async (who: TestMember) =>
    (
      await as(app, who).post('/cash-sessions', { openingFloatCents: 10_000 })
    ).json() as Json

  /** Three units at 1000, paid with `method`. */
  async function sell(
    who: TestMember,
    variantId: string,
    method: 'CASH' | 'PIX' = 'CASH',
  ) {
    const res = await as(app, who).post('/sales', {
      clientRequestId: randomUUID(),
      code: `C1-${String(++seq).padStart(6, '0')}`,
      items: [
        {
          variantId,
          quantityMilli: 3000,
          unitPriceCents: 1000,
          discountCents: 0,
        },
      ],
      payments: [{ method, amountCents: 3000 }],
    })
    expect(res.statusCode).toBe(201)
    return res.json() as Json
  }

  const giveBack = (
    who: TestMember,
    sale: Json,
    over: Record<string, unknown> = {},
    qty = 1000,
  ) =>
    as(app, who).post(`/sales/${sale.id}/returns`, {
      clientRequestId: randomUUID(),
      items: [{ saleItemId: sale.items[0].id, quantityMilli: qty }],
      refundMethod: 'CASH',
      reason: 'Customer changed their mind',
      ...over,
    })

  const stockOf = async (variantId: string) =>
    (await prisma.stockLevels.findFirstOrThrow({ where: { variantId } }))
      .quantityMilli

  it('partial cash return: stock back, drawer refund, audit, reports', async () => {
    const v = await seedVariant()
    await openSession(a.manager)
    const sale = await sell(a.manager, v.id)
    expect(await stockOf(v.id)).toBe(7000)

    const res = await giveBack(a.manager, sale)
    expect(res.statusCode).toBe(201)
    const body = res.json() as Json
    expect(body).toMatchObject({
      totalCents: 1000,
      refundMethod: 'CASH',
      handledBy: 'CASH_DRAWER',
      approvedById: a.manager.userId,
    })
    expect(body.sale.returns).toHaveLength(1)
    expect(await stockOf(v.id)).toBe(8000)
    const moves = await prisma.stockMovements.findMany({
      where: { variantId: v.id, type: 'RETURN' },
    })
    expect(moves).toHaveLength(1)
    const refund = await prisma.cashMovements.findFirstOrThrow({
      where: { type: 'REFUND' },
    })
    expect(refund).toMatchObject({ amountCents: -1000, returnId: body.id })
    const audit = await prisma.auditLogs.findMany({
      where: { organizationId: a.organizationId, action: 'sale.return' },
    })
    expect(audit).toHaveLength(1)

    const day = new Date().toISOString().slice(0, 10)
    const summary = (
      await as(app, a.manager).get(
        `/reports/sales-summary?from=${day}&to=${day}`,
      )
    ).json() as Json
    expect(summary.returnsCents).toBe(1000)
    expect(summary.revenueCents).toBe(2000)
  })

  it('returns more than sold are refused; the rest can be returned', async () => {
    const v = await seedVariant()
    await openSession(a.manager)
    const sale = await sell(a.manager, v.id)
    expect((await giveBack(a.manager, sale, {}, 2000)).statusCode).toBe(201)
    const over = await giveBack(a.manager, sale, {}, 2000)
    expect(over.statusCode).toBe(422)
    expect(over.json()).toMatchObject({ remainingMilli: 1000 })
    const last = await giveBack(a.manager, sale, {}, 1000)
    expect((last.json() as Json).totalCents).toBe(1000)
    expect(await stockOf(v.id)).toBe(10_000)
  })

  it('same clientRequestId replays without a second refund', async () => {
    const v = await seedVariant()
    await openSession(a.manager)
    const sale = await sell(a.manager, v.id)
    const id = randomUUID()
    const first = await giveBack(a.manager, sale, { clientRequestId: id })
    const again = await giveBack(a.manager, sale, { clientRequestId: id })
    expect(first.statusCode).toBe(201)
    expect(again.statusCode).toBe(200)
    expect((again.json() as Json).id).toBe((first.json() as Json).id)
    expect(await prisma.returns.count()).toBe(1)
    expect(
      await prisma.cashMovements.count({ where: { type: 'REFUND' } }),
    ).toBe(1)
  })

  it('Pix is a manual refund: no drawer movement', async () => {
    const v = await seedVariant()
    await openSession(a.manager)
    const sale = await sell(a.manager, v.id, 'PIX')
    const bad = await giveBack(a.manager, sale, {
      refundMethod: 'CARD_REVERSAL',
    })
    expect(bad.statusCode).toBe(422)
    const res = await giveBack(a.manager, sale, { refundMethod: 'PIX' })
    expect(res.statusCode).toBe(201)
    expect((res.json() as Json).handledBy).toBe('MANUAL')
    expect(
      await prisma.cashMovements.count({ where: { type: 'REFUND' } }),
    ).toBe(0)
  })

  it('a cashier needs the manager PIN', async () => {
    const v = await seedVariant()
    await as(app, a.manager).put('/approval-pin', { pin: '4321' })
    await openSession(a.cashier)
    const sale = await sell(a.cashier, v.id)
    const none = await giveBack(a.cashier, sale)
    expect(none.statusCode).toBe(403)
    expect(none.json()).toMatchObject({ reason: 'return' })
    const wrong = await giveBack(a.cashier, sale, { approval: { pin: '0000' } })
    expect(wrong.statusCode).toBe(403)
    const ok = await giveBack(a.cashier, sale, { approval: { pin: '4321' } })
    expect(ok.statusCode).toBe(201)
    expect((ok.json() as Json).approvedById).toBe(a.manager.userId)
  })

  it('a sale with returns cannot be cancelled; other stores see 404', async () => {
    const v = await seedVariant()
    await openSession(a.manager)
    const sale = await sell(a.manager, v.id)
    await giveBack(a.manager, sale)
    const cancel = await as(app, a.manager).post(`/sales/${sale.id}/cancel`, {
      reason: 'x',
    })
    expect(cancel.statusCode).toBe(409)
    const other = await giveBack(b.owner, sale)
    expect(other.statusCode).toBe(404)
  })

  it('cash flow counts the refund on the day it was given', async () => {
    const v = await seedVariant()
    await openSession(a.manager)
    const sale = await sell(a.manager, v.id)
    await giveBack(a.manager, sale)
    const day = new Date().toISOString().slice(0, 10)
    const flow = (
      await as(app, a.manager).get(`/finance/cash-flow?from=${day}&to=${day}`)
    ).json() as Json
    expect(flow.days[0].realizedOutCents).toBeGreaterThanOrEqual(1000)
  })
})
