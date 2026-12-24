import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { buildTestApp } from './helpers/build-app.js'
import { describeDb, resetDb } from './helpers/db.js'
import {
  as,
  createStore,
  installTestSession,
  type Json,
  type TestStore,
} from './helpers/store.js'

const shirt = {
  name: 'Basic T-shirt',
  unit: 'UNIT',
  variants: [
    {
      sku: 'TEE-M-BLU',
      name: 'M / Blue',
      attributes: { size: 'M', color: 'Blue' },
      priceCents: 4990,
      costCents: 1800,
      minStockMilli: 2000,
      barcodes: ['7890000000011'],
      openingStockMilli: 5000,
    },
    { sku: 'TEE-G-BLU', name: 'G / Blue', priceCents: 4990, costCents: 1800 },
  ],
}

describeDb('catalog API (integração)', () => {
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

  const createShirt = async () => {
    const res = await as(app, a.manager).post('/products', shirt)
    expect(res.statusCode).toBe(201)
    return res.json() as Json
  }

  describe('products, variants and barcodes', () => {
    it('creates a product with variants, barcodes and an opening stock movement', async () => {
      const product = await createShirt()
      expect(product.variants).toHaveLength(2)
      const m = product.variants.find((v: Json) => v.sku === 'TEE-M-BLU')
      expect(m).toMatchObject({
        priceCents: 4990,
        costCents: 1800,
        quantityMilli: 5000,
        attributes: { size: 'M', color: 'Blue' },
      })
      expect(m.barcodes).toHaveLength(1)

      const movements = await as(app, a.manager).get(
        `/stock/movements?variantId=${m.id}`,
      )
      const body = movements.json() as Json
      expect(body.items).toHaveLength(1)
      expect(body.items[0]).toMatchObject({
        type: 'OPENING',
        quantityMilli: 5000,
        balanceAfterMilli: 5000,
      })
    })

    it('rejects a duplicate SKU or barcode in the same store with 409', async () => {
      await createShirt()
      const sku = await as(app, a.manager).post('/products', {
        name: 'Other',
        variants: [{ sku: 'TEE-M-BLU', priceCents: 100 }],
      })
      expect(sku.statusCode).toBe(409)
      const code = await as(app, a.manager).post('/products', {
        name: 'Other',
        variants: [
          { sku: 'NEW-1', priceCents: 100, barcodes: ['7890000000011'] },
        ],
      })
      expect(code.statusCode).toBe(409)
      // nothing leaked from the failed transaction
      const list = (await as(app, a.manager)
        .get('/products')
        .then(r => r.json())) as Json
      expect(list.total).toBe(1)
    })

    it('repeats of the same SKU or barcode inside one request are 400', async () => {
      const res = await as(app, a.manager).post('/products', {
        name: 'Dup',
        variants: [
          { sku: 'X', priceCents: 1 },
          { sku: 'X', priceCents: 1 },
        ],
      })
      expect(res.statusCode).toBe(400)
    })

    it('UNIT products only accept whole quantities', async () => {
      const res = await as(app, a.manager).post('/products', {
        name: 'Sock',
        unit: 'UNIT',
        variants: [{ sku: 'SOCK', priceCents: 900, openingStockMilli: 1500 }],
      })
      expect(res.statusCode).toBe(400)
    })

    it('KG products accept grams and price per kg', async () => {
      const res = await as(app, a.manager).post('/products', {
        name: 'Loose beads',
        unit: 'KG',
        variants: [{ sku: 'BEADS', priceCents: 3990, openingStockMilli: 2355 }],
      })
      expect(res.statusCode).toBe(201)
      expect((res.json() as Json).variants[0].quantityMilli).toBe(2355)
    })

    it('adds, updates and archives variants; adds and removes barcodes', async () => {
      const product = await createShirt()
      const created = await as(app, a.manager).post(
        `/products/${product.id}/variants`,
        { sku: 'TEE-P-BLU', name: 'P / Blue', priceCents: 4990 },
      )
      expect(created.statusCode).toBe(201)
      const variant = (created.json() as Json).variants.find(
        (v: Json) => v.sku === 'TEE-P-BLU',
      )

      const updated = await as(app, a.manager).patch(
        `/variants/${variant.id}`,
        {
          priceCents: 5990,
        },
      )
      expect(
        (updated.json() as Json).variants.find((v: Json) => v.id === variant.id)
          .priceCents,
      ).toBe(5990)

      const withCode = await as(app, a.manager).post(
        `/variants/${variant.id}/barcodes`,
        { code: 'INHOUSE-1' },
      )
      expect(withCode.statusCode).toBe(201)
      const barcode = (withCode.json() as Json).variants.find(
        (v: Json) => v.id === variant.id,
      ).barcodes[0]
      const again = await as(app, a.manager).post(
        `/variants/${variant.id}/barcodes`,
        { code: 'INHOUSE-1' },
      )
      expect(again.statusCode).toBe(409)

      const removed = await as(app, a.manager).delete(`/barcodes/${barcode.id}`)
      expect(removed.statusCode).toBe(200)

      const archived = await as(app, a.manager).post(
        `/variants/${variant.id}/archive`,
      )
      expect(archived.statusCode).toBe(200)
      const listed = (await as(app, a.cashier)
        .get('/products')
        .then(r => r.json())) as Json
      expect(
        listed.items[0].variants.some((v: Json) => v.id === variant.id),
      ).toBe(false)
    })

    it('archiving a product hides it from cashiers but keeps history', async () => {
      const product = await createShirt()
      const res = await as(app, a.manager).post(
        `/products/${product.id}/archive`,
      )
      expect(res.statusCode).toBe(200)
      expect((res.json() as Json).isActive).toBe(false)

      const cashierList = (await as(app, a.cashier)
        .get('/products?includeArchived=true')
        .then(r => r.json())) as Json
      expect(cashierList.total).toBe(0)
      const managerList = (await as(app, a.manager)
        .get('/products?includeArchived=true')
        .then(r => r.json())) as Json
      expect(managerList.total).toBe(1)
    })

    it('category names that differ only by case cannot coexist', async () => {
      const one = await as(app, a.manager).post('/categories', {
        name: 'Drinks',
      })
      expect(one.statusCode).toBe(201)
      const dup = await as(app, a.manager).post('/categories', {
        name: 'drinks',
      })
      expect(dup.statusCode).toBe(409)
      const other = await as(app, a.manager).post('/categories', {
        name: 'Food',
      })
      const rename = await as(app, a.manager).patch(
        `/categories/${other.json().id}`,
        { name: 'DRINKS' },
      )
      expect(rename.statusCode).toBe(409)
      // the same category may change its own case
      const own = await as(app, a.manager).patch(
        `/categories/${one.json().id}`,
        {
          name: 'DRINKS',
        },
      )
      expect(own.statusCode).toBe(200)
      // another store is unaffected
      const b2 = await as(app, b.manager).post('/categories', {
        name: 'drinks',
      })
      expect(b2.statusCode).toBe(201)
    })

    it('categories: tree, unique name, no cycles, delete detaches products', async () => {
      const root = (await as(app, a.manager)
        .post('/categories', { name: 'Clothes' })
        .then(r => r.json())) as Json
      const child = (await as(app, a.manager)
        .post('/categories', { name: 'T-shirts', parentId: root.id })
        .then(r => r.json())) as Json
      const dup = await as(app, a.manager).post('/categories', {
        name: 'Clothes',
      })
      expect(dup.statusCode).toBe(409)
      const cycle = await as(app, a.manager).patch(`/categories/${root.id}`, {
        parentId: child.id,
      })
      expect(cycle.statusCode).toBe(400)

      const product = (await as(app, a.manager)
        .post('/products', { ...shirt, categoryId: child.id })
        .then(r => r.json())) as Json
      expect(product.categoryId).toBe(child.id)
      const del = await as(app, a.manager).delete(`/categories/${child.id}`)
      expect(del.statusCode).toBe(200)
      const after = (await as(app, a.manager)
        .get(`/products/${product.id}`)
        .then(r => r.json())) as Json
      expect(after.categoryId).toBeNull()
    })
  })

  describe('lookup for the cashier', () => {
    it('finds a variant by scanned barcode, without cost', async () => {
      await createShirt()
      const res = await as(app, a.cashier).get('/barcodes/7890000000011')
      expect(res.statusCode).toBe(200)
      const body = res.json() as Json
      expect(body).toMatchObject({
        sku: 'TEE-M-BLU',
        priceCents: 4990,
        quantityMilli: 5000,
        productName: 'Basic T-shirt',
      })
      expect(body).not.toHaveProperty('costCents')
      const unknown = await as(app, a.cashier).get('/barcodes/0000')
      expect(unknown.statusCode).toBe(404)
    })

    it('searches by name, SKU and exact barcode', async () => {
      await createShirt()
      for (const q of ['t-shirt', 'tee-m', '7890000000011']) {
        const res = await as(app, a.cashier).get(`/products?q=${q}`)
        expect((res.json() as Json).total, q).toBe(1)
      }
      const none = await as(app, a.cashier).get('/products?q=jacket')
      expect((none.json() as Json).total).toBe(0)
    })

    it('archived variants cannot be found by barcode', async () => {
      const product = await createShirt()
      await as(app, a.manager).post(`/products/${product.id}/archive`)
      const res = await as(app, a.cashier).get('/barcodes/7890000000011')
      expect(res.statusCode).toBe(404)
    })
  })

  describe('roles (ADR 0005)', () => {
    it('a cashier never receives cost, in any catalog response', async () => {
      const product = await createShirt()
      const variantId = product.variants[0].id
      const responses = [
        await as(app, a.cashier).get('/products'),
        await as(app, a.cashier).get(`/products/${product.id}`),
        await as(app, a.cashier).get('/barcodes/7890000000011'),
        await as(app, a.cashier).get('/stock'),
      ]
      for (const res of responses) {
        expect(res.statusCode).toBe(200)
        expect(res.body).not.toContain('costCents')
        expect(res.body).not.toContain('supplierId')
      }
      // managers do get it
      const full = await as(app, a.manager).get(`/products/${product.id}`)
      expect(full.body).toContain('costCents')
      expect(variantId).toBeTruthy()
    })

    it('a cashier cannot create, change or archive anything', async () => {
      const product = await createShirt()
      const variantId = product.variants[0].id
      const attempts = [
        as(app, a.cashier).post('/products', shirt),
        as(app, a.cashier).patch(`/products/${product.id}`, { name: 'x' }),
        as(app, a.cashier).post(`/products/${product.id}/archive`),
        as(app, a.cashier).patch(`/variants/${variantId}`, { priceCents: 1 }),
        as(app, a.cashier).post(`/variants/${variantId}/barcodes`, {
          code: 'Z',
        }),
        as(app, a.cashier).post('/categories', { name: 'Z' }),
      ]
      for (const res of await Promise.all(attempts)) {
        expect(res.statusCode).toBe(403)
      }
    })

    it('owner and manager can manage; callers without a session get 401', async () => {
      expect((await as(app, a.owner).post('/products', shirt)).statusCode).toBe(
        201,
      )
      const anonymous = await app.inject({ method: 'GET', url: '/products' })
      expect(anonymous.statusCode).toBe(401)
    })
  })

  describe('store isolation: B can never touch A (ADR 0005)', () => {
    it('answers 404 for every id of another store and never lists it', async () => {
      const product = await createShirt()
      const variant = product.variants.find((v: Json) => v.sku === 'TEE-M-BLU')
      const barcodeId = variant.barcodes[0].id
      const category = (await as(app, a.manager)
        .post('/categories', { name: 'Cat A' })
        .then(r => r.json())) as Json
      const supplier = (await as(app, a.manager)
        .post('/suppliers', { name: 'Supplier A' })
        .then(r => r.json())) as Json

      const intruder = as(app, b.owner)
      const attempts: [string, Promise<{ statusCode: number }>][] = [
        ['getProduct', intruder.get(`/products/${product.id}`)],
        [
          'updateProduct',
          intruder.patch(`/products/${product.id}`, { name: 'hacked' }),
        ],
        ['archiveProduct', intruder.post(`/products/${product.id}/archive`)],
        [
          'createVariant',
          intruder.post(`/products/${product.id}/variants`, {
            sku: 'B-1',
            priceCents: 1,
          }),
        ],
        [
          'updateVariant',
          intruder.patch(`/variants/${variant.id}`, { priceCents: 1 }),
        ],
        ['archiveVariant', intruder.post(`/variants/${variant.id}/archive`)],
        [
          'addBarcode',
          intruder.post(`/variants/${variant.id}/barcodes`, { code: 'B-CODE' }),
        ],
        ['removeBarcode', intruder.delete(`/barcodes/${barcodeId}`)],
        ['findVariantByBarcode', intruder.get('/barcodes/7890000000011')],
        [
          'updateCategory',
          intruder.patch(`/categories/${category.id}`, { name: 'x' }),
        ],
        ['deleteCategory', intruder.delete(`/categories/${category.id}`)],
        [
          'updateSupplier',
          intruder.patch(`/suppliers/${supplier.id}`, { name: 'x' }),
        ],
        ['archiveSupplier', intruder.post(`/suppliers/${supplier.id}/archive`)],
        [
          'createStockAdjustment',
          intruder.post('/stock/adjustments', {
            variantId: variant.id,
            type: 'ADJUSTMENT',
            quantityMilli: 1000,
            reason: 'x',
          }),
        ],
        [
          'createProduct with A category',
          intruder.post('/products', {
            name: 'x',
            categoryId: category.id,
            variants: [{ sku: 'B-2', priceCents: 1 }],
          }),
        ],
        [
          'createProduct with A supplier',
          intruder.post('/products', {
            name: 'x',
            supplierId: supplier.id,
            variants: [{ sku: 'B-3', priceCents: 1 }],
          }),
        ],
        [
          'updateCategory parent from A',
          intruder.post('/categories', {
            name: 'child',
            parentId: category.id,
          }),
        ],
      ]
      const results = await Promise.all(attempts.map(([, p]) => p))
      attempts.forEach(([name], i) => {
        expect(results[i]?.statusCode, name).toBe(404)
      })

      // lists of B are empty
      for (const url of [
        '/products',
        '/categories',
        '/suppliers',
        '/stock',
        '/stock/movements',
      ]) {
        const res = await intruder.get(url)
        const body = res.json() as Json
        expect((body.items ?? []).length, url).toBe(0)
      }
      expect(
        (
          (await intruder
            .get(`/stock/movements?variantId=${variant.id}`)
            .then(r => r.json())) as Json
        ).items,
      ).toHaveLength(0)

      // and A's data is untouched
      const intact = (await as(app, a.manager)
        .get(`/products/${product.id}`)
        .then(r => r.json())) as Json
      expect(intact.name).toBe('Basic T-shirt')
      expect(intact.isActive).toBe(true)
      expect(
        intact.variants.find((v: Json) => v.sku === 'TEE-M-BLU').priceCents,
      ).toBe(4990)
      expect(
        intact.variants.find((v: Json) => v.sku === 'TEE-M-BLU').barcodes,
      ).toHaveLength(1)
    })

    it('the same SKU, barcode and category name can exist in both stores', async () => {
      await createShirt()
      const res = await as(app, b.manager).post('/products', shirt)
      expect(res.statusCode).toBe(201)
      expect(
        (await as(app, a.manager).post('/categories', { name: 'Same' }))
          .statusCode,
      ).toBe(201)
      expect(
        (await as(app, b.manager).post('/categories', { name: 'Same' }))
          .statusCode,
      ).toBe(201)
    })

    it('a request body can never choose the store', async () => {
      const res = await as(app, a.manager).post('/products', {
        ...shirt,
        organizationId: b.organizationId,
      })
      expect(res.statusCode).toBe(201)
      const inB = (await as(app, b.manager)
        .get('/products')
        .then(r => r.json())) as Json
      expect(inB.total).toBe(0)
      const inA = (await as(app, a.manager)
        .get('/products')
        .then(r => r.json())) as Json
      expect(inA.total).toBe(1)
    })
  })
})
