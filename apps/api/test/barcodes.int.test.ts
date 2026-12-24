import { prisma } from '@repo/database'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  buildInternalEan13,
  isValidGtin,
} from '../src/modules/barcodes/gtin.js'
import { OpenFoodFactsProvider } from '../src/modules/barcodes/openfoodfacts.js'
import {
  type BarcodeProvider,
  type ProviderResult,
  ProviderUnavailable,
} from '../src/modules/barcodes/provider.js'
import { buildTestApp } from './helpers/build-app.js'
import { describeDb, resetDb } from './helpers/db.js'
import {
  as,
  createStore,
  installTestSession,
  type TestStore,
} from './helpers/store.js'

const NUTELLA = '3017620422003'

/** Provider stub: no network. */
class StubProvider implements BarcodeProvider {
  source = 'openfoodfacts'
  calls: string[] = []
  next: ProviderResult | Error = {
    kind: 'found',
    product: {
      name: 'Nutella',
      brand: 'Ferrero',
      imageUrl: 'https://img.test/n.jpg',
    },
  }
  async lookup(code: string) {
    this.calls.push(code)
    if (this.next instanceof Error) throw this.next
    return this.next
  }
}

describeDb('barcode suggestion and generation', () => {
  let app: FastifyInstance
  let a: TestStore
  let b: TestStore
  const stub = new StubProvider()

  beforeAll(async () => {
    app = await buildTestApp()
    installTestSession(app)
  })
  afterAll(() => app.close())
  beforeEach(async () => {
    await resetDb()
    a = await createStore('Store A')
    b = await createStore('Store B')
    stub.calls = []
    stub.next = {
      kind: 'found',
      product: {
        name: 'Nutella',
        brand: 'Ferrero',
        imageUrl: 'https://img.test/n.jpg',
      },
    }
    const svc = app.services.barcodes
    svc.providers = [stub]
    svc.resetLimits()
    svc.settings = () => ({
      enabled: true,
      storeLimitPerMin: 1000,
      outboundLimitPerMin: 1000,
      hitTtlMs: 86_400_000,
      missTtlMs: 3_600_000,
    })
  })

  describe('GET /barcodes/:code/suggestion', () => {
    it('returns a suggestion and then answers from the cache', async () => {
      const first = await as(app, a.manager).get(
        `/barcodes/${NUTELLA}/suggestion`,
      )
      expect(first.statusCode).toBe(200)
      expect(first.json()).toMatchObject({
        code: NUTELLA,
        name: 'Nutella',
        brand: 'Ferrero',
        imageUrl: 'https://img.test/n.jpg',
        source: 'openfoodfacts',
        cached: false,
      })
      expect(first.json().attribution).toContain('Open Database License')

      const second = await as(app, b.owner).get(
        `/barcodes/${NUTELLA}/suggestion`,
      )
      expect(second.statusCode).toBe(200)
      expect(second.json().cached).toBe(true)
      expect(stub.calls).toEqual([NUTELLA])
      // The same product under its GTIN-14 form hits the same cache row.
      const g14 = await as(app, a.owner).get(`/barcodes/0${NUTELLA}/suggestion`)
      expect(g14.json().cached).toBe(true)
      expect(stub.calls).toHaveLength(1)
    })

    it('never creates a product', async () => {
      await as(app, a.manager).get(`/barcodes/${NUTELLA}/suggestion`)
      expect(await prisma.products.count()).toBe(0)
      expect(await prisma.barcodes.count()).toBe(0)
    })

    it('caches misses until their TTL runs out', async () => {
      stub.next = { kind: 'not_found' }
      const miss = await as(app, a.manager).get(
        `/barcodes/${NUTELLA}/suggestion`,
      )
      expect(miss.statusCode).toBe(404)
      await as(app, a.manager).get(`/barcodes/${NUTELLA}/suggestion`)
      expect(stub.calls).toHaveLength(1)

      await prisma.barcodeLookups.updateMany({
        data: { expiresAt: new Date(Date.now() - 1000) },
      })
      stub.next = {
        kind: 'found',
        product: { name: 'Now known', brand: null, imageUrl: null },
      }
      const again = await as(app, a.manager).get(
        `/barcodes/${NUTELLA}/suggestion`,
      )
      expect(again.statusCode).toBe(200)
      expect(again.json()).toMatchObject({
        name: 'Now known',
        brand: null,
        imageUrl: null,
      })
      expect(stub.calls).toHaveLength(2)
    })

    it('answers 503 (never 500) when the public base is down, and does not cache it', async () => {
      stub.next = new ProviderUnavailable('timeout')
      const res = await as(app, a.manager).get(
        `/barcodes/${NUTELLA}/suggestion`,
      )
      expect(res.statusCode).toBe(503)
      expect(await prisma.barcodeLookups.count()).toBe(0)

      stub.next = {
        kind: 'found',
        product: { name: 'Back', brand: null, imageUrl: null },
      }
      const ok = await as(app, a.manager).get(`/barcodes/${NUTELLA}/suggestion`)
      expect(ok.statusCode).toBe(200)
    })

    it('rejects an invalid GTIN with 400 and no provider call', async () => {
      const res = await as(app, a.manager).get(
        '/barcodes/3017620422004/suggestion',
      )
      expect(res.statusCode).toBe(400)
      expect(stub.calls).toHaveLength(0)
    })

    it('answers 404 for restricted-circulation codes without calling the base', async () => {
      for (const code of [buildInternalEan13(5), '2000000000008']) {
        expect(isValidGtin(code)).toBe(true)
        const res = await as(app, a.manager).get(`/barcodes/${code}/suggestion`)
        expect(res.statusCode).toBe(404)
      }
      expect(stub.calls).toHaveLength(0)
    })

    it('is off unless enabled', async () => {
      const svc = app.services.barcodes
      const on = svc.settings
      svc.settings = () => ({ ...on(), enabled: false })
      const res = await as(app, a.manager).get(
        `/barcodes/${NUTELLA}/suggestion`,
      )
      expect(res.statusCode).toBe(503)
      expect(stub.calls).toHaveLength(0)
    })

    it('is for owner and manager only', async () => {
      expect(
        (await as(app, a.cashier).get(`/barcodes/${NUTELLA}/suggestion`))
          .statusCode,
      ).toBe(403)
      expect(
        (await as(app, a.owner).get(`/barcodes/${NUTELLA}/suggestion`))
          .statusCode,
      ).toBe(200)
    })

    it('limits lookups per store, not across stores', async () => {
      const svc = app.services.barcodes
      const base = svc.settings()
      svc.settings = () => ({ ...base, storeLimitPerMin: 2 })
      const codes = [NUTELLA, '96385074', '036000291452']
      const statuses = []
      for (const code of codes) {
        statuses.push(
          (await as(app, a.manager).get(`/barcodes/${code}/suggestion`))
            .statusCode,
        )
      }
      expect(statuses).toEqual([200, 200, 429])
      const other = await as(app, b.manager).get(
        `/barcodes/${codes[2]}/suggestion`,
      )
      expect(other.statusCode).toBe(200)
    })

    it('does not charge the store limit for cached answers', async () => {
      const svc = app.services.barcodes
      const base = svc.settings()
      svc.settings = () => ({ ...base, storeLimitPerMin: 1 })
      for (let i = 0; i < 4; i++) {
        const res = await as(app, a.manager).get(
          `/barcodes/${NUTELLA}/suggestion`,
        )
        expect(res.statusCode).toBe(200)
      }
      expect(stub.calls).toHaveLength(1)
      // The one allowed miss is spent; a new code is refused.
      const other = await as(app, a.manager).get(
        '/barcodes/96385074/suggestion',
      )
      expect(other.statusCode).toBe(429)
    })

    it('limits calls to the public base', async () => {
      const svc = app.services.barcodes
      const base = svc.settings()
      svc.settings = () => ({ ...base, outboundLimitPerMin: 1 })
      const first = await as(app, a.manager).get(
        `/barcodes/${NUTELLA}/suggestion`,
      )
      expect(first.statusCode).toBe(200)
      const second = await as(app, a.manager).get(
        '/barcodes/96385074/suggestion',
      )
      expect(second.statusCode).toBe(503)
      expect(stub.calls).toHaveLength(1)
    })

    it('shares one provider call between concurrent lookups of a code', async () => {
      const results = await Promise.all(
        [a.manager, b.manager, a.owner].map(who =>
          as(app, who).get(`/barcodes/${NUTELLA}/suggestion`),
        ),
      )
      expect(results.map(r => r.statusCode)).toEqual([200, 200, 200])
      expect(stub.calls).toHaveLength(1)
    })
  })

  describe('POST /variants/:variantId/barcodes/generate', () => {
    const makeProduct = async (who: TestStore['manager'], skus: string[]) => {
      const res = await as(app, who).post('/products', {
        name: 'Thing',
        unit: 'UNIT',
        variants: skus.map(sku => ({ sku, priceCents: 1000, costCents: 400 })),
      })
      expect(res.statusCode).toBe(201)
      return res.json().variants as { id: string }[]
    }

    it('creates a valid internal EAN-13 and refuses a second one', async () => {
      const [v] = await makeProduct(a.manager, ['G-1'])
      const res = await as(app, a.manager).post(
        `/variants/${v?.id}/barcodes/generate`,
      )
      expect(res.statusCode).toBe(201)
      const code = res.json().variants[0].barcodes[0].code as string
      expect(code).toMatch(/^040\d{10}$/)
      expect(isValidGtin(code)).toBe(true)
      expect(code).toBe(buildInternalEan13(1))

      const again = await as(app, a.manager).post(
        `/variants/${v?.id}/barcodes/generate`,
      )
      expect(again.statusCode).toBe(409)
    })

    it('is unique per store under concurrency', async () => {
      const variants = await makeProduct(
        a.manager,
        Array.from({ length: 12 }, (_, i) => `C-${i}`),
      )
      const results = await Promise.all(
        variants.map(v =>
          as(app, a.manager).post(`/variants/${v.id}/barcodes/generate`),
        ),
      )
      expect(results.map(r => r.statusCode)).toEqual(variants.map(() => 201))
      const rows = await prisma.barcodes.findMany({
        where: { organizationId: a.organizationId },
      })
      expect(rows).toHaveLength(12)
      expect(new Set(rows.map(r => r.code)).size).toBe(12)
      for (const r of rows) expect(isValidGtin(r.code)).toBe(true)
    })

    it('lets one variant win when requested twice at once', async () => {
      const [v] = await makeProduct(a.manager, ['ONE'])
      const results = await Promise.all(
        [1, 2, 3, 4].map(() =>
          as(app, a.manager).post(`/variants/${v?.id}/barcodes/generate`),
        ),
      )
      expect(results.filter(r => r.statusCode === 201)).toHaveLength(1)
      expect(results.filter(r => r.statusCode === 409)).toHaveLength(3)
      expect(await prisma.barcodes.count({ where: { variantId: v?.id } })).toBe(
        1,
      )
    })

    it('counts per store and skips a code already typed by hand', async () => {
      const [v1] = await makeProduct(a.manager, ['H-1'])
      const [v2] = await makeProduct(b.manager, ['H-2'])
      const first = await as(app, a.manager).post(
        `/variants/${v1?.id}/barcodes/generate`,
      )
      expect(first.json().variants[0].barcodes[0].code).toBe(
        buildInternalEan13(1),
      )
      // Store B has its own sequence: it also starts at serial 1.
      const other = await as(app, b.manager).post(
        `/variants/${v2?.id}/barcodes/generate`,
      )
      expect(other.json().variants[0].barcodes[0].code).toBe(
        buildInternalEan13(1),
      )

      // Someone typed the next serial by hand: the generator moves past it.
      const [v3, v4] = await makeProduct(a.manager, ['H-3', 'H-4'])
      const typed = await as(app, a.manager).post(
        `/variants/${v3?.id}/barcodes`,
        {
          code: buildInternalEan13(2),
        },
      )
      expect(typed.statusCode).toBe(201)
      const res = await as(app, a.manager).post(
        `/variants/${v4?.id}/barcodes/generate`,
      )
      expect(res.statusCode).toBe(201)
      const codes = res
        .json()
        .variants.flatMap((v: { barcodes: { code: string }[] }) =>
          v.barcodes.map(c => c.code),
        )
      expect(codes).toContain(buildInternalEan13(3))
    })

    it('is 404 for another store, 403 for a cashier', async () => {
      const [v] = await makeProduct(a.manager, ['X-1'])
      expect(
        (await as(app, b.manager).post(`/variants/${v?.id}/barcodes/generate`))
          .statusCode,
      ).toBe(404)
      expect(
        (await as(app, a.cashier).post(`/variants/${v?.id}/barcodes/generate`))
          .statusCode,
      ).toBe(403)
    })
  })

  describe('Open Food Facts provider (stubbed fetch)', () => {
    const provider = (fetchImpl: typeof fetch) =>
      new OpenFoodFactsProvider(() => ({
        baseUrl: 'https://off.test',
        userAgent: 'Storedesk/1.0 (test)',
        timeoutMs: 500,
        fetchImpl,
      }))
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      })

    it('maps a product, prefers the pt name, first brand, https images only, and sends the User-Agent', async () => {
      let seen: { url: string; ua: string | null } | undefined
      const p = provider((async (url: string, init: RequestInit) => {
        seen = { url, ua: new Headers(init.headers).get('user-agent') }
        return json({
          status: 1,
          product: {
            product_name: 'Hazelnut spread',
            product_name_pt: '  Creme de avelã\n',
            brands: 'Ferrero, Nutella',
            image_front_url: 'http://insecure.test/x.jpg',
            image_url: 'https://ok.test/y.jpg',
          },
        })
      }) as unknown as typeof fetch)
      const res = await p.lookup(NUTELLA)
      expect(res).toEqual({
        kind: 'found',
        product: {
          name: 'Creme de avelã',
          brand: 'Ferrero',
          imageUrl: 'https://ok.test/y.jpg',
        },
      })
      expect(seen?.url).toContain(`/api/v2/product/${NUTELLA}`)
      expect(seen?.ua).toBe('Storedesk/1.0 (test)')
    })

    it('treats status 0 and HTTP 404 as not found; 429, 5xx, bad JSON and network errors as unavailable', async () => {
      expect(
        await provider((async () =>
          json({ status: 0 })) as unknown as typeof fetch).lookup('1'),
      ).toEqual({ kind: 'not_found' })
      expect(
        await provider((async () =>
          json({}, 404)) as unknown as typeof fetch).lookup('1'),
      ).toEqual({ kind: 'not_found' })
      for (const f of [
        async () => json({}, 429),
        async () => json({}, 503),
        async () => new Response('<html>', { status: 200 }),
        async () => {
          throw new TypeError('fetch failed')
        },
      ]) {
        await expect(
          provider(f as unknown as typeof fetch).lookup('1'),
        ).rejects.toBeInstanceOf(ProviderUnavailable)
      }
    })
  })
})
