import { prisma } from '@repo/database'
import { roles } from '@repo/utils/permissions'
import type { FastifyInstance } from 'fastify'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildTestApp } from './helpers/build-app.js'
import { describeDb, resetDb } from './helpers/db.js'
import {
  as,
  createStore,
  installTestSession,
  type Json,
  type TestStore,
} from './helpers/store.js'

/** Fixes asked by QA review of M2 (docs/qa/m2-catalog-stock.md). */
describeDb('M2 review fixes', () => {
  let app: FastifyInstance
  let a: TestStore

  beforeEach(async () => {
    app = await buildTestApp()
    installTestSession(app)
    await resetDb()
    a = await createStore('Store A')
  })
  afterEach(() => app.close())

  describe('R2: session and role are checked before the body', () => {
    const invalid = { name: '', variants: [] }

    it('anonymous gets 401, a cashier gets 403, never 400', async () => {
      const anonymous = await app.inject({
        method: 'POST',
        url: '/products',
        payload: invalid,
      })
      expect(anonymous.statusCode).toBe(401)
      expect(
        (await as(app, a.cashier).post('/products', invalid)).statusCode,
      ).toBe(403)
      expect(
        (await as(app, a.cashier).post('/stock/adjustments', { nope: 1 }))
          .statusCode,
      ).toBe(403)
      expect(
        (await as(app, a.cashier).post('/suppliers', { nope: 1 })).statusCode,
      ).toBe(403)
      // the owner does get the validation error
      expect(
        (await as(app, a.owner).post('/products', invalid)).statusCode,
      ).toBe(400)
    })
  })

  describe('D2: text the database cannot store is a 400', () => {
    it('lone surrogates in attributes and NUL in params are refused', async () => {
      const res = await as(app, a.owner).post('/products', {
        name: 'Tee',
        variants: [
          { sku: 'S-1', priceCents: 1, attributes: { size: 'a\ud800b' } },
        ],
      })
      expect(res.statusCode).toBe(400)
      const nulKey = await as(app, a.owner).post('/products', {
        name: 'Tee',
        variants: [
          { sku: 'S-2', priceCents: 1, attributes: { 'a\u0000': 'x' } },
        ],
      })
      expect(nulKey.statusCode).toBe(400)
      // a valid emoji (surrogate pair) still works
      const ok = await as(app, a.owner).post('/products', {
        name: 'Tee 👕',
        variants: [{ sku: 'S-3', priceCents: 1 }],
      })
      expect(ok.statusCode).toBe(201)
    })
  })

  describe('D1: balance overflow', () => {
    it('a movement that would pass int4 is a 409, not a 500', async () => {
      const created = (
        await as(app, a.owner).post('/products', {
          name: 'Big',
          variants: [
            { sku: 'BIG', priceCents: 1, openingStockMilli: 2_147_483_000 },
          ],
        })
      ).json() as Json
      const variantId = created.variants[0].id
      const res = await as(app, a.owner).post('/stock/adjustments', {
        variantId,
        type: 'ADJUSTMENT',
        quantityMilli: 1000,
        reason: 'overflow',
      })
      expect(res.statusCode).toBe(409)
      const level = await prisma.stockLevels.findUnique({
        where: { variantId },
      })
      expect(level?.quantityMilli).toBe(2_147_483_000)
    })
  })

  describe('D4: pagination has a stable order', () => {
    const collect = async (url: string) => {
      const ids: string[] = []
      for (let page = 1; page <= 3; page++) {
        const res = (
          await as(app, a.owner).get(
            `${url}${url.includes('?') ? '&' : '?'}page=${page}&pageSize=2`,
          )
        ).json() as Json
        ids.push(...res.items.map((i: Json) => i.id))
      }
      return ids
    }

    it('products and suppliers with equal names are neither repeated nor skipped', async () => {
      for (let i = 0; i < 5; i++) {
        await as(app, a.owner).post('/products', {
          name: 'Same name',
          variants: [{ sku: `EQ-${i}`, priceCents: 1 }],
        })
        await as(app, a.owner).post('/suppliers', { name: 'Same supplier' })
      }
      for (const url of ['/products', '/suppliers']) {
        const ids = await collect(url)
        expect(ids).toHaveLength(5)
        expect(new Set(ids).size).toBe(5)
      }
    })

    it('movements with the same timestamp keep a stable order', async () => {
      const created = (
        await as(app, a.owner).post('/products', {
          name: 'Ledger',
          variants: [{ sku: 'LED', priceCents: 1, openingStockMilli: 1000 }],
        })
      ).json() as Json
      const variantId = created.variants[0].id
      for (let i = 0; i < 4; i++) {
        await as(app, a.owner).post('/stock/adjustments', {
          variantId,
          type: 'ADJUSTMENT',
          quantityMilli: 1000,
          reason: `n${i}`,
        })
      }
      const now = new Date()
      await prisma.stockMovements.updateMany({
        where: { variantId },
        data: { occurredAt: now, createdAt: now },
      })
      const ids = await collect(`/stock/movements?variantId=${variantId}`)
      expect(ids).toHaveLength(5)
      expect(new Set(ids).size).toBe(5)
    })
  })

  describe('D6: concurrent category moves never create a cycle', () => {
    it('A under B and B under A at the same time: at most one wins', async () => {
      const make = async (name: string) =>
        ((await as(app, a.owner).post('/categories', { name })).json() as Json)
          .id
      for (let round = 0; round < 5; round++) {
        const x = await make(`X${round}`)
        const y = await make(`Y${round}`)
        const [r1, r2] = await Promise.all([
          as(app, a.owner).patch(`/categories/${x}`, { parentId: y }),
          as(app, a.owner).patch(`/categories/${y}`, { parentId: x }),
        ])
        expect([r1.statusCode, r2.statusCode].sort()).toEqual([200, 400])
        const rows = await prisma.categories.findMany({
          where: { id: { in: [x, y] } },
        })
        const cycle = rows.every(r => r.parentId !== null)
        expect(cycle).toBe(false)
      }
    })
  })

  describe('D7: archived products take no new variants', () => {
    it('is refused with 409', async () => {
      const p = (
        await as(app, a.owner).post('/products', {
          name: 'Old',
          variants: [{ sku: 'OLD', priceCents: 1 }],
        })
      ).json() as Json
      await as(app, a.owner).post(`/products/${p.id}/archive`)
      const res = await as(app, a.owner).post(`/products/${p.id}/variants`, {
        sku: 'OLD-2',
        priceCents: 1,
      })
      expect(res.statusCode).toBe(409)
    })
  })

  describe('R1: only the owner manages team, settings and API keys', () => {
    it('manager has no organization, member, invitation or team permission', () => {
      const manager = roles.manager
      for (const permissions of [
        { organization: ['update'] },
        { organization: ['delete'] },
        { member: ['create'] },
        { member: ['update'] },
        { member: ['delete'] },
        { invitation: ['create'] },
        { team: ['create'] },
      ]) {
        expect(manager.authorize(permissions as never).success).toBe(false)
        expect(roles.owner.authorize(permissions as never).success).toBe(true)
      }
      expect(manager.authorize({ catalog: ['delete'] }).success).toBe(true)
      expect(manager.authorize({ stock: ['adjust'] }).success).toBe(true)
    })

    it('manager gets 403 creating or revoking API keys; the owner is allowed', async () => {
      const create = (who: typeof a.owner) =>
        as(app, who).post('/api-keys', { name: 'ci', scopes: ['read'] })
      expect((await create(a.manager)).statusCode).toBe(403)
      expect((await create(a.cashier)).statusCode).toBe(403)
      expect((await create(a.owner)).statusCode).toBe(200)
    })
  })

  describe('D9: a store cannot be deleted', () => {
    it('the organization delete endpoint is refused', async () => {
      const signUp = await app.inject({
        method: 'POST',
        url: '/auth/sign-up/email',
        headers: { origin: 'http://localhost:5180' },
        payload: {
          name: 'Owner',
          email: 'owner@test.dev',
          password: 'senha-super-secreta',
        },
      })
      expect(signUp.statusCode).toBe(200)
      const cookie = (
        [signUp.headers['set-cookie']].flat().filter(Boolean) as string[]
      )
        .map(c => c.split(';')[0])
        .join('; ')
      const member = await prisma.member.findFirstOrThrow({
        where: { users: { email: 'owner@test.dev' } },
      })
      const res = await app.inject({
        method: 'POST',
        url: '/auth/organization/delete',
        headers: { origin: 'http://localhost:5180', cookie },
        payload: { organizationId: member.organizationId },
      })
      expect(res.statusCode).toBeGreaterThanOrEqual(400)
      expect(res.statusCode).toBeLessThan(500)
      expect(
        await prisma.organization.count({
          where: { id: member.organizationId },
        }),
      ).toBe(1)
    })
  })
})
