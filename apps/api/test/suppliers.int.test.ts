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

describeDb('suppliers API (integração)', () => {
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

  it('creates, searches, updates and archives; archived are hidden by default', async () => {
    const created = await as(app, a.manager).post('/suppliers', {
      name: 'Malhas Sul',
      document: '12345678000190',
      email: 'vendas@malhassul.example',
    })
    expect(created.statusCode).toBe(201)
    const id = (created.json() as Json).id

    const found = (await as(app, a.manager)
      .get('/suppliers?q=malhas')
      .then(r => r.json())) as Json
    expect(found.total).toBe(1)

    const updated = await as(app, a.manager).patch(`/suppliers/${id}`, {
      phone: '+55 11 99999-0000',
    })
    expect((updated.json() as Json).phone).toBe('+55 11 99999-0000')

    await as(app, a.manager).post(`/suppliers/${id}/archive`)
    expect(
      (
        (await as(app, a.manager)
          .get('/suppliers')
          .then(r => r.json())) as Json
      ).total,
    ).toBe(0)
    expect(
      (
        (await as(app, a.manager)
          .get('/suppliers?includeArchived=true')
          .then(r => r.json())) as Json
      ).total,
    ).toBe(1)
  })

  it('validates document and email', async () => {
    const badDoc = await as(app, a.manager).post('/suppliers', {
      name: 'X',
      document: '123',
    })
    expect(badDoc.statusCode).toBe(400)
    const badEmail = await as(app, a.manager).post('/suppliers', {
      name: 'X',
      email: 'nope',
    })
    expect(badEmail.statusCode).toBe(400)
  })

  it('cashiers have no access to suppliers', async () => {
    expect((await as(app, a.cashier).get('/suppliers')).statusCode).toBe(403)
    expect(
      (await as(app, a.cashier).post('/suppliers', { name: 'X' })).statusCode,
    ).toBe(403)
  })

  it('a product can reference a supplier of its own store only', async () => {
    const mine = (await as(app, a.manager)
      .post('/suppliers', { name: 'Mine' })
      .then(r => r.json())) as Json
    const theirs = (await as(app, b.manager)
      .post('/suppliers', { name: 'Theirs' })
      .then(r => r.json())) as Json
    const ok = await as(app, a.manager).post('/products', {
      name: 'P',
      supplierId: mine.id,
      variants: [{ sku: 'P1', priceCents: 100 }],
    })
    expect(ok.statusCode).toBe(201)
    const bad = await as(app, a.manager).post('/products', {
      name: 'P2',
      supplierId: theirs.id,
      variants: [{ sku: 'P2', priceCents: 100 }],
    })
    expect(bad.statusCode).toBe(404)
  })
})
