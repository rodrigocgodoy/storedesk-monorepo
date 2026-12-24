import { randomUUID } from 'node:crypto'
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

// Impossible calendar days must be refused, never rolled over to the next month.
const INVALID_DAYS = ['2027-02-30', '2027-04-31', '2027-02-29']

describeDb('calendar days (integration)', () => {
  let app: FastifyInstance
  let a: TestStore

  beforeAll(async () => {
    app = await buildTestApp()
    installTestSession(app)
  })
  afterAll(() => app.close())
  beforeEach(async () => {
    await resetDb()
    a = await createStore('Store A')
  })

  const rentId = async () => {
    const res = await as(app, a.owner).get('/financial-categories')
    const items = (res.json() as Json).items as Json[]
    return items.find(c => c.systemKey === 'rent')?.id as string
  }

  const purchaseBody = async (dueDate: string) => {
    const product = await as(app, a.manager).post('/products', {
      name: `Thing ${randomUUID().slice(0, 6)}`,
      variants: [{ sku: `S-${randomUUID().slice(0, 8)}`, priceCents: 1000 }],
    })
    expect(product.statusCode, product.body).toBe(201)
    const variantId = product.json().variants[0].id
    return {
      clientRequestId: randomUUID(),
      items: [{ variantId, quantityMilli: 1000, unitCostCents: 500 }],
      payable: { dueDate },
    }
  }

  it('purchase payable: refuses non-existent days with a clear message', async () => {
    for (const day of INVALID_DAYS) {
      const res = await as(app, a.manager).post(
        '/purchases',
        await purchaseBody(day),
      )
      expect(res.statusCode, day).toBe(400)
      expect(res.json().errors[0].field).toBe('body.payable.dueDate')
      expect(res.json().errors[0].message).toContain('Invalid date')
    }
    const list = await as(app, a.manager).get('/purchases')
    expect((list.json() as Json).total).toBe(0)
  })

  it('purchase payable: accepts a real day and keeps it as sent', async () => {
    const res = await as(app, a.manager).post(
      '/purchases',
      await purchaseBody('2028-02-29'),
    )
    expect(res.statusCode, res.body).toBe(201)
    expect(res.json().payable.dueDate).toBe('2028-02-29')
  })

  it('financial entries: refuse non-existent days on create and update', async () => {
    const categoryId = await rentId()
    for (const day of INVALID_DAYS) {
      const res = await as(app, a.owner).post('/financial-entries', {
        direction: 'PAYABLE',
        categoryId,
        description: 'Rent',
        amountCents: 3000,
        dueDate: day,
      })
      expect(res.statusCode, day).toBe(400)
    }
    const created = await as(app, a.owner).post('/financial-entries', {
      direction: 'PAYABLE',
      categoryId,
      description: 'Rent',
      amountCents: 3000,
      dueDate: '2027-02-28',
    })
    expect(created.statusCode, created.body).toBe(201)
    for (const day of INVALID_DAYS) {
      const res = await as(app, a.owner).patch(
        `/financial-entries/${created.json().id}`,
        { dueDate: day },
      )
      expect(res.statusCode, day).toBe(400)
    }
  })

  it('period filters refuse non-existent days', async () => {
    for (const day of INVALID_DAYS) {
      const entries = await as(app, a.owner).get(
        `/financial-entries?dueFrom=${day}`,
      )
      expect(entries.statusCode, day).toBe(400)
      const flow = await as(app, a.owner).get(
        `/finance/cash-flow?from=2027-01-01&to=${day}`,
      )
      expect(flow.statusCode, day).toBe(400)
      expect(flow.json().errors[0].message).toContain('Invalid date')
    }
    const ok = await as(app, a.owner).get(
      '/financial-entries?dueFrom=2028-02-29&dueTo=2028-03-01',
    )
    expect(ok.statusCode, ok.body).toBe(200)
  })
})
