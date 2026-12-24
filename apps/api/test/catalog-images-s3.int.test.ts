import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  CreateBucketCommand,
  PutBucketPolicyCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { prisma } from '@repo/database'
import type { FastifyInstance } from 'fastify'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

/**
 * Real upload against an S3-compatible server (the ephemeral MinIO that
 * `pnpm test:db` starts): presign -> multipart POST -> PUT image -> GET
 * imageUrl, plus the demo seed's photo upload. Runs only with
 * `TEST_S3_ENDPOINT`; otherwise the block is skipped.
 */
const endpoint = process.env.TEST_S3_ENDPOINT ?? ''
const BUCKET = 'storedesk-test'

// Storage settings are read when the env module loads, so set them first.
vi.hoisted(() => {
  const endpoint = process.env.TEST_S3_ENDPOINT ?? ''
  if (endpoint) {
    process.env.S3_ENDPOINT = endpoint
    process.env.S3_ACCESS_KEY = 'minioadmin'
    process.env.S3_SECRET_KEY = 'minioadmin'
    process.env.S3_BUCKET = 'storedesk-test'
    process.env.S3_REGION = 'us-east-1'
    process.env.S3_PUBLIC_URL = `${endpoint}/storedesk-test`
    process.env.PRODUCT_IMAGE_MAX_BYTES = '65536'
  }
})

import { attachSeedImages } from '@repo/database/seed-images'
import { buildTestApp } from './helpers/build-app.js'
import { resetDb } from './helpers/db.js'
import {
  as,
  createStore,
  installTestSession,
  type Json,
  type TestStore,
} from './helpers/store.js'

// 1x1 PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64',
)

const s3 = new S3Client({
  region: 'us-east-1',
  endpoint,
  forcePathStyle: true,
  credentials: { accessKeyId: 'minioadmin', secretAccessKey: 'minioadmin' },
})

/** Browser-style upload: multipart POST, fields first, file last. */
async function postToBucket(
  presign: Json,
  body: Buffer,
  contentType: string,
): Promise<Response> {
  const form = new FormData()
  for (const [name, value] of Object.entries(presign.fields as Json)) {
    form.append(name, value as string)
  }
  form.append('file', new Blob([new Uint8Array(body)], { type: contentType }))
  return fetch(presign.url, { method: 'POST', body: form })
}

const describeS3 = endpoint ? describe : describe.skip

describeS3('product photos against a real S3 (MinIO)', () => {
  let app: FastifyInstance
  let store: TestStore
  let product: Json

  beforeAll(async () => {
    await s3.send(new CreateBucketCommand({ Bucket: BUCKET })).catch(() => {})
    // same rule as docker-compose's minio-init: anonymous read on `stores/`
    await s3.send(
      new PutBucketPolicyCommand({
        Bucket: BUCKET,
        Policy: JSON.stringify({
          Version: '2012-10-17',
          Statement: [
            {
              Effect: 'Allow',
              Principal: '*',
              Action: ['s3:GetObject'],
              Resource: [`arn:aws:s3:::${BUCKET}/stores/*`],
            },
          ],
        }),
      }),
    )
  })
  afterAll(() => s3.destroy())

  beforeEach(async () => {
    app = await buildTestApp()
    installTestSession(app)
    await resetDb()
    store = await createStore('S3 Store')
    product = (
      await as(app, store.owner).post('/products', {
        name: 'Camiseta Básica',
        variants: [
          {
            sku: 'CB-AZ',
            name: 'Azul',
            priceCents: 1000,
            attributes: { color: 'Azul' },
          },
          {
            sku: 'CB-PR',
            name: 'Preta',
            priceCents: 1000,
            attributes: { color: 'Preta' },
          },
        ],
      })
    ).json() as Json
  })
  afterEach(() => app.close())

  it('uploads through the presigned POST and serves it from imageUrl', async () => {
    const presign = (
      await as(app, store.manager).post(
        `/products/${product.id}/image-upload`,
        {
          contentType: 'image/png',
        },
      )
    ).json() as Json

    const posted = await postToBucket(presign, PNG, 'image/png')
    expect(posted.status).toBe(204)

    const set = await as(app, store.manager).put(
      `/products/${product.id}/image`,
      {
        key: presign.key,
      },
    )
    expect(set.statusCode).toBe(200)

    const seen = (
      await as(app, store.cashier).get(`/products/${product.id}`)
    ).json() as Json
    expect(seen.imageUrl).toBe(`${endpoint}/${BUCKET}/${presign.key}`)

    const served = await fetch(seen.imageUrl)
    expect(served.status).toBe(200)
    expect(served.headers.get('content-type')).toBe('image/png')
    expect(Buffer.from(await served.arrayBuffer()).equals(PNG)).toBe(true)
  })

  it('removing a saved photo deletes the file from the bucket', async () => {
    const presign = (
      await as(app, store.owner).post(`/products/${product.id}/image-upload`, {
        contentType: 'image/png',
      })
    ).json() as Json
    await postToBucket(presign, PNG, 'image/png')
    const url = `${endpoint}/${BUCKET}/${presign.key}`
    const put = (key: string | null) =>
      as(app, store.owner).put(`/products/${product.id}/image`, { key })
    expect((await put(presign.key)).statusCode).toBe(200)
    expect((await fetch(url)).status).toBe(200)

    expect((await put(null)).statusCode).toBe(200)
    expect((await fetch(url)).status).toBe(404)
  })

  it('M1: a file that is not an image is refused by content and removed', async () => {
    const presign = (
      await as(app, store.owner).post(`/products/${product.id}/image-upload`, {
        contentType: 'image/png',
      })
    ).json() as Json
    const posted = await postToBucket(
      presign,
      Buffer.from('this is text, not a png'),
      'image/png',
    )
    expect(posted.status).toBe(204)

    const res = await as(app, store.owner).put(
      `/products/${product.id}/image`,
      {
        key: presign.key,
      },
    )
    expect(res.statusCode).toBe(400)
    const seen = (
      await as(app, store.owner).get(`/products/${product.id}`)
    ).json() as Json
    expect(seen.imageUrl).toBeNull()
    // nothing broken stays in the bucket
    expect((await fetch(`${endpoint}/${BUCKET}/${presign.key}`)).status).toBe(
      404,
    )

    // a key that never received a file is refused too
    const never = (
      await as(app, store.owner).post(`/products/${product.id}/image-upload`, {
        contentType: 'image/png',
      })
    ).json() as Json
    const missing = await as(app, store.owner).put(
      `/products/${product.id}/image`,
      { key: never.key },
    )
    expect(missing.statusCode).toBe(400)
  })

  it('the storage itself refuses a wrong type and an oversized file', async () => {
    const presign = (
      await as(app, store.owner).post(`/products/${product.id}/image-upload`, {
        contentType: 'image/png',
      })
    ).json() as Json

    // the policy pins Content-Type: tampering with the signed field is refused
    const tampered = {
      ...presign,
      fields: { ...presign.fields, 'Content-Type': 'image/jpeg' },
    }
    const wrongType = await postToBucket(tampered, PNG, 'image/jpeg')
    expect(wrongType.status).toBe(403)

    const tooBig = await postToBucket(
      presign,
      Buffer.alloc(65_537, 1),
      'image/png',
    )
    expect(tooBig.status).toBe(400)
    const empty = await postToBucket(presign, Buffer.alloc(0), 'image/png')
    expect(empty.status).toBe(400)
  })

  it('does not serve anything outside stores/ anonymously', async () => {
    const res = await fetch(`${endpoint}/${BUCKET}/avatars/someone/x.png`)
    expect(res.status).toBe(403)
  })

  describe('demo seed photos', () => {
    let dir: string
    beforeEach(async () => {
      dir = await mkdtemp(path.join(tmpdir(), 'seed-photos-'))
      await writeFile(path.join(dir, 'camiseta-basica.png'), PNG)
      await writeFile(
        path.join(dir, 'camiseta-basica--azul.png'),
        Buffer.concat([PNG, Buffer.from([0])]),
      )
      await writeFile(path.join(dir, 'produto-que-nao-existe.png'), PNG)
      await mkdir(path.join(dir, '_unassigned'))
      await writeFile(path.join(dir, '_unassigned', 'saia.png'), PNG)
    })
    afterEach(() => rm(dir, { recursive: true, force: true }))

    const run = () =>
      attachSeedImages({
        prisma: prisma as never,
        organizationId: store.organizationId,
        dir,
        s3: {
          endpoint,
          region: 'us-east-1',
          accessKeyId: 'minioadmin',
          secretAccessKey: 'minioadmin',
          bucket: BUCKET,
        },
      })

    it('sets product and per-color variant images, and a second run uploads nothing', async () => {
      const first = await run()
      expect(first).toEqual({
        uploaded: 2,
        unchanged: 0,
        unmatched: ['produto-que-nao-existe.png'],
      })

      const seen = (
        await as(app, store.owner).get(`/products/${product.id}`)
      ).json() as Json
      expect(seen.imageUrl).toContain(`/products/${product.id}/`)
      const azul = seen.variants.find((v: Json) => v.sku === 'CB-AZ')
      const preta = seen.variants.find((v: Json) => v.sku === 'CB-PR')
      expect(azul.imageKey).toMatch(/\.png$/)
      expect(azul.imageKey).not.toBe(seen.imageKey)
      expect(preta.imageKey).toBeNull()
      for (const url of [seen.imageUrl, azul.imageUrl]) {
        expect((await fetch(url)).status).toBe(200)
      }

      const second = await run()
      expect(second.uploaded).toBe(0)
      expect(second.unchanged).toBe(2)
      const again = (
        await as(app, store.owner).get(`/products/${product.id}`)
      ).json() as Json
      expect(again.imageKey).toBe(seen.imageKey)
    })

    it('uploads again when the photo file changes', async () => {
      await run()
      await writeFile(
        path.join(dir, 'camiseta-basica.png'),
        Buffer.concat([PNG, Buffer.from([1, 2])]),
      )
      const again = await run()
      expect(again.uploaded).toBe(1)
    })
  })
})
