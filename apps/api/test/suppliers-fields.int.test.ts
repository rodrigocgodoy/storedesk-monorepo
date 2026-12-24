import { prisma } from '@repo/database'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { buildTestApp } from './helpers/build-app.js'
import { describeDb, resetDb } from './helpers/db.js'
import {
  as,
  createStore,
  installTestSession,
  type TestStore,
} from './helpers/store.js'

describeDb('supplier contact fields', () => {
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

  it('stores contact, WhatsApp and lead time and returns them with the counters', async () => {
    const res = await as(app, a.manager).post('/suppliers', {
      name: 'Jeans do Vale',
      document: '00000000000200',
      contactName: 'Rafael Lima',
      whatsapp: '19900000202',
      leadTimeDays: 20,
    })
    expect(res.statusCode).toBe(201)
    expect(res.json()).toMatchObject({
      contactName: 'Rafael Lima',
      whatsapp: '19900000202',
      leadTimeDays: 20,
      productsCount: 0,
      lastPurchaseAt: null,
    })

    const patched = await as(app, a.manager).patch(
      `/suppliers/${res.json().id}`,
      { leadTimeDays: null, contactName: 'Ana' },
    )
    expect(patched.json()).toMatchObject({
      leadTimeDays: null,
      contactName: 'Ana',
    })
  })

  it('validates the new fields', async () => {
    const bad = async (extra: object) =>
      (await as(app, a.manager).post('/suppliers', { name: 'X', ...extra }))
        .statusCode
    expect(await bad({ whatsapp: '(11) 9000' })).toBe(400)
    expect(await bad({ leadTimeDays: -1 })).toBe(400)
    expect(await bad({ leadTimeDays: 1.5 })).toBe(400)
    expect(await bad({ leadTimeDays: 400 })).toBe(400)
  })

  it('counts only the active products of this store and shows the last received purchase', async () => {
    const supplier = (
      await as(app, a.manager).post('/suppliers', { name: 'Sup A' })
    ).json()
    const product = (name: string, sku: string) =>
      as(app, a.manager).post('/products', {
        name,
        unit: 'UNIT',
        supplierId: supplier.id,
        variants: [{ sku, priceCents: 1000 }],
      })
    expect((await product('P1', 'S-1')).statusCode).toBe(201)
    const second = (await product('P2', 'S-2')).json()
    await prisma.products.update({
      where: { id: second.id },
      data: { isActive: false },
    })
    const received = new Date('2026-12-12T10:00:00.000Z')
    await prisma.purchases.create({
      data: {
        organizationId: a.organizationId,
        supplierId: supplier.id,
        status: 'RECEIVED',
        receivedAt: received,
        createdById: a.manager.userId,
      },
    })
    // A draft never counts as a received purchase.
    await prisma.purchases.create({
      data: {
        organizationId: a.organizationId,
        supplierId: supplier.id,
        status: 'DRAFT',
        createdById: a.manager.userId,
      },
    })

    const list = await as(app, a.owner).get('/suppliers')
    expect(list.json().items[0]).toMatchObject({
      productsCount: 1,
      lastPurchaseAt: received.toISOString(),
    })
    // Another store sees none of it.
    const other = await as(app, b.owner).get('/suppliers')
    expect(other.json().items).toEqual([])
    expect((await as(app, b.owner).get(`/suppliers`)).json().total).toBe(0)
  })
})
