import { prisma } from '@repo/database'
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

/**
 * Fixes for the independent QA of M2 (report: qa-m2-front/REPORT.md).
 * One test per finding, named after it. Each asserts the behaviour the report
 * asked for and failed before the matching fix.
 */

const ORIGIN = 'http://localhost:5180'

function cookieOf(headers: Record<string, unknown>): string {
  const raw = headers['set-cookie']
  const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : []
  return list.map(entry => String(entry).split(';')[0]).join('; ')
}

describeDb('QA M2 fixes', () => {
  let app: FastifyInstance
  let store: TestStore

  let realGetSession: unknown

  beforeEach(async () => {
    app = await buildTestApp()
    realGetSession = (app.services.auth.auth.api as Json).getSession
    installTestSession(app)
    await resetDb()
    store = await createStore('Store')
  })
  afterEach(() => app.close())

  async function newVariant(openingStockMilli = 4000): Promise<string> {
    const res = await as(app, store.owner).post('/products', {
      name: `Product ${Math.random()}`,
      variants: [
        {
          sku: `SKU-${Math.random()}`,
          priceCents: 1990,
          costCents: 500,
          openingStockMilli,
        },
      ],
    })
    expect(res.statusCode).toBe(201)
    return (res.json() as Json).variants[0].id
  }

  async function balance(variantId: string): Promise<number> {
    const row = await prisma.stockLevels.findFirstOrThrow({
      where: { variantId },
    })
    return row.quantityMilli
  }

  describe('H1: stock count is authoritative', () => {
    it('H1: a count saved after the balance moved ends at the counted value', async () => {
      const variantId = await newVariant(4000)
      // Another session lowers the balance to 1 while the drawer is open
      // showing 4: the cashier counts 3 on the shelf.
      const other = await as(app, store.manager).post('/stock/adjustments', {
        variantId,
        type: 'LOSS',
        quantityMilli: -3000,
        reason: 'broken',
      })
      expect(other.statusCode).toBe(201)

      const res = await as(app, store.manager).post('/stock/adjustments', {
        variantId,
        type: 'ADJUSTMENT',
        countedMilli: 3000,
        reason: 'shelf count',
      })
      expect(res.statusCode).toBe(201)
      expect(await balance(variantId)).toBe(3000)
      const body = res.json() as Json
      expect(body.balanceAfterMilli).toBe(3000)
      expect(body.quantityMilli).toBe(2000)
    })

    it('H1: a count equal to the current balance answers 409 with the balance', async () => {
      const variantId = await newVariant(4000)
      const res = await as(app, store.owner).post('/stock/adjustments', {
        variantId,
        type: 'ADJUSTMENT',
        countedMilli: 4000,
        reason: 'same',
      })
      expect(res.statusCode).toBe(409)
      expect(res.json()).toMatchObject({
        code: 'stock_count_unchanged',
        currentMilli: 4000,
      })
      expect(await balance(variantId)).toBe(4000)
    })

    it('H1: counted and delta together are refused', async () => {
      const variantId = await newVariant(4000)
      const res = await as(app, store.owner).post('/stock/adjustments', {
        variantId,
        type: 'ADJUSTMENT',
        countedMilli: 1000,
        quantityMilli: -3000,
        reason: 'both',
      })
      expect(res.statusCode).toBe(400)
    })

    it('H1: concurrent counts never leave a balance other than one of the counts', async () => {
      const variantId = await newVariant(4000)
      const results = await Promise.all(
        [1000, 2000, 3000, 5000].map(counted =>
          as(app, store.owner).post('/stock/adjustments', {
            variantId,
            type: 'ADJUSTMENT',
            countedMilli: counted,
            reason: 'race',
          }),
        ),
      )
      expect(results.every(r => r.statusCode === 201)).toBe(true)
      const sum = await prisma.stockMovements.aggregate({
        where: { variantId },
        _sum: { quantityMilli: true },
      })
      expect(sum._sum.quantityMilli).toBe(await balance(variantId))
      expect([1000, 2000, 3000, 5000]).toContain(await balance(variantId))
    })
  })

  describe('H2: audit trail', () => {
    // The real Better Auth session (cookie), not the header-based test double.
    beforeEach(() => {
      ;(app.services.auth.auth.api as Json).getSession = realGetSession
    })

    async function signUp(name: string, email: string) {
      const res = await app.inject({
        method: 'POST',
        url: '/auth/sign-up/email',
        headers: { origin: ORIGIN },
        payload: { name, email, password: 'senha-super-secreta' },
      })
      expect(res.statusCode).toBe(200)
      return { cookie: cookieOf(res.headers), id: (res.json() as Json).user.id }
    }

    async function authPost(cookie: string, path: string, payload: Json) {
      return app.inject({
        method: 'POST',
        url: `/auth${path}`,
        headers: { origin: ORIGIN, cookie },
        payload,
      })
    }

    async function realStore() {
      const owner = await signUp('Ana Owner', 'ana@test.dev')
      const created = await authPost(owner.cookie, '/organization/create', {
        name: 'Ana Shop',
        slug: 'ana-shop',
      })
      expect(created.statusCode).toBe(200)
      // Like the app: make the new store the active one and keep the new cookie.
      const active = await authPost(owner.cookie, '/organization/set-active', {
        organizationId: (created.json() as Json).id,
      })
      expect(active.statusCode).toBe(200)
      const merged = new Map<string, string>()
      for (const part of `${owner.cookie}; ${cookieOf(active.headers)}`.split(
        '; ',
      )) {
        const [name = '', ...value] = part.split('=')
        if (name) merged.set(name, value.join('='))
      }
      owner.cookie = [...merged].map(([k, v]) => `${k}=${v}`).join('; ')
      return { owner, orgId: (created.json() as Json).id as string }
    }

    it('H2a: a refused action leaves no row', async () => {
      const { orgId, owner } = await realStore()
      const rows = () =>
        prisma.auditLogs.count({
          where: { organizationId: orgId, action: 'member.remove' },
        })
      const before = await rows()
      const res = await authPost(owner.cookie, '/organization/remove-member', {
        memberIdOrEmail: 'nobody@test.dev',
        organizationId: orgId,
      })
      expect(res.statusCode).toBeGreaterThanOrEqual(400)
      expect(await rows()).toBe(before)
    })

    it('H2b: a non-member cannot write rows into another store trail', async () => {
      const { orgId } = await realStore()
      const stranger = await signUp('Eve Stranger', 'eve@test.dev')
      const res = await authPost(stranger.cookie, '/organization/update', {
        organizationId: orgId,
        data: { name: 'Hijacked' },
      })
      expect(res.statusCode).toBeGreaterThanOrEqual(400)
      const rows = await prisma.auditLogs.findMany({
        where: { organizationId: orgId, actorId: stranger.id },
      })
      expect(rows).toEqual([])
    })

    it('H2c: only the owner reads the trail and `limit` is honoured', async () => {
      installTestSession(app)
      for (let i = 0; i < 5; i++) {
        await prisma.auditLogs.create({
          data: {
            action: 'member.role_update',
            actorId: store.owner.userId,
            organizationId: store.organizationId,
            targetType: 'member',
            targetId: store.cashier.userId,
          },
        })
      }
      expect((await as(app, store.cashier).get('/audit')).statusCode).toBe(403)
      expect((await as(app, store.manager).get('/audit')).statusCode).toBe(403)
      const res = await as(app, store.owner).get('/audit?limit=2')
      expect(res.statusCode).toBe(200)
      expect((res.json() as Json).entries).toHaveLength(2)
    })

    it('H2d: author and target come back filled in', async () => {
      const { orgId, owner } = await realStore()
      const updated = await authPost(owner.cookie, '/organization/update', {
        organizationId: orgId,
        data: { name: 'Ana Shop 2' },
      })
      expect(updated.statusCode).toBe(200)
      const res = await app.inject({
        method: 'GET',
        url: '/audit',
        headers: { cookie: owner.cookie, origin: ORIGIN },
      })
      expect(res.statusCode).toBe(200)
      const entries = (res.json() as Json).entries as Json[]
      const row = entries.find(e => e.action === 'organization.update')
      expect(row).toBeDefined()
      expect(row?.actorName).toBe('Ana Owner')
      expect(row?.targetLabel).toBeTruthy()
    })
  })

  describe('server-side lows', () => {
    async function archivedVariant(): Promise<string> {
      const variantId = await newVariant(1000)
      const res = await as(app, store.owner).post(
        `/variants/${variantId}/archive`,
      )
      expect(res.statusCode).toBeLessThan(300)
      return variantId
    }

    it('L6: generating a barcode for an archived variant is refused', async () => {
      const variantId = await archivedVariant()
      const res = await as(app, store.owner).post(
        `/variants/${variantId}/barcodes/generate`,
      )
      expect(res.statusCode).toBe(409)
      expect(await prisma.barcodes.count({ where: { variantId } })).toBe(0)
    })

    it('L8: a receipt dated 1990 and a receipt of an archived variant are refused', async () => {
      const live = await newVariant(1000)
      const line = (variantId: string) => ({
        variantId,
        quantityMilli: 1000,
        unitCostCents: 500,
      })
      const old = await as(app, store.owner).post('/purchases', {
        receivedAt: '1990-01-01T12:00:00.000Z',
        items: [line(live)],
      })
      expect(old.statusCode).toBe(400)
      const gone = await archivedVariant()
      const archived = await as(app, store.owner).post('/purchases', {
        items: [line(gone)],
      })
      expect(archived.statusCode).toBe(409)
      const fine = await as(app, store.owner).post('/purchases', {
        items: [line(live)],
      })
      expect(fine.statusCode).toBe(201)
    })

    it('L11: the API key list is owner only', async () => {
      expect((await as(app, store.cashier).get('/api-keys')).statusCode).toBe(
        403,
      )
      expect((await as(app, store.manager).get('/api-keys')).statusCode).toBe(
        403,
      )
      expect((await as(app, store.owner).get('/api-keys')).statusCode).toBe(200)
    })
  })

  describe('team routes of the organization plugin', () => {
    beforeEach(() => {
      ;(app.services.auth.auth.api as Json).getSession = realGetSession
    })

    /** A real signed-in member (cookie) of a real store, with the given role. */
    async function team() {
      const post = (cookie: string, path: string, payload: Json) =>
        app.inject({
          method: 'POST',
          url: `/auth${path}`,
          headers: { origin: ORIGIN, cookie },
          payload,
        })
      const get = (cookie: string, path: string) =>
        app.inject({
          method: 'GET',
          url: `/auth${path}`,
          headers: { origin: ORIGIN, cookie },
        })
      const up = async (name: string, email: string) => {
        const res = await post('', '/sign-up/email', {
          name,
          email,
          password: 'senha-super-secreta',
        })
        return {
          cookie: cookieOf(res.headers),
          id: (res.json() as Json).user.id,
        }
      }
      const owner = await up('Olga Owner', 'olga@test.dev')
      const org = (
        await post(owner.cookie, '/organization/create', {
          name: 'Olga Shop',
          slug: 'olga-shop',
        })
      ).json() as Json
      const joined = async (role: 'manager' | 'cashier', email: string) => {
        const user = await up(role, email)
        await prisma.member.create({
          data: { userId: user.id, organizationId: org.id, role },
        })
        const active = await post(user.cookie, '/organization/set-active', {
          organizationId: org.id,
        })
        expect(active.statusCode).toBe(200)
        // the new session cookie carries the active store
        const merged = new Map<string, string>()
        for (const part of `${user.cookie}; ${cookieOf(active.headers)}`.split(
          '; ',
        )) {
          const [name = '', ...value] = part.split('=')
          if (name) merged.set(name, value.join('='))
        }
        return {
          ...user,
          cookie: [...merged].map(([k, v]) => `${k}=${v}`).join('; '),
        }
      }
      const manager = await joined('manager', 'mara@test.dev')
      const cashier = await joined('cashier', 'caio@test.dev')
      return { post, get, org, owner, manager, cashier }
    }

    it('L11: cashier and manager cannot list members or invitations', async () => {
      const t = await team()
      for (const who of [t.cashier, t.manager]) {
        for (const path of [
          '/organization/list-members',
          '/organization/list-invitations',
        ]) {
          const res = await t.get(
            who.cookie,
            `${path}?organizationId=${t.org.id}`,
          )
          expect(res.statusCode).toBe(403)
        }
      }
    })

    it('L12: a refused member removal answers 403, not 401', async () => {
      const t = await team()
      const target = await prisma.member.findFirstOrThrow({
        where: { userId: t.cashier.id, organizationId: t.org.id },
      })
      const res = await t.post(
        t.manager.cookie,
        '/organization/remove-member',
        {
          memberIdOrEmail: target.id,
          organizationId: t.org.id,
        },
      )
      expect(res.statusCode).toBe(403)
      expect(await prisma.member.count({ where: { id: target.id } })).toBe(1)
    })

    it('M2-2: only the owner sees members and invitations of the store', async () => {
      const t = await team()
      await t.post(t.owner.cookie, '/organization/invite-member', {
        email: 'nova@test.dev',
        role: 'cashier',
        organizationId: t.org.id,
      })
      const path = `/organization/get-full-organization?organizationId=${t.org.id}`
      for (const who of [t.manager, t.cashier]) {
        const res = await t.get(who.cookie, path)
        expect(res.statusCode).toBe(200)
        expect(res.json()).toMatchObject({
          id: t.org.id,
          name: 'Olga Shop',
          members: [],
          invitations: [],
        })
        expect(res.body).not.toContain('@test.dev')
      }
      const full = (await t.get(t.owner.cookie, path)).json() as Json
      expect(full.members).toHaveLength(3)
      expect(full.invitations).toHaveLength(1)
    })
  })
})
