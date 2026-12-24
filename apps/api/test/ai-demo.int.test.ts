import { createHash } from 'node:crypto'
import { FakeAiClient, fakeJson } from '@repo/ai'
import { prisma } from '@repo/database'
import { env } from '@repo/env/server'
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
import { DEMO_CACHE, parseDemoCache } from '../src/modules/ai/demo-cache.js'
import rawCache from '../src/modules/ai/demo-cache.json' with { type: 'json' }
import { demoCacheFile } from '../src/modules/ai/demo-file.js'
import {
  DEMO_QUESTION_FACTS,
  DEMO_QUESTION_IDS,
  type DemoCachedAnswer,
  demoCacheKey,
} from '../src/modules/ai/demo-types.js'
import { DEMO_SAMPLE_IMAGE_SHA256 } from '../src/modules/ai/drafts.js'
import { DEMO_QUOTAS } from '../src/modules/demo/quota.js'
import { resetDemoData } from '../src/modules/demo/service.js'
import { DEMO_STORE_SLUG } from '../src/modules/demo/store.js'
import { addDays, localDate, storeTimezone } from '../src/utils/store-time.js'
import { buildTestApp } from './helpers/build-app.js'
import { createPlan, describeDb, resetDb } from './helpers/db.js'
import {
  as,
  createStore,
  installTestSession,
  type Json,
  type TestStore,
} from './helpers/store.js'

// 1x1 PNG
const PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const PNG_SHA = createHash('sha256')
  .update(Buffer.from(PNG_B64, 'base64'))
  .digest('hex')

const answer = { status: 'answered', answer: 'You sold 3 items.', chart: null }
const mutableEnv = env as unknown as Record<string, unknown>
const original = { demo: env.DEMO_MODE, orgId: env.AI_DEMO_ORG_ID }
const setDemo = (on: boolean) => {
  mutableEnv.DEMO_MODE = on
}

const cachedEntry = (asOf: string, text = 'Cached.'): DemoCachedAnswer => ({
  status: 'answered',
  answer: text,
  chart: null,
  asOf,
})

describeDb('AI in the public demo (fake client, no real model)', () => {
  let app: FastifyInstance
  let a: TestStore
  const quotas = { ...DEMO_QUOTAS }
  const savedCache = { ...DEMO_CACHE }

  beforeAll(async () => {
    app = await buildTestApp()
    installTestSession(app)
  })
  afterAll(() => app.close())
  beforeEach(async () => {
    await resetDb()
    app.services.approvals.resetLimits()
    app.services.ai.setClient(null)
    mutableEnv.AI_DEMO_ORG_ID = ''
    a = await createStore('A')
    const plan = await createPlan({
      features: {
        aiChat: 3,
        aiExtraction: 3,
        aiSummary: 3,
        aiRestock: 3,
        aiSpendMicroUsd: 2_000_000,
      },
    })
    await prisma.subscriptions.create({
      data: {
        ownerId: a.organizationId,
        ownerType: 'ORGANIZATION',
        planId: plan.id,
        status: 'ACTIVE',
        currentPeriodEnd: new Date(Date.now() + 86_400_000),
      },
    })
  })
  afterEach(() => {
    setDemo(original.demo)
    mutableEnv.AI_DEMO_ORG_ID = original.orgId
    Object.assign(DEMO_QUOTAS, quotas)
    DEMO_SAMPLE_IMAGE_SHA256.clear()
    for (const k of Object.keys(DEMO_CACHE)) delete DEMO_CACHE[k]
    Object.assign(DEMO_CACHE, savedCache)
    vi.restoreAllMocks()
  })

  const useFake = (...steps: unknown[]) => {
    const fake = new FakeAiClient(steps as never)
    app.services.ai.setClient(fake)
    return fake
  }
  const ask = (payload: object, ua = 'visitor-1') =>
    app.inject({
      method: 'POST',
      url: '/ai/demo/ask',
      headers: { 'user-agent': ua, 'accept-language': 'en' },
      payload,
    })
  const demoStoreId = async () =>
    (
      await prisma.organization.findUniqueOrThrow({
        where: { slug: DEMO_STORE_SLUG },
        select: { id: true },
      })
    ).id
  const todayOf = async (orgId: string) =>
    localDate(new Date(), await storeTimezone(orgId))

  // ── 1. The store is found by slug ───────────────────────────────────────

  it('demo mode: the store is found by the seed slug, before and after a real reset', async () => {
    setDemo(true)
    // no store yet (between the truncate and the reseed): 503, never 500
    const none = await app.inject({ method: 'GET', url: '/ai/demo/questions' })
    expect(none.statusCode).toBe(200)
    expect((none.json() as Json).enabled).toBe(false)
    expect((await ask({ question: 'sales today?' })).statusCode).toBe(503)

    await resetDemoData({ demoMode: true })
    const first = await demoStoreId()
    const fake = useFake(fakeJson(answer), fakeJson(answer))
    const list = await app.inject({
      method: 'GET',
      url: '/ai/demo/questions',
    })
    expect((list.json() as Json).enabled).toBe(true)
    const live = await ask({ question: 'sales today?' })
    expect(live.statusCode, live.body).toBe(200)
    expect(
      await prisma.aiCalls.count({ where: { organizationId: first } }),
    ).toBe(1)

    // the daily reset: a NEW id, and no manual id anywhere
    await resetDemoData({ demoMode: true })
    const second = await demoStoreId()
    expect(second).not.toBe(first)
    const again = await ask({ question: 'sales today?' })
    expect(again.statusCode, again.body).toBe(200)
    expect(
      await prisma.aiCalls.count({ where: { organizationId: second } }),
    ).toBe(1)
    expect(fake.calls).toHaveLength(2)
  }, 120_000)

  it('outside demo mode the slug is ignored and AI_DEMO_ORG_ID is the override', async () => {
    await prisma.organization.update({
      where: { id: a.organizationId },
      data: { slug: DEMO_STORE_SLUG },
    })
    const off = await app.inject({ method: 'GET', url: '/ai/demo/questions' })
    expect((off.json() as Json).enabled).toBe(false)
    expect((await ask({ question: 'x?' })).statusCode).toBe(503)

    mutableEnv.AI_DEMO_ORG_ID = a.organizationId
    useFake(fakeJson(answer))
    expect((await ask({ question: 'x?' })).statusCode).toBe(200)
  })

  // ── 2. The cache ────────────────────────────────────────────────────────

  it('the committed JSON file is well formed and a rewrite keeps it', () => {
    const parsed = parseDemoCache(rawCache)
    const raw = (rawCache as { answers: Record<string, unknown> }).answers
    // nothing was dropped as malformed
    expect(Object.keys(parsed)).toEqual(Object.keys(raw))
    for (const key of Object.keys(parsed)) {
      const [id] = key.split(':')
      expect(DEMO_QUESTION_IDS as readonly string[]).toContain(id)
    }
    const sample = {
      [demoCacheKey('lowStock', 'en')]: cachedEntry('2026-12-24'),
    }
    expect(parseDemoCache(JSON.parse(demoCacheFile(sample)))).toEqual(sample)
    // malformed entries are dropped, not thrown on
    expect(
      parseDemoCache({ answers: { 'today:en': { answer: 1 }, x: null } }),
    ).toEqual({})
  })

  it('the cache is a file, so the reset cannot wipe it; only daily answers of another date are not served', async () => {
    setDemo(true)
    await resetDemoData({ demoMode: true })
    const today = await todayOf(await demoStoreId())
    const yesterday = addDays(today, -1)
    expect(DEMO_QUESTION_FACTS.lowStock).toBe('stable')
    expect(DEMO_QUESTION_FACTS.today).toBe('daily')
    DEMO_CACHE[demoCacheKey('lowStock', 'en')] = cachedEntry(yesterday, 'Low.')
    DEMO_CACHE[demoCacheKey('today', 'en')] = cachedEntry(today, 'Fresh.')
    DEMO_CACHE[demoCacheKey('week', 'en')] = cachedEntry(yesterday, 'Old.')

    // the reset truncates every table; the answers are still there
    await resetDemoData({ demoMode: true })
    const fake = useFake(fakeJson(answer))

    const stable = await ask({ questionId: 'lowStock' })
    expect((stable.json() as Json).source).toBe('cache')
    expect((stable.json() as Json).answer).toBe('Low.')
    const fresh = await ask({ questionId: 'today' })
    expect((fresh.json() as Json).source).toBe('cache')
    expect(fake.calls).toHaveLength(0)

    const list = (
      (
        await app.inject({
          method: 'GET',
          url: '/ai/demo/questions',
          headers: { 'accept-language': 'en' },
        })
      ).json() as {
        questions: { id: string; cached: boolean }[]
      }
    ).questions
    const cached = (id: string) => list.find(q => q.id === id)?.cached
    expect(cached('lowStock')).toBe(true)
    expect(cached('today')).toBe(true)
    expect(cached('week')).toBe(false)

    // a daily answer of another date is asked live, under the visitor cap
    const stale = await ask({ questionId: 'week' })
    expect(stale.statusCode, stale.body).toBe(200)
    expect((stale.json() as Json).source).toBe('ai')
    expect(fake.calls).toHaveLength(1)
  }, 120_000)

  it('without a key the widget is on only while an answer of today is cached', async () => {
    setDemo(true)
    await resetDemoData({ demoMode: true })
    const enabled = async () =>
      (
        (
          await app.inject({
            method: 'GET',
            url: '/ai/demo/questions',
            headers: { 'accept-language': 'en' },
          })
        ).json() as Json
      ).enabled
    // no key, nothing cached: every question would fail
    expect(await enabled()).toBe(false)

    const today = await todayOf(await demoStoreId())
    DEMO_CACHE[demoCacheKey('week', 'en')] = cachedEntry(addDays(today, -1))
    expect(await enabled()).toBe(false)

    DEMO_CACHE[demoCacheKey('today', 'en')] = cachedEntry(today, 'Fresh.')
    expect(await enabled()).toBe(true)
  }, 120_000)

  it('a stale daily answer without a key is 404, not a wrong number', async () => {
    setDemo(true)
    await resetDemoData({ demoMode: true })
    const today = await todayOf(await demoStoreId())
    DEMO_CACHE[demoCacheKey('week', 'en')] = cachedEntry(addDays(today, -3))
    expect((await ask({ questionId: 'week' })).statusCode).toBe(404)
  }, 120_000)

  // ── 3. A reset in the middle of a request ───────────────────────────────

  it('a reset in the middle of a request is never a 500', async () => {
    setDemo(true)
    await resetDemoData({ demoMode: true })

    // the counters cannot be read (tables being truncated)
    const spy = vi
      .spyOn(
        app.services.ai as unknown as {
          visitorQuestionsLeft: () => Promise<number>
        },
        'visitorQuestionsLeft',
      )
      .mockRejectedValueOnce(new Error('relation does not exist'))
    DEMO_CACHE[demoCacheKey('lowStock', 'en')] = cachedEntry('2026-01-01')
    const res = await ask({ questionId: 'lowStock' })
    expect(res.statusCode).toBe(503)
    spy.mockRestore()

    // the store disappears while the model is "thinking"
    const inner = new FakeAiClient([fakeJson(answer)])
    app.services.ai.setClient({
      createMessage: async (
        ...args: Parameters<FakeAiClient['createMessage']>
      ) => {
        await resetTables()
        return inner.createMessage(...args)
      },
    } as never)
    const mid = await ask({ question: 'sales today?' })
    expect([200, 502, 503]).toContain(mid.statusCode)
  }, 120_000)

  async function resetTables() {
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "organization" RESTART IDENTITY CASCADE',
    )
  }

  // ── 4. Guards in demo mode ──────────────────────────────────────────────

  it('demo mode: visitors cannot upload their own photo; a sample image passes', async () => {
    const fake = useFake(fakeJson(invoice()))
    setDemo(true)
    const closed = await as(app, a.manager).post('/ai/extractions', {
      dataBase64: PNG_B64,
    })
    expect(closed.statusCode, closed.body).toBe(403)
    expect(closed.json()).toMatchObject({ code: 'demo_action_disabled' })
    expect(fake.calls).toHaveLength(0)

    DEMO_SAMPLE_IMAGE_SHA256.add(PNG_SHA)
    const sample = await as(app, a.manager).post('/ai/extractions', {
      dataBase64: PNG_B64,
    })
    expect(sample.statusCode, sample.body).toBe(200)
    expect(fake.calls).toHaveLength(1)
  })

  it('demo mode: confirming a draft respects the product and purchase caps', async () => {
    const shirt = await prisma.productVariants.create({
      data: {
        organizationId: a.organizationId,
        productId: (
          await prisma.products.create({
            data: { organizationId: a.organizationId, name: 'Shirt' },
          })
        ).id,
        sku: 'SH-1',
        priceCents: 5000,
        costCents: 2000,
      },
    })
    useFake(fakeJson(invoice()))
    const ex = await as(app, a.manager).post('/ai/extractions', {
      dataBase64: PNG_B64,
    })
    expect(ex.statusCode, ex.body).toBe(200)
    const draft = ex.json() as Json
    const lines = (withNew: boolean) => [
      {
        lineId: 1,
        include: true,
        variantId: shirt.id,
        quantityMilli: 2000,
        unitCostCents: 1000,
      },
      ...(withNew
        ? [
            {
              lineId: 2,
              include: true,
              variantId: null,
              name: 'Brand new cap',
              quantityMilli: 3000,
              unitCostCents: 1000,
              priceCents: 2500,
            },
          ]
        : []),
    ]
    const confirm = () =>
      as(app, a.manager).post(`/ai/drafts/${draft.id}/confirm`, {
        lines: lines(true),
      })

    setDemo(true)
    DEMO_QUOTAS.products = 1 // the seeded product already used it
    const noProducts = await confirm()
    expect(noProducts.statusCode, noProducts.body).toBe(429)
    expect(noProducts.json()).toMatchObject({
      code: 'demo_quota_reached',
      resource: 'products',
    })

    DEMO_QUOTAS.products = 50
    DEMO_QUOTAS.purchases = 0
    const noPurchases = await confirm()
    expect(noPurchases.statusCode, noPurchases.body).toBe(429)
    expect(noPurchases.json()).toMatchObject({ resource: 'purchases' })
    // nothing was received, and the draft can be confirmed again
    expect(await prisma.purchases.count()).toBe(0)
    expect(
      (
        await prisma.aiDrafts.findUniqueOrThrow({
          where: { id: draft.id as string },
        })
      ).status,
    ).toBe('PENDING')

    DEMO_QUOTAS.purchases = 100
    expect((await confirm()).statusCode).toBe(200)
    expect(await prisma.purchases.count()).toBe(1)
  })
})

const invoice = () => ({
  documentType: 'supplier_invoice',
  supplierName: 'Acme',
  invoiceNumber: 'NF-1',
  invoiceTotalText: '50,00',
  items: [
    {
      name: { value: 'Shirt', confidence: 'high' },
      barcode: { value: null, confidence: 'low' },
      size: { value: null, confidence: 'low' },
      color: { value: null, confidence: 'low' },
      unit: 'un',
      quantityText: '2',
      unitCostText: '10,00',
      salePriceText: null,
    },
    {
      name: { value: 'Brand new cap', confidence: 'high' },
      barcode: { value: null, confidence: 'low' },
      size: { value: null, confidence: 'low' },
      color: { value: null, confidence: 'low' },
      unit: 'un',
      quantityText: '3',
      unitCostText: '10,00',
      salePriceText: null,
    },
  ],
  warnings: [],
})
