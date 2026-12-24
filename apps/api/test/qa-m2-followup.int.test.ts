import type { FastifyInstance } from 'fastify'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// Storage settings are read when the env module loads, so set them first.
vi.hoisted(() => {
  process.env.S3_BUCKET = 'test-bucket'
  process.env.S3_ACCESS_KEY = 'test-access'
  process.env.S3_SECRET_KEY = 'test-secret'
  process.env.S3_REGION = 'us-east-1'
})

import { prisma } from '@repo/database'
import { buildTestApp } from './helpers/build-app.js'
import { describeDb, resetDb } from './helpers/db.js'
import {
  as,
  createStore,
  installTestSession,
  type Json,
  type TestStore,
} from './helpers/store.js'

describeDb('QA M2 follow-up', () => {
  let app: FastifyInstance
  let a: TestStore
  let product: Json

  beforeEach(async () => {
    app = await buildTestApp()
    installTestSession(app)
    vi.spyOn(
      app.services.storage,
      'assertProductImageContent',
    ).mockResolvedValue()
    await resetDb()
    a = await createStore('Store A')
    product = (
      await as(app, a.owner).post('/products', {
        name: 'Tee',
        variants: [
          { sku: 'T-P', name: 'P', priceCents: 1000 },
          { sku: 'T-M', name: 'M', priceCents: 1000 },
        ],
      })
    ).json() as Json
  })
  afterEach(() => app.close())

  it('purchases name who registered the receipt, in list and detail', async () => {
    const { name } = await prisma.users.findUniqueOrThrow({
      where: { id: a.manager.userId },
    })
    const created = await as(app, a.manager).post('/purchases', {
      items: [
        {
          variantId: product.variants[0].id,
          quantityMilli: 1000,
          unitCostCents: 100,
        },
      ],
    })
    expect(created.statusCode).toBe(201)
    const { id, receivedByName } = created.json() as Json
    expect(receivedByName).toBe(name)
    const list = (await as(app, a.owner).get('/purchases')).json() as Json
    expect(list.items[0].receivedByName).toBe(name)
    const detail = (await as(app, a.owner).get(`/purchases/${id}`)).json()
    expect((detail as Json).receivedByName).toBe(name)
  })

  it('removing a saved photo deletes the file only when nothing uses it', async () => {
    const remove = vi
      .spyOn(app.services.storage, 'deleteProductImage')
      .mockResolvedValue()
    const owner = as(app, a.owner)
    const { key } = (
      await owner.post(`/products/${product.id}/image-upload`, {
        contentType: 'image/png',
      })
    ).json() as Json
    const [first, second] = product.variants
    await owner.put(`/variants/${first.id}/image`, { key })
    await owner.put(`/variants/${second.id}/image`, { key })

    const denied = await as(app, a.cashier).put(`/variants/${first.id}/image`, {
      key: null,
    })
    expect(denied.statusCode).toBe(403)

    await owner.put(`/variants/${first.id}/image`, { key: null })
    expect(remove).not.toHaveBeenCalled()
    await as(app, a.manager).put(`/variants/${second.id}/image`, { key: null })
    expect(remove).toHaveBeenCalledWith(a.organizationId, key)
  })
})
