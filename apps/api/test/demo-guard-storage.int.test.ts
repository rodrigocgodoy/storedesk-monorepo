import { S3Client } from '@aws-sdk/client-s3'
import type { FastifyInstance } from 'fastify'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Storage settings are read when the env module loads, so set them first.
vi.hoisted(() => {
  process.env.S3_BUCKET = 'test-bucket'
  process.env.S3_ACCESS_KEY = 'test-access'
  process.env.S3_SECRET_KEY = 'test-secret'
  process.env.S3_REGION = 'us-east-1'
  process.env.S3_PUBLIC_URL = 'https://cdn.test'
  process.env.PRODUCT_IMAGE_MAX_BYTES = '5242880'
})

import {
  DEMO_UPLOADS_PER_DAY,
  resetDemoUploadCounters,
} from '@/modules/demo/uploads.js'
import { StorageService } from '@/modules/storage/service.js'
import { env } from '@/utils/environment.js'
import { buildTestApp } from './helpers/build-app.js'
import { describeDb, resetDb } from './helpers/db.js'
import {
  as,
  createStore,
  installTestSession,
  type Json,
  type TestStore,
} from './helpers/store.js'

const original = env.DEMO_MODE
const originalTrustProxy = env.TRUST_PROXY
const setTrustProxy = (on: boolean) => {
  ;(env as { TRUST_PROXY: boolean }).TRUST_PROXY = on
}
const setDemo = (on: boolean) => {
  ;(env as { DEMO_MODE: boolean }).DEMO_MODE = on
}

describeDb('demo uploads: images only, 2 MB, daily cap per address', () => {
  let app: FastifyInstance
  let a: TestStore
  let product: Json

  beforeEach(async () => {
    app = await buildTestApp()
    installTestSession(app)
    resetDemoUploadCounters()
    await resetDb()
    a = await createStore('Store A')
    product = (
      await as(app, a.owner).post('/products', {
        name: 'Photo tee',
        variants: [{ sku: 'PH-1', priceCents: 1000 }],
      })
    ).json() as Json
  })
  afterEach(async () => {
    setDemo(original)
    setTrustProxy(originalTrustProxy)
    await app.close()
  })

  const upload = (contentType = 'image/png') =>
    as(app, a.manager).post(`/products/${product.id}/image-upload`, {
      contentType,
    })

  it('on: the size limit is 2 MB even if the server allows more', async () => {
    setDemo(true)
    const res = await upload()
    expect(res.statusCode).toBe(200)
    expect((res.json() as Json).maxBytes).toBe(2_097_152)
    // the signed policy carries the same limit
    const policy = JSON.parse(
      Buffer.from((res.json() as Json).fields.Policy, 'base64').toString(),
    )
    expect(JSON.stringify(policy.conditions)).toContain('2097152')
  })

  it('off: the configured limit is untouched', async () => {
    setDemo(false)
    expect(((await upload()).json() as Json).maxBytes).toBe(5_242_880)
  })

  it('on: only images (a PDF is refused)', async () => {
    setDemo(true)
    const res = await as(app, a.manager).post(
      `/products/${product.id}/image-upload`,
      { contentType: 'application/pdf' },
    )
    expect(res.statusCode).toBeGreaterThanOrEqual(400)
    expect(res.statusCode).toBeLessThan(500)
  })

  it('on: the daily cap per address answers 429 demo_upload_limit; off: no cap', async () => {
    setDemo(true)
    // The API is behind the proxy in the deploy: the address comes from X-Forwarded-For.
    setTrustProxy(true)
    for (let i = 0; i < DEMO_UPLOADS_PER_DAY; i++) {
      expect((await upload()).statusCode).toBe(200)
    }
    const over = await upload()
    expect(over.statusCode).toBe(429)
    expect(over.json()).toMatchObject({ code: 'demo_upload_limit' })
    expect((over.json() as Json).detail).toContain('Daily upload limit')

    // another address is not affected
    const other = await app.inject({
      method: 'POST',
      url: `/products/${product.id}/image-upload`,
      headers: {
        'x-test-user': a.manager.userId,
        'x-test-org': a.manager.organizationId,
        'x-forwarded-for': '203.0.113.9',
      },
      payload: { contentType: 'image/png' },
    })
    expect(other.statusCode).toBe(200)

    setDemo(false)
    expect((await upload()).statusCode).toBe(200)
  })
})

describe('demo reset: bucket cleanup', () => {
  it('deletes every stores/ and avatars/ file that is not kept, nothing else', async () => {
    const calls: { name: string; input: Record<string, unknown> }[] = []
    vi.spyOn(S3Client.prototype, 'send').mockImplementation((async (command: {
      constructor: { name: string }
      input: Record<string, unknown>
    }) => {
      calls.push({ name: command.constructor.name, input: command.input })
      if (command.constructor.name === 'ListObjectsV2Command') {
        const prefix = command.input.Prefix as string
        return prefix === 'stores/'
          ? {
              Contents: [
                { Key: 'stores/org/products/p/seed.jpg' },
                { Key: 'stores/org/products/p/visitor.png' },
              ],
              IsTruncated: false,
            }
          : { Contents: [{ Key: 'avatars/u/me.png' }], IsTruncated: false }
      }
      return {}
    }) as never)

    const deleted = await new StorageService().pruneExcept(
      new Set(['stores/org/products/p/seed.jpg']),
    )
    expect(deleted).toBe(2)
    const removed = calls
      .filter(c => c.name === 'DeleteObjectsCommand')
      .flatMap(c =>
        (c.input.Delete as { Objects: { Key: string }[] }).Objects.map(
          o => o.Key,
        ),
      )
    expect(removed.sort()).toEqual([
      'avatars/u/me.png',
      'stores/org/products/p/visitor.png',
    ])
    vi.restoreAllMocks()
  })
})
