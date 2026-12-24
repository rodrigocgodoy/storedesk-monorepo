import { prisma } from '@repo/database'
import type { FastifyInstance } from 'fastify'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { StockService } from '@/modules/stock/service.js'
import { buildTestApp } from './helpers/build-app.js'
import { describeDb, resetDb } from './helpers/db.js'
import {
  as,
  createStore,
  installTestSession,
  type TestStore,
} from './helpers/store.js'

/**
 * Independent QA of milestone M2 (catalog, suppliers, stock ledger).
 * Long report: docs/qa/m2-catalog-stock.md.
 *
 * Tests marked `it.fails` document a defect found by QA: they assert the
 * EXPECTED behaviour and fail today. When the defect is fixed the test starts
 * passing, vitest reports "expected to fail", and the `.fails` must be removed.
 */

// biome-ignore lint/suspicious/noExplicitAny: loose JSON bodies of test responses
type Json = Record<string, any>
const COST = 918_273

describeDb('QA M2: catalog and stock (integração)', () => {
  let app: FastifyInstance
  let a: TestStore
  let b: TestStore

  // One app per test: the in-memory rate limit (100 requests per window) would
  // otherwise answer 429 in the middle of the file and hide the real status.
  beforeEach(async () => {
    app = await buildTestApp()
    installTestSession(app)
    await resetDb()
    a = await createStore('Store A')
    b = await createStore('Store B')
  })
  afterEach(() => app.close())

  async function createProduct(
    store: TestStore,
    body: Json = {},
  ): Promise<Json> {
    const res = await as(app, store.owner).post('/products', {
      name: `Product ${Math.random()}`,
      variants: [
        {
          sku: `SKU-${Math.random()}`,
          priceCents: 1990,
          costCents: COST,
          openingStockMilli: 1000,
        },
      ],
      ...body,
    })
    expect(res.statusCode).toBe(201)
    return res.json() as Json
  }

  const adjust = (
    store: TestStore,
    variantId: string,
    quantityMilli: number,
    who: 'owner' | 'manager' = 'owner',
  ) =>
    as(app, store[who]).post('/stock/adjustments', {
      variantId,
      type: quantityMilli < 0 ? 'LOSS' : 'ADJUSTMENT',
      quantityMilli,
      reason: 'qa',
    })

  async function ledgerAndLevel(variantId: string) {
    const [level, movements] = await Promise.all([
      prisma.stockLevels.findUnique({ where: { variantId } }),
      prisma.stockMovements.aggregate({
        where: { variantId },
        _sum: { quantityMilli: true },
        _min: { balanceAfterMilli: true },
      }),
    ])
    return {
      level: level?.quantityMilli ?? 0,
      ledger: movements._sum.quantityMilli ?? 0,
      minBalance: movements._min.balanceAfterMilli ?? 0,
    }
  }

  describe('last unit over HTTP', () => {
    it('20 concurrent decrements on stock 1: one 201, nineteen 409 stock_insufficient', async () => {
      const product = await createProduct(a)
      const variantId = product.variants[0].id as string

      const results = await Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          adjust(a, variantId, -1000, i % 2 ? 'owner' : 'manager'),
        ),
      )
      const won = results.filter(r => r.statusCode === 201)
      const lost = results.filter(r => r.statusCode === 409)
      expect(won).toHaveLength(1)
      expect(lost).toHaveLength(19)
      for (const res of lost) {
        const body = res.json() as Json
        expect(body.code).toBe('stock_insufficient')
        expect(body.variants).toEqual([{ variantId, quantityMilli: 1000 }])
      }
      expect(await ledgerAndLevel(variantId)).toEqual({
        level: 0,
        ledger: 0,
        minBalance: 0,
      })
    })

    it('a storm of mixed adjustments never goes below zero and the ledger equals the level', async () => {
      const product = await createProduct(a, {
        variants: [{ sku: 'STORM', priceCents: 100, openingStockMilli: 3000 }],
      })
      const variantId = product.variants[0].id as string
      const deltas = Array.from(
        { length: 60 },
        (_, i) => [1000, -1000, -2000, 2000, -3000, -1000][i % 6] as number,
      )

      const results = await Promise.all(
        deltas.map((delta, i) =>
          adjust(a, variantId, delta, i % 2 ? 'owner' : 'manager'),
        ),
      )
      expect(
        results.every(r => r.statusCode === 201 || r.statusCode === 409),
      ).toBe(true)
      const applied = results.reduce(
        (sum, r, i) => sum + (r.statusCode === 201 ? (deltas[i] as number) : 0),
        0,
      )
      const state = await ledgerAndLevel(variantId)
      expect(state.level).toBe(3000 + applied)
      expect(state.ledger).toBe(state.level)
      expect(state.minBalance).toBeGreaterThanOrEqual(0)
    })

    it.fails('DEFECT D3: a positive adjustment on a negative balance is accepted (strict store)', async () => {
      const product = await createProduct(a)
      const variantId = product.variants[0].id as string
      // The store allowed negative stock for a while (or an offline sale went through).
      await prisma.storeSettings.create({
        data: { organizationId: a.organizationId, allowNegativeStock: true },
      })
      expect((await adjust(a, variantId, -4000)).statusCode).toBe(201) // balance -3000
      await prisma.storeSettings.update({
        where: { organizationId: a.organizationId },
        data: { allowNegativeStock: false },
      })

      // +1 moves the balance towards zero (-3000 -> -2000) and must be accepted.
      const res = await adjust(a, variantId, 1000)
      expect(res.statusCode).toBe(201)
    })
  })

  describe('cost is never sent to the cashier', () => {
    it('no cost value, cost key or supplier id in any cashier response', async () => {
      const supplier = (
        await as(app, a.owner).post('/suppliers', { name: 'Supplier QA' })
      ).json() as Json
      const product = await createProduct(a, {
        supplierId: supplier.id,
        variants: [
          {
            sku: 'QA-1',
            priceCents: 123_456,
            costCents: COST,
            barcodes: ['QABC1'],
            openingStockMilli: 3000,
          },
        ],
      })
      const urls = [
        '/categories',
        '/products',
        '/products?includeArchived=true',
        `/products/${product.id}`,
        '/products?q=QA-1',
        '/barcodes/QABC1',
        '/stock',
        '/stock?lowStock=true',
        '/stock?q=QA-1',
      ]
      for (const url of urls) {
        const res = await as(app, a.cashier).get(url)
        expect(res.statusCode, url).toBe(200)
        expect(res.body, url).not.toContain(String(COST))
        expect(res.body, url).not.toMatch(/"\w*(cost|supplier|margin)\w*":/i)
        expect(res.body, url).not.toContain(supplier.id)
      }
      // owner does get it (the check above is not vacuous)
      const owner = await as(app, a.owner).get(`/products/${product.id}`)
      expect(owner.body).toContain(String(COST))
    })
  })

  describe('numbers', () => {
    const invalid = [-1, 1.5, '10', null, 1e21]

    it('odd values in money and quantity fields are refused with 400', async () => {
      const product = await createProduct(a)
      const variantId = product.variants[0].id as string
      for (const field of [
        'priceCents',
        'costCents',
        'minStockMilli',
        'openingStockMilli',
      ]) {
        for (const value of invalid) {
          const res = await as(app, a.owner).post('/products', {
            name: 'Odd',
            variants: [{ sku: 'ODD', priceCents: 1, [field]: value }],
          })
          expect(res.statusCode, `${field}=${JSON.stringify(value)}`).toBe(400)
        }
      }
      for (const value of [0, 1.5, '10', null, true, 1e21]) {
        const res = await as(app, a.owner).post('/stock/adjustments', {
          variantId,
          type: 'ADJUSTMENT',
          quantityMilli: value,
          reason: 'odd',
        })
        expect(res.statusCode, `quantityMilli=${JSON.stringify(value)}`).toBe(
          400,
        )
      }
      expect(await prisma.products.count({ where: { name: 'Odd' } })).toBe(0)
    })

    it.fails('DEFECT D1: quantities above int4 are refused with 4xx, not 500', async () => {
      const product = await createProduct(a)
      const variantId = product.variants[0].id as string
      const statuses = [
        (
          await as(app, a.owner).post('/products', {
            name: 'Big min',
            variants: [
              { sku: 'BIG-1', priceCents: 1, minStockMilli: 3_000_000_000 },
            ],
          })
        ).statusCode,
        (
          await as(app, a.owner).post('/products', {
            name: 'Big opening',
            variants: [
              { sku: 'BIG-2', priceCents: 1, openingStockMilli: 3_000_000_000 },
            ],
          })
        ).statusCode,
        (
          await as(app, a.owner).patch(`/variants/${variantId}`, {
            minStockMilli: 3_000_000_000,
          })
        ).statusCode,
        (
          await as(app, a.owner).post('/stock/adjustments', {
            variantId,
            type: 'ADJUSTMENT',
            quantityMilli: 3_000_000_000,
            reason: 'above int4',
          })
        ).statusCode,
        // fits in int4 on its own, overflows when added to the balance (1000)
        (
          await as(app, a.owner).post('/stock/adjustments', {
            variantId,
            type: 'ADJUSTMENT',
            quantityMilli: 2_147_483_000,
            reason: 'sum above int4',
          })
        ).statusCode,
      ]
      expect(statuses.filter(status => status >= 500)).toEqual([])
    })

    it.fails('DEFECT D2: a NUL character in text is refused with 4xx, not 500', async () => {
      const product = await createProduct(a, {
        variants: [{ sku: 'NUL-1', priceCents: 1, barcodes: ['NULBC'] }],
      })
      const variantId = product.variants[0].id as string
      const nul = 'a\u0000b'
      const statuses = [
        (
          await as(app, a.owner).post('/products', {
            name: nul,
            variants: [{ sku: 'NUL-2', priceCents: 1 }],
          })
        ).statusCode,
        (await as(app, a.owner).post('/categories', { name: nul })).statusCode,
        (await as(app, a.owner).post('/suppliers', { name: nul })).statusCode,
        (
          await as(app, a.owner).post('/stock/adjustments', {
            variantId,
            type: 'ADJUSTMENT',
            quantityMilli: 1000,
            reason: nul,
          })
        ).statusCode,
        (await as(app, a.cashier).get('/products?q=a%00b')).statusCode,
        (await as(app, a.cashier).get('/stock?q=a%00b')).statusCode,
        (await as(app, a.cashier).get('/barcodes/a%00b')).statusCode,
      ]
      expect(statuses.filter(status => status >= 500)).toEqual([])
    })
  })

  describe('search and lists', () => {
    it.fails('DEFECT D5: "%" and "_" in q are literal characters in /products and /suppliers', async () => {
      await createProduct(a, { name: 'Camiseta 100% Algodao' })
      await createProduct(a, { name: 'Calca Jeans_Slim' })
      await createProduct(a, { name: 'Vestido Longo' })
      for (const name of ['Tecidos 100% Brasil', 'Malhas_Sul', 'Aviamentos']) {
        await as(app, a.owner).post('/suppliers', { name })
      }
      const total = async (url: string) =>
        ((await as(app, a.owner).get(url)).json() as Json).total
      // /stock escapes them (reference behaviour)
      expect(await total('/stock?q=%25')).toBe(1)
      expect(await total('/stock?q=_')).toBe(1)

      expect(await total('/products?q=%25')).toBe(1)
      expect(await total('/products?q=_')).toBe(1)
      expect(await total('/suppliers?q=%25')).toBe(1)
      expect(await total('/suppliers?q=_')).toBe(1)
    })

    it.fails('DEFECT D7: a variant added to an archived product is not listed as stock', async () => {
      const product = await createProduct(a)
      await as(app, a.owner).post(`/products/${product.id}/archive`)
      const added = await as(app, a.owner).post(
        `/products/${product.id}/variants`,
        { sku: 'LATE-1', priceCents: 100, openingStockMilli: 2000 },
      )
      // Either the variant is refused, or it is created archived like its product.
      const stock = (
        await as(app, a.cashier).get('/stock?q=LATE-1')
      ).json() as Json
      expect(added.statusCode === 201 ? stock.total : 0).toBe(0)
    })
  })

  describe('ledger and store scope (service level, used by M3 sales)', () => {
    it.fails('DEFECT D8: decrement refuses a variant of another store and leaves that store untouched', async () => {
      // Store B has a variant that never had a stock_levels row (legacy/imported data).
      const product = await prisma.products.create({
        data: { organizationId: b.organizationId, name: 'B product' },
      })
      const variant = await prisma.productVariants.create({
        data: {
          organizationId: b.organizationId,
          productId: product.id,
          sku: 'B-ONLY',
          priceCents: 1000,
        },
      })

      // Store A "sells" B's variant with a manager override (allowNegative).
      const stock = new StockService()
      await stock
        .decrement(
          a.organizationId,
          [{ variantId: variant.id, quantityMilli: 1000 }],
          { managerOverride: true },
        )
        .catch(() => undefined)

      // Nothing about B's variant may exist under store A...
      expect(
        await prisma.stockLevels.count({
          where: { variantId: variant.id, organizationId: a.organizationId },
        }),
      ).toBe(0)
      expect(
        await prisma.stockMovements.count({
          where: { variantId: variant.id, organizationId: a.organizationId },
        }),
      ).toBe(0)
      // ...and B can still stock its own variant.
      const own = await adjust(b, variant.id, 5000)
      expect(own.statusCode).toBe(201)
    })
  })
})
