import { randomUUID } from 'node:crypto'
import { prisma } from '@repo/database'
import type { FastifyInstance } from 'fastify'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from 'vitest'
import { jobs } from '@/jobs/index.js'
import { verifyPin } from '@/modules/approvals/pin.js'
import { DEMO_QUOTAS } from '@/modules/demo/quota.js'
import { DEMO_MANAGER_PIN, ensureDemoUsers } from '@/scripts/seed-demo-users.js'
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
const setDemo = (on: boolean) => {
  ;(env as { DEMO_MODE: boolean }).DEMO_MODE = on
}

describeDb('demo guard (DEMO_MODE on and off)', () => {
  let app: FastifyInstance
  let a: TestStore
  const quotas = { ...DEMO_QUOTAS }

  beforeAll(async () => {
    app = await buildTestApp()
    installTestSession(app)
  })
  afterAll(() => app.close())
  beforeEach(async () => {
    await resetDb()
    app.services.approvals.resetLimits()
    a = await createStore('Demo')
  })
  afterEach(() => {
    setDemo(original)
    Object.assign(DEMO_QUOTAS, quotas)
    vi.restoreAllMocks()
  })

  const authPost = (url: string, language = 'en') =>
    app.inject({
      method: 'POST',
      url,
      headers: {
        origin: 'http://localhost:5180',
        'accept-language': language,
      },
      payload: {},
    })

  const CLOSED = [
    '/auth/change-password',
    '/auth/change-email',
    '/auth/update-user',
    '/auth/delete-user',
    '/auth/revoke-other-sessions',
    '/auth/organization/invite-member',
    '/auth/organization/remove-member',
    '/auth/organization/update-member-role',
    '/auth/organization/update',
    '/auth/organization/delete',
    '/auth/request-password-reset',
    '/auth/forget-password',
    '/auth/send-verification-email',
    '/auth/email-otp/send-verification-otp',
  ]

  it('on: closes account, member, store and e-mail routes with 403 demo_action_disabled', async () => {
    setDemo(true)
    for (const url of CLOSED) {
      const res = await authPost(url)
      expect(res.statusCode, url).toBe(403)
      expect(res.json(), url).toMatchObject({
        status: 403,
        code: 'demo_action_disabled',
        detail: 'Turned off in the demo',
      })
    }
  })

  it('on: the refusal speaks pt-BR and es', async () => {
    setDemo(true)
    expect(
      (await authPost('/auth/change-password', 'pt-BR')).json().detail,
    ).toBe('Desligado na demonstração')
    expect((await authPost('/auth/change-password', 'es')).json().detail).toBe(
      'Desactivado en la demostración',
    )
  })

  it('off: the same routes are not touched by the guard', async () => {
    setDemo(false)
    for (const url of CLOSED) {
      const res = await authPost(url)
      expect(res.json()?.code, url).not.toBe('demo_action_disabled')
      expect(res.statusCode, url).not.toBe(403)
    }
  })

  it('on: sign in and sign out still work', async () => {
    setDemo(true)
    const bad = await authPost('/auth/sign-in/email')
    expect(bad.json()?.code).not.toBe('demo_action_disabled')
    expect((await authPost('/auth/sign-out')).statusCode).not.toBe(403)
  })

  it('on: no e-mail is queued, off: it is', async () => {
    const spy = vi.spyOn(jobs, 'enqueue').mockResolvedValue(undefined as never)
    const { enqueue } = await import('@/jobs/index.js')
    setDemo(true)
    await enqueue('email', {
      template: 'notification',
      to: 'x@example.test',
      title: 't',
    } as never)
    expect(spy).not.toHaveBeenCalled()
    // other jobs are not affected
    await enqueue('sweep-trials', undefined as never)
    expect(spy).toHaveBeenCalledTimes(1)
    setDemo(false)
    await enqueue('email', {
      template: 'notification',
      to: 'x@example.test',
      title: 't',
    } as never)
    expect(spy).toHaveBeenCalledTimes(2)
  })

  it('on: the approval PIN cannot be set or changed; off: it can', async () => {
    setDemo(true)
    const blocked = await as(app, a.manager).put('/approval-pin', {
      pin: '1357',
    })
    expect(blocked.statusCode).toBe(403)
    expect(blocked.json()).toMatchObject({ code: 'demo_action_disabled' })
    // reading the status and checking a PIN stay open
    expect((await as(app, a.manager).get('/approval-pin')).statusCode).toBe(200)

    setDemo(false)
    expect(
      (await as(app, a.manager).put('/approval-pin', { pin: '1357' }))
        .statusCode,
    ).toBe(200)
  })

  it('on: the avatar upload is closed; off: it answers as before (storage off, 503)', async () => {
    setDemo(true)
    const blocked = await as(app, a.manager).post('/uploads/avatar', {
      contentType: 'image/png',
    })
    expect(blocked.statusCode).toBe(403)
    expect(blocked.json()).toMatchObject({ code: 'demo_action_disabled' })
    setDemo(false)
    expect(
      (
        await as(app, a.manager).post('/uploads/avatar', {
          contentType: 'image/png',
        })
      ).statusCode,
    ).toBe(503)
  })

  it('GET /demo/config shows the manager PIN only in demo mode', async () => {
    setDemo(true)
    const on = (await app.inject({ method: 'GET', url: '/demo/config' })).json()
    expect(on).toMatchObject({ enabled: true, managerPin: DEMO_MANAGER_PIN })
    setDemo(false)
    const off = (
      await app.inject({ method: 'GET', url: '/demo/config' })
    ).json()
    expect(off).toEqual({ enabled: false, accounts: [], managerPin: null })
  })

  it('the demo seed gives owner and manager the PIN it shows (and not the cashier)', async () => {
    await prisma.organization.deleteMany()
    const org = await prisma.organization.create({
      data: { name: 'Trama Moda', slug: 'trama-moda' },
    })
    await ensureDemoUsers({ environment: 'development' })
    const pins = await prisma.approvalPins.findMany({
      where: { organizationId: org.id },
    })
    const users = await prisma.users.findMany({
      where: { id: { in: pins.map(p => p.userId) } },
    })
    expect(users.map(u => u.email).sort()).toEqual([
      'manager@trama-moda.test',
      'owner@trama-moda.test',
    ])
    for (const p of pins) {
      expect(await verifyPin(DEMO_MANAGER_PIN, p.pinHash)).toBe(true)
    }
    // running again keeps what is there
    await ensureDemoUsers({ environment: 'development' })
    expect(await prisma.approvalPins.count()).toBe(2)
  })

  // ── Daily volume caps ─────────────────────────────────────────────────────
  const productBody = (n: number) => ({
    name: `Tee ${n}`,
    variants: [{ sku: `T-${n}`, priceCents: 1000 }],
  })

  it('on: products stop at the daily cap with 429; off: no cap', async () => {
    setDemo(true)
    DEMO_QUOTAS.products = 2
    const create = (n: number) =>
      as(app, a.owner).post('/products', productBody(n))
    expect((await create(1)).statusCode).toBe(201)
    expect((await create(2)).statusCode).toBe(201)
    const over = await create(3)
    expect(over.statusCode).toBe(429)
    expect(over.json()).toMatchObject({
      code: 'demo_quota_reached',
      resource: 'products',
      limit: 2,
    })
    expect(over.json().detail).toContain('daily limit of products')
    // the quick product counts too
    expect(
      (
        await as(app, a.manager).post('/products/quick', {
          name: 'Gum',
          priceCents: 100,
          barcode: '7891234567895',
        })
      ).statusCode,
    ).toBe(429)
    // another store has its own count
    const b = await createStore('Other')
    expect(
      (await as(app, b.owner).post('/products', productBody(9))).statusCode,
    ).toBe(201)

    setDemo(false)
    expect((await create(3)).statusCode).toBe(201)
  })

  it('on: financial entries stop at the daily cap with 429; off: no cap', async () => {
    setDemo(true)
    DEMO_QUOTAS.entries = 1
    const cats = (await as(app, a.owner).get('/financial-categories')).json()
    const category = (cats.items as Json[]).find(c => c.systemKey === 'rent')
      ?.id as string
    const entry = {
      direction: 'PAYABLE',
      categoryId: category,
      description: 'Rent',
      amountCents: 3000,
      dueDate: new Date().toISOString().slice(0, 10),
    }
    expect(
      (await as(app, a.owner).post('/financial-entries', entry)).statusCode,
    ).toBe(201)
    const over = await as(app, a.owner).post('/financial-entries', entry)
    expect(over.statusCode).toBe(429)
    expect(over.json()).toMatchObject({
      code: 'demo_quota_reached',
      resource: 'entries',
    })
    setDemo(false)
    expect(
      (await as(app, a.owner).post('/financial-entries', entry)).statusCode,
    ).toBe(201)
  })

  it('on: sales stop at the daily cap with 429 (a replay still answers); off: no cap', async () => {
    const product = await prisma.products.create({
      data: { organizationId: a.organizationId, name: 'P', unit: 'UNIT' },
    })
    const variant = await prisma.productVariants.create({
      data: {
        organizationId: a.organizationId,
        productId: product.id,
        sku: 'S-1',
        priceCents: 1000,
        costCents: 400,
      },
    })
    await prisma.stockLevels.create({
      data: {
        organizationId: a.organizationId,
        variantId: variant.id,
        quantityMilli: 50_000,
      },
    })
    expect(
      (
        await as(app, a.cashier).post('/cash-sessions', {
          openingFloatCents: 10_000,
        })
      ).statusCode,
    ).toBe(201)
    let seq = 0
    const sale = (id: string = randomUUID()) => ({
      clientRequestId: id,
      code: `C1-${String(++seq).padStart(6, '0')}`,
      items: [
        { variantId: variant.id, quantityMilli: 1000, unitPriceCents: 1000 },
      ],
      payments: [{ method: 'CASH', amountCents: 1000 }],
    })

    setDemo(true)
    DEMO_QUOTAS.sales = 1
    const first = sale()
    expect((await as(app, a.cashier).post('/sales', first)).statusCode).toBe(
      201,
    )
    const over = await as(app, a.cashier).post('/sales', sale())
    expect(over.statusCode).toBe(429)
    expect(over.json() as Json).toMatchObject({
      code: 'demo_quota_reached',
    })
    // the register retrying a sale it already sent is not a new sale
    expect((await as(app, a.cashier).post('/sales', first)).statusCode).toBe(
      200,
    )

    setDemo(false)
    expect((await as(app, a.cashier).post('/sales', sale())).statusCode).toBe(
      201,
    )
  })
})
