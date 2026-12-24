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

describeDb('sale number of a sale sent from the offline queue', () => {
  let app: FastifyInstance
  let a: TestStore
  let variantId: string

  beforeAll(async () => {
    app = await buildTestApp()
    installTestSession(app)
  })
  afterAll(() => app.close())
  beforeEach(async () => {
    await resetDb()
    a = await createStore('A')
    const product = await prisma.products.create({
      data: { organizationId: a.organizationId, name: 'P', unit: 'UNIT' },
    })
    const variant = await prisma.productVariants.create({
      data: {
        organizationId: a.organizationId,
        productId: product.id,
        sku: 'S-1',
        priceCents: 1000,
        costCents: 400,
      },
    })
    variantId = variant.id
    await prisma.stockLevels.create({
      data: {
        organizationId: a.organizationId,
        variantId,
        quantityMilli: 50_000,
      },
    })
    await as(app, a.cashier).post('/cash-sessions', { openingFloatCents: 0 })
  })

  const body = (code: string, origin: 'ONLINE' | 'OFFLINE_SYNC') => ({
    clientRequestId: randomUUID(),
    code,
    origin,
    items: [{ variantId, quantityMilli: 1000, unitPriceCents: 1000 }],
    payments: [{ method: 'CASH', amountCents: 1000 }],
  })

  it('a number taken by another device is replaced by the next free one', async () => {
    const first = await as(app, a.cashier).post(
      '/sales',
      body('C1-000100', 'OFFLINE_SYNC'),
    )
    expect(first.statusCode).toBe(201)
    expect((first.json() as Json).code).toBe('C1-000100')

    // a second device made the same provisional number
    const clash = body('C1-000100', 'OFFLINE_SYNC')
    const second = await as(app, a.cashier).post('/sales', clash)
    expect(second.statusCode).toBe(201)
    expect((second.json() as Json).code).toBe('C1-000101')

    // sending it again is a replay: same sale, same final number
    const again = await as(app, a.cashier).post('/sales', clash)
    expect(again.statusCode).toBe(200)
    expect((again.json() as Json).code).toBe('C1-000101')
    expect(await prisma.sales.count()).toBe(2)
  })

  it('an online sale with a taken number is still refused', async () => {
    await as(app, a.cashier).post('/sales', body('C1-000200', 'ONLINE'))
    const clash = await as(app, a.cashier).post(
      '/sales',
      body('C1-000200', 'ONLINE'),
    )
    expect(clash.statusCode).toBe(409)
    expect(clash.json()).toMatchObject({ code: 'sale_code_taken' })
  })
})
