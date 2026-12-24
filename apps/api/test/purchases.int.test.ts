import { randomUUID } from 'node:crypto'
import { prisma } from '@repo/database'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  lineTotalCents,
  weightedAverageCost,
} from '../src/modules/purchases/service.js'
import { buildTestApp } from './helpers/build-app.js'
import { describeDb, resetDb } from './helpers/db.js'
import {
  as,
  createStore,
  installTestSession,
  type TestStore,
} from './helpers/store.js'

describe('purchase cost maths', () => {
  it('averages by value and rounds half up', () => {
    expect(weightedAverageCost(10_000, 1000, 10_000, 2000)).toBe(1500)
    expect(weightedAverageCost(0, 1000, 5000, 2000)).toBe(2000)
    expect(weightedAverageCost(-3000, 1000, 5000, 2000)).toBe(2000)
    // (3 * 100 + 1 * 101) / 4 = 100.25 -> 100; (1*100 + 1*101)/2 = 100.5 -> 101
    expect(weightedAverageCost(3000, 100, 1000, 101)).toBe(100)
    expect(weightedAverageCost(1000, 100, 1000, 101)).toBe(101)
    expect(weightedAverageCost(5000, 1000, 5000, 0)).toBe(500)
  })

  it('does not lose precision at the int4 edge', () => {
    expect(
      weightedAverageCost(2_000_000_000, 100_000_000, 147_483_647, 100_000_000),
    ).toBe(100_000_000)
    expect(lineTotalCents(1500, 333)).toBe(BigInt(500)) // 1.5 x 333 = 499.5
  })
})

describeDb('purchases API (integração)', () => {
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
    a = await createStore('Store A')
    b = await createStore('Store B')
  })

  const makeVariants = async (
    who: TestStore['manager'],
    skus: string[],
    over: Record<string, unknown> = {},
    unit = 'UNIT',
  ) => {
    const res = await as(app, who).post('/products', {
      name: `Thing ${skus[0]}`,
      unit,
      variants: skus.map(sku => ({
        sku,
        priceCents: 5000,
        costCents: 1000,
        openingStockMilli: 10_000,
        ...over,
      })),
    })
    expect(res.statusCode).toBe(201)
    return res.json().variants as { id: string }[]
  }
  const state = async (variantId: string) => {
    const v = await prisma.productVariants.findUniqueOrThrow({
      where: { id: variantId },
      select: { costCents: true },
    })
    const level = await prisma.stockLevels.findUniqueOrThrow({
      where: { variantId },
    })
    return { cost: v.costCents, balance: level.quantityMilli }
  }

  it('receives goods: purchase, items, ledger link, stock and average cost', async () => {
    const [v] = await makeVariants(a.manager, ['P-1'])
    const supplier = (
      await as(app, a.manager).post('/suppliers', { name: 'Sup' })
    ).json()
    const res = await as(app, a.manager).post('/purchases', {
      supplierId: supplier.id,
      invoiceNumber: 'NF-123',
      notes: 'first box',
      receivedAt: '2026-12-20T12:00:00.000Z',
      items: [{ variantId: v?.id, quantityMilli: 10_000, unitCostCents: 2000 }],
    })
    expect(res.statusCode).toBe(201)
    const body = res.json()
    expect(body).toMatchObject({
      status: 'RECEIVED',
      supplierName: 'Sup',
      invoiceNumber: 'NF-123',
      receivedAt: '2026-12-20T12:00:00.000Z',
      totalCents: 20_000,
      itemsCount: 1,
      costChanges: [{ variantId: v?.id, fromCents: 1000, toCents: 1500 }],
    })
    expect(body.items[0]).toMatchObject({
      quantityMilli: 10_000,
      unitCostCents: 2000,
      totalCents: 20_000,
    })

    expect(await state(v?.id as string)).toEqual({
      cost: 1500,
      balance: 20_000,
    })
    const movement = await prisma.stockMovements.findFirstOrThrow({
      where: { type: 'PURCHASE', variantId: v?.id },
    })
    expect(movement).toMatchObject({
      purchaseItemId: body.items[0].id,
      quantityMilli: 10_000,
      balanceAfterMilli: 20_000,
      unitCostCents: 2000,
      userId: a.manager.userId,
    })
    expect(movement.occurredAt.toISOString()).toBe('2026-12-20T12:00:00.000Z')
  })

  it('uses the new cost as is when there was no stock', async () => {
    const [v] = await makeVariants(a.manager, ['Z-1'], { openingStockMilli: 0 })
    await as(app, a.manager).post('/purchases', {
      items: [{ variantId: v?.id, quantityMilli: 2000, unitCostCents: 777 }],
    })
    expect(await state(v?.id as string)).toEqual({ cost: 777, balance: 2000 })
  })

  it('handles several lines, a repeated variant and kg quantities', async () => {
    const [v1, v2] = await makeVariants(a.manager, ['M-1', 'M-2'])
    const [kg] = await makeVariants(
      a.manager,
      ['K-1'],
      { openingStockMilli: 0 },
      'KG',
    )
    const res = await as(app, a.manager).post('/purchases', {
      items: [
        { variantId: v1?.id, quantityMilli: 10_000, unitCostCents: 2000 },
        { variantId: v2?.id, quantityMilli: 1000, unitCostCents: 1000 },
        { variantId: v1?.id, quantityMilli: 20_000, unitCostCents: 3000 },
        { variantId: kg?.id, quantityMilli: 2500, unitCostCents: 4000 },
      ],
    })
    expect(res.statusCode).toBe(201)
    expect(res.json().totalCents).toBe(20_000 + 1000 + 60_000 + 10_000)
    // v1: (10*1000 + 10*2000)/20 = 1500, then (20*1500 + 20*3000)/40 = 2250
    expect(await state(v1?.id as string)).toEqual({
      cost: 2250,
      balance: 40_000,
    })
    expect(await state(kg?.id as string)).toEqual({ cost: 4000, balance: 2500 })
    expect(res.json().costChanges).toContainEqual({
      variantId: v1?.id,
      fromCents: 1000,
      toCents: 2250,
    })
  })

  it('rejects bad input without changing anything', async () => {
    const [v] = await makeVariants(a.manager, ['B-1'])
    const [other] = await makeVariants(b.manager, ['B-2'])
    const post = (body: object) => as(app, a.manager).post('/purchases', body)
    const line = { variantId: v?.id, quantityMilli: 1000, unitCostCents: 100 }

    expect((await post({ items: [] })).statusCode).toBe(400)
    expect(
      (await post({ items: [{ ...line, quantityMilli: 0 }] })).statusCode,
    ).toBe(400)
    expect(
      (await post({ items: [{ ...line, unitCostCents: -1 }] })).statusCode,
    ).toBe(400)
    expect(
      (await post({ items: [{ ...line, quantityMilli: 1500 }] })).statusCode,
    ).toBe(400)
    expect(
      (await post({ items: [line], receivedAt: '2999-01-01T00:00:00.000Z' }))
        .statusCode,
    ).toBe(400)
    expect(
      (
        await post({
          items: [
            {
              ...line,
              quantityMilli: 2_000_000_000,
              unitCostCents: 100_000_000,
            },
          ],
        })
      ).statusCode,
    ).toBe(400)
    // Another store's variant and supplier look like they do not exist.
    expect(
      (await post({ items: [{ ...line, variantId: other?.id }] })).statusCode,
    ).toBe(404)
    const foreign = (
      await as(app, b.manager).post('/suppliers', { name: 'Theirs' })
    ).json()
    expect(
      (await post({ items: [line], supplierId: foreign.id })).statusCode,
    ).toBe(404)
    // One bad line voids the whole receipt.
    expect(
      (await post({ items: [line, { ...line, variantId: other?.id }] }))
        .statusCode,
    ).toBe(404)

    const archived = (
      await as(app, a.manager).post('/suppliers', { name: 'Old' })
    ).json()
    await as(app, a.manager).post(`/suppliers/${archived.id}/archive`)
    expect(
      (await post({ items: [line], supplierId: archived.id })).statusCode,
    ).toBe(409)

    expect(await prisma.purchases.count()).toBe(0)
    expect(await prisma.purchaseItems.count()).toBe(0)
    expect(
      await prisma.stockMovements.count({ where: { type: 'PURCHASE' } }),
    ).toBe(0)
    expect(await state(v?.id as string)).toEqual({
      cost: 1000,
      balance: 10_000,
    })
  })

  it('rolls everything back when a later line fails', async () => {
    const [v] = await makeVariants(a.manager, ['R-1'])
    // Sorted by variant id, the huge line may come before or after: force overflow.
    await prisma.stockLevels.update({
      where: { variantId: v?.id },
      data: { quantityMilli: 2_147_483_000 },
    })
    const res = await as(app, a.manager).post('/purchases', {
      items: [{ variantId: v?.id, quantityMilli: 10_000, unitCostCents: 1 }],
    })
    expect(res.statusCode).toBe(409)
    expect(await prisma.purchases.count()).toBe(0)
    expect(await prisma.purchaseItems.count()).toBe(0)
    expect((await state(v?.id as string)).cost).toBe(1000)
  })

  it('two receipts of one variant at once equal the sequential result', async () => {
    const [v] = await makeVariants(a.manager, ['C-1'])
    const receipt = (qty: number, cost: number) =>
      as(app, a.manager).post('/purchases', {
        items: [{ variantId: v?.id, quantityMilli: qty, unitCostCents: cost }],
      })
    const results = await Promise.all([
      receipt(10_000, 2000),
      receipt(10_000, 4000),
      receipt(20_000, 1000),
    ])
    expect(results.map(r => r.statusCode)).toEqual([201, 201, 201])
    const final = await state(v?.id as string)
    expect(final.balance).toBe(50_000)
    // Stock value is conserved whatever the order: 10*1000 + 10*2000 + 10*4000 + 20*1000
    // is 90000 over 50 units = 1800, up to rounding of the chained averages.
    expect(Math.abs(final.cost - 1800)).toBeLessThanOrEqual(2)

    // The ledger is consistent: balances chain with no gaps or repeats.
    const moves = await prisma.stockMovements.findMany({
      where: { variantId: v?.id, type: 'PURCHASE' },
      orderBy: { balanceAfterMilli: 'asc' },
    })
    expect(moves.map(m => m.balanceAfterMilli)).toEqual([
      10_000 + moves[0]!.quantityMilli,
      10_000 + moves[0]!.quantityMilli + moves[1]!.quantityMilli,
      50_000,
    ])
    expect(new Set(moves.map(m => m.purchaseItemId)).size).toBe(3)
  })

  it('concurrent receipts on overlapping variants do not deadlock', async () => {
    const [x, y] = await makeVariants(a.manager, ['D-1', 'D-2'])
    const forward = [x, y].map(v => ({
      variantId: v?.id,
      quantityMilli: 1000,
      unitCostCents: 1500,
    }))
    const backward = [...forward].reverse()
    const results = await Promise.all(
      [forward, backward, forward, backward].map(items =>
        as(app, a.manager).post('/purchases', { items }),
      ),
    )
    expect(results.map(r => r.statusCode)).toEqual([201, 201, 201, 201])
    expect((await state(x?.id as string)).balance).toBe(14_000)
    expect((await state(y?.id as string)).balance).toBe(14_000)
  })

  it('lists and shows purchases, scoped by store and filters', async () => {
    const [v] = await makeVariants(a.manager, ['L-1'])
    const [w] = await makeVariants(b.manager, ['L-2'])
    const sup = (
      await as(app, a.manager).post('/suppliers', { name: 'S' })
    ).json()
    const mk = (extra: object) =>
      as(app, a.manager).post('/purchases', {
        items: [{ variantId: v?.id, quantityMilli: 1000, unitCostCents: 1000 }],
        ...extra,
      })
    const p1 = (await mk({ receivedAt: '2026-11-01T10:00:00.000Z' })).json()
    const p2 = (
      await mk({ receivedAt: '2026-12-01T10:00:00.000Z', supplierId: sup.id })
    ).json()
    await as(app, b.manager).post('/purchases', {
      items: [{ variantId: w?.id, quantityMilli: 1000, unitCostCents: 1000 }],
    })

    const list = (await as(app, a.owner).get('/purchases')).json()
    expect(list.total).toBe(2)
    expect(list.items.map((i: { id: string }) => i.id)).toEqual([p2.id, p1.id])
    expect(list.items[0]).toMatchObject({ supplierName: 'S', itemsCount: 1 })
    expect(list.items[0].items).toBeUndefined()

    const bySupplier = (
      await as(app, a.owner).get(`/purchases?supplierId=${sup.id}`)
    ).json()
    expect(bySupplier.items.map((i: { id: string }) => i.id)).toEqual([p2.id])
    const byDate = (
      await as(app, a.owner).get(
        `/purchases?from=${encodeURIComponent('2026-10-01T00:00:00.000Z')}&to=${encodeURIComponent('2026-11-15T00:00:00.000Z')}`,
      )
    ).json()
    expect(byDate.items.map((i: { id: string }) => i.id)).toEqual([p1.id])

    const detail = await as(app, a.manager).get(`/purchases/${p2.id}`)
    expect(detail.statusCode).toBe(200)
    expect(detail.json().items[0]).toMatchObject({
      sku: 'L-1',
      productName: 'Thing L-1',
    })
    // Another store: not found, and its own list shows only its own purchase.
    expect((await as(app, b.owner).get(`/purchases/${p2.id}`)).statusCode).toBe(
      404,
    )
    expect((await as(app, b.owner).get('/purchases')).json().total).toBe(1)
  })

  it('is closed to cashiers on every route, so no cost reaches them', async () => {
    const [v] = await makeVariants(a.manager, ['A-1'])
    const made = (
      await as(app, a.manager).post('/purchases', {
        items: [{ variantId: v?.id, quantityMilli: 1000, unitCostCents: 1000 }],
      })
    ).json()
    const cashier = as(app, a.cashier)
    expect(
      (
        await cashier.post('/purchases', {
          items: [
            { variantId: v?.id, quantityMilli: 1000, unitCostCents: 1000 },
          ],
        })
      ).statusCode,
    ).toBe(403)
    expect((await cashier.get('/purchases')).statusCode).toBe(403)
    expect((await cashier.get(`/purchases/${made.id}`)).statusCode).toBe(403)
    expect((await as(app, a.owner).get('/purchases')).statusCode).toBe(200)
    expect(await prisma.purchases.count()).toBe(1)
  })

  it('a receipt can create an account payable; a resend creates nothing twice', async () => {
    const [v] = await makeVariants(a.manager, ['P-PAY'])
    const supplier = (
      await as(app, a.manager).post('/suppliers', { name: 'Sup' })
    ).json()
    const body = {
      clientRequestId: randomUUID(),
      supplierId: supplier.id,
      invoiceNumber: 'NF-9',
      items: [{ variantId: v?.id, quantityMilli: 2000, unitCostCents: 1500 }],
      payable: { dueDate: '2027-01-15' },
    }
    const first = await as(app, a.manager).post('/purchases', body)
    expect(first.statusCode).toBe(201)
    expect(first.json().payable).toMatchObject({
      dueDate: '2027-01-15',
      amountCents: 3000,
    })
    const entry = await prisma.financialEntries.findFirstOrThrow({
      where: { purchaseId: first.json().id },
      include: { category: true },
    })
    expect(entry).toMatchObject({
      direction: 'PAYABLE',
      status: 'OPEN',
      supplierId: supplier.id,
    })
    expect(entry.category.systemKey).toBe('suppliers')

    const again = await as(app, a.manager).post('/purchases', body)
    expect(again.statusCode).toBe(200)
    expect(again.json().id).toBe(first.json().id)
    expect(again.json().payable.id).toBe(first.json().payable.id)
    expect(await prisma.purchases.count()).toBe(1)
    expect(
      await prisma.financialEntries.count({
        where: { purchaseId: entry.purchaseId },
      }),
    ).toBe(1)
    expect((await state(v?.id ?? '')).balance).toBe(12_000)

    // custom amount; no payable when not asked for
    const custom = await as(app, a.manager).post('/purchases', {
      items: [{ variantId: v?.id, quantityMilli: 1000, unitCostCents: 1000 }],
      payable: { dueDate: '2027-02-01', amountCents: 1200 },
    })
    expect(custom.json().payable.amountCents).toBe(1200)
    const none = await as(app, a.manager).post('/purchases', {
      items: [{ variantId: v?.id, quantityMilli: 1000, unitCostCents: 1000 }],
    })
    expect(none.json().payable).toBeNull()
  })
})
