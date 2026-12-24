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

/** A product with one variant holding `quantity` units, minimum 2. */
const product = (name: string, sku: string, quantity: number) => ({
  name,
  unit: 'UNIT',
  variants: [
    {
      sku,
      priceCents: 1000,
      costCents: 400,
      minStockMilli: 2000,
      attributes: { color: 'Blue' },
      openingStockMilli: quantity,
    },
  ],
})

describeDb('back office reads (integration)', () => {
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

  const create = async (body: object) => {
    const res = await as(app, a.manager).post('/products', body)
    expect(res.statusCode).toBe(201)
    return res.json() as Json
  }

  const seed = async () => {
    await create(product('Alpha', 'OK', 9000))
    await create(product('Bravo', 'LOW', 2000))
    await create(product('Charlie', 'OUT', 0))
  }

  it('filters products by stock state', async () => {
    await seed()
    for (const [state, name] of [
      ['ok', 'Alpha'],
      ['low', 'Bravo'],
      ['out', 'Charlie'],
    ]) {
      const res = await as(app, a.manager).get(`/products?stockState=${state}`)
      const body = res.json() as Json
      expect(body.total).toBe(1)
      expect(body.items[0].name).toBe(name)
    }
  })

  it('orders stock levels by shortage and carries attributes', async () => {
    await seed()
    const res = await as(app, a.manager).get('/stock?sort=shortage')
    const items = (res.json() as Json).items
    expect(items.map((i: Json) => i.sku)).toEqual(['OUT', 'LOW', 'OK'])
    expect(items[0]).toMatchObject({
      attributes: { color: 'Blue' },
      imageUrl: null,
    })
  })

  it('names the variant and the user on each movement', async () => {
    await create(product('Alpha', 'OK', 9000))
    const res = await as(app, a.manager).get('/stock/movements')
    const [movement] = (res.json() as Json).items
    expect(movement).toMatchObject({ productName: 'Alpha', sku: 'OK' })
    expect(typeof movement.userName).toBe('string')
  })

  it('restores an archived product, but not variants archived before it', async () => {
    const body = product('Alpha', 'ONE', 1000)
    body.variants.push({ ...body.variants[0]!, sku: 'TWO' })
    const created = await create(body)
    const one = created.variants.find((v: Json) => v.sku === 'ONE')
    await as(app, a.manager).post(`/variants/${one.id}/archive`)
    await as(app, a.manager).post(`/products/${created.id}/archive`)

    const cashier = await as(app, a.cashier).post(
      `/products/${created.id}/restore`,
    )
    expect(cashier.statusCode).toBe(403)

    const res = await as(app, a.manager).post(`/products/${created.id}/restore`)
    expect(res.statusCode).toBe(200)
    const restored = res.json() as Json
    expect(restored.isActive).toBe(true)
    const active = restored.variants.filter((v: Json) => v.isActive)
    expect(active.map((v: Json) => v.sku)).toEqual(['TWO'])
  })
})
