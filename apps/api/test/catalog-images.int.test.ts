import type { FastifyInstance } from 'fastify'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// Storage settings are read when the env module loads, so set them first.
vi.hoisted(() => {
  process.env.S3_BUCKET = 'test-bucket'
  process.env.S3_ACCESS_KEY = 'test-access'
  process.env.S3_SECRET_KEY = 'test-secret'
  process.env.S3_REGION = 'us-east-1'
  process.env.S3_PUBLIC_URL = 'https://cdn.test'
  process.env.PRODUCT_IMAGE_MAX_BYTES = '1048576'
})

import { buildTestApp } from './helpers/build-app.js'
import { describeDb, resetDb } from './helpers/db.js'
import {
  as,
  createStore,
  installTestSession,
  type Json,
  type TestStore,
} from './helpers/store.js'

describeDb('product and variant photos', () => {
  let app: FastifyInstance
  let a: TestStore
  let b: TestStore
  let product: Json

  beforeEach(async () => {
    app = await buildTestApp()
    installTestSession(app)
    // No real bucket here: the content check has its own tests (M1).
    vi.spyOn(
      app.services.storage,
      'assertProductImageContent',
    ).mockResolvedValue()
    await resetDb()
    a = await createStore('Store A')
    b = await createStore('Store B')
    product = (
      await as(app, a.owner).post('/products', {
        name: 'Photo tee',
        variants: [{ sku: 'PH-1', priceCents: 1000 }],
      })
    ).json() as Json
  })
  afterEach(() => app.close())

  const upload = (who: TestStore['owner'], id: string, contentType: string) =>
    as(app, who).post(`/products/${id}/image-upload`, { contentType })

  it('presigns a POST limited to the product prefix, type and size', async () => {
    const res = await upload(a.manager, product.id, 'image/webp')
    expect(res.statusCode).toBe(200)
    const body = res.json() as Json
    expect(body.key).toMatch(
      new RegExp(
        `^stores/${a.organizationId}/products/${product.id}/[0-9a-f-]{36}\\.webp$`,
      ),
    )
    expect(body.maxBytes).toBe(1_048_576)
    expect(body.publicUrl).toBe(`https://cdn.test/${body.key}`)
    expect(JSON.stringify(body.fields)).toContain('image/webp')
    // the policy is signed: it carries the size limit
    const policy = JSON.parse(
      Buffer.from(body.fields.Policy, 'base64').toString(),
    ) as { conditions: unknown[] }
    expect(policy.conditions).toContainEqual([
      'content-length-range',
      1,
      1_048_576,
    ])
  })

  it('refuses types other than png, jpeg and webp', async () => {
    for (const type of ['image/gif', 'image/svg+xml', 'application/pdf']) {
      expect((await upload(a.owner, product.id, type)).statusCode).toBe(400)
    }
  })

  it('cashier gets 403; another store gets 404', async () => {
    expect((await upload(a.cashier, product.id, 'image/png')).statusCode).toBe(
      403,
    )
    expect((await upload(b.owner, product.id, 'image/png')).statusCode).toBe(
      404,
    )
  })

  it('sets the product photo and exposes imageUrl; null removes it', async () => {
    const { key } = (
      await upload(a.owner, product.id, 'image/jpeg')
    ).json() as Json
    const set = await as(app, a.owner).put(`/products/${product.id}/image`, {
      key,
    })
    expect(set.statusCode).toBe(200)
    const body = set.json() as Json
    expect(body.imageKey).toBe(key)
    expect(body.imageUrl).toBe(`https://cdn.test/${key}`)
    // the cashier sees the photo too
    const seen = (
      await as(app, a.cashier).get(`/products/${product.id}`)
    ).json() as Json
    expect(seen.imageUrl).toBe(`https://cdn.test/${key}`)

    const cleared = await as(app, a.owner).put(
      `/products/${product.id}/image`,
      { key: null },
    )
    expect((cleared.json() as Json).imageKey).toBeNull()
  })

  it('sets a variant photo; a key from another product or store is refused', async () => {
    const variantId = product.variants[0].id
    const { key } = (
      await upload(a.owner, product.id, 'image/png')
    ).json() as Json
    const ok = await as(app, a.owner).put(`/variants/${variantId}/image`, {
      key,
    })
    expect(ok.statusCode).toBe(200)
    expect((ok.json() as Json).variants[0].imageKey).toBe(key)

    const other = (
      await as(app, a.owner).post('/products', {
        name: 'Other',
        variants: [{ sku: 'OT-1', priceCents: 1 }],
      })
    ).json() as Json
    const foreign = (
      await upload(a.owner, other.id, 'image/png')
    ).json() as Json
    for (const bad of [
      foreign.key,
      'stores/x/products/y/z.png',
      '../etc/passwd',
    ]) {
      expect(
        (
          await as(app, a.owner).put(`/variants/${variantId}/image`, {
            key: bad,
          })
        ).statusCode,
      ).toBe(400)
      expect(
        (
          await as(app, a.owner).put(`/products/${product.id}/image`, {
            key: bad,
          })
        ).statusCode,
      ).toBe(400)
    }
    // store B cannot touch A's variant even with a well-formed key
    expect(
      (await as(app, b.owner).put(`/variants/${variantId}/image`, { key }))
        .statusCode,
    ).toBe(404)
    expect(
      (await as(app, a.cashier).put(`/variants/${variantId}/image`, { key }))
        .statusCode,
    ).toBe(403)
  })
})
