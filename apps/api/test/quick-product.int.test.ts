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

describeDb('quick product registration', () => {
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

  const body = {
    name: 'Bala de goma',
    priceCents: 250,
    barcode: '7891234567895',
  }

  it('one request is enough: product, variant, barcode and zero stock', async () => {
    const res = await as(app, a.manager).post('/products/quick', body)
    expect(res.statusCode).toBe(201)
    const product = res.json() as Json
    expect(product).toMatchObject({ name: 'Bala de goma', unit: 'UNIT' })
    expect(product.variants[0]).toMatchObject({
      sku: '7891234567895',
      priceCents: 250,
      barcodes: [expect.objectContaining({ code: '7891234567895' })],
    })
    // the scanner finds it straight away
    const found = await as(app, a.cashier).get('/barcodes/7891234567895')
    expect(found.statusCode).toBe(200)
  })

  it('weighed products use the KG unit', async () => {
    const res = await as(app, a.owner).post('/products/quick', {
      ...body,
      unit: 'KG',
    })
    expect(res.statusCode).toBe(201)
    expect((res.json() as Json).unit).toBe('KG')
  })

  it('a barcode already in the store is a 409; another store can reuse it', async () => {
    expect(
      (await as(app, a.manager).post('/products/quick', body)).statusCode,
    ).toBe(201)
    const again = await as(app, a.manager).post('/products/quick', body)
    expect(again.statusCode).toBe(409)
    expect(
      (await as(app, b.manager).post('/products/quick', body)).statusCode,
    ).toBe(201)
  })

  it('a SKU already used by another product gets a numeric suffix', async () => {
    await as(app, a.manager).post('/products', {
      name: 'Manual',
      variants: [{ sku: '7891234567895', priceCents: 100 }],
    })
    const res = await as(app, a.manager).post('/products/quick', body)
    expect(res.statusCode).toBe(201)
    expect((res.json() as Json).variants[0].sku).toBe('7891234567895-2')
  })

  it('rejects bad input and roles without catalog create', async () => {
    expect(
      (await as(app, a.manager).post('/products/quick', { ...body, name: '' }))
        .statusCode,
    ).toBe(400)
    expect(
      (
        await as(app, a.manager).post('/products/quick', {
          ...body,
          priceCents: -1,
        })
      ).statusCode,
    ).toBe(400)
    expect(
      (await as(app, a.cashier).post('/products/quick', body)).statusCode,
    ).toBe(403)
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/products/quick',
          payload: body,
        })
      ).statusCode,
    ).toBe(401)
  })
})
