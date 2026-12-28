import { randomUUID } from 'node:crypto'
import {
  FakeAiClient,
  fakeJson,
  fakeText,
  fakeToolUse,
  fakeUsage,
} from '@repo/ai'
import { prisma } from '@repo/database'
import { env } from '@repo/env/server'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { DEMO_CACHE } from '../src/modules/ai/demo-cache.js'
import { localDate, storeTimezone } from '../src/utils/store-time.js'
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

const FEATURES = {
  aiChat: 3,
  aiExtraction: 3,
  aiSummary: 3,
  aiRestock: 3,
  aiSpendMicroUsd: 2_000_000,
}

const answer = { status: 'answered', answer: 'You sold 3 items.', chart: null }

describeDb('AI server (integração, cliente falso)', () => {
  let app: FastifyInstance
  let a: TestStore
  let b: TestStore
  let seq = 0

  beforeAll(async () => {
    app = await buildTestApp()
    installTestSession(app)
  })
  afterAll(() => app.close())

  const subscribe = async (organizationId: string, features: object) => {
    const plan = await createPlan({ features })
    await prisma.subscriptions.create({
      data: {
        ownerId: organizationId,
        ownerType: 'ORGANIZATION',
        planId: plan.id,
        status: 'ACTIVE',
        currentPeriodEnd: new Date(Date.now() + 86_400_000),
      },
    })
  }

  beforeEach(async () => {
    await resetDb()
    app.services.approvals.resetLimits()
    app.services.ai.setClient(null)
    a = await createStore('A')
    b = await createStore('B')
    seq = 0
    await subscribe(a.organizationId, FEATURES)
    await subscribe(b.organizationId, FEATURES)
  })

  const useFake = (
    ...steps: NonNullable<ConstructorParameters<typeof FakeAiClient>[0]>
  ) => {
    const fake = new FakeAiClient(steps)
    app.services.ai.setClient(fake)
    return fake
  }

  async function seedVariant(
    organizationId: string,
    name: string,
    stockMilli = 10_000,
  ) {
    const product = await prisma.products.create({
      data: { organizationId, name },
    })
    const variant = await prisma.productVariants.create({
      data: {
        organizationId,
        productId: product.id,
        sku: `SKU-${++seq}`,
        priceCents: 5000,
        costCents: 2000,
        minStockMilli: 2000,
      },
    })
    await prisma.stockLevels.create({
      data: {
        organizationId,
        variantId: variant.id,
        quantityMilli: stockMilli,
      },
    })
    return variant
  }

  // ── Access ────────────────────────────────────────────────────────────────

  it('cashier gets 403 on every store AI route', async () => {
    useFake()
    const cashier = as(app, a.cashier)
    expect((await cashier.get('/ai/status')).statusCode).toBe(403)
    expect(
      (await cashier.post('/ai/chat', { question: 'hi' })).statusCode,
    ).toBe(403)
    expect(
      (await cashier.post('/ai/extractions', { dataBase64: PNG_B64 }))
        .statusCode,
    ).toBe(403)
    expect(
      (await cashier.post('/ai/restock', { targetDays: 14 })).statusCode,
    ).toBe(403)
  })

  it('manager and owner can read the status; without a key the AI is off', async () => {
    const res = await as(app, a.manager).get('/ai/status')
    expect(res.statusCode, res.body).toBe(200)
    const body = res.json() as Json
    expect(body.enabled).toBe(false)
    expect((body.spend as Json).limitMicroUsd).toBe(2_000_000)

    const chat = await as(app, a.owner).post('/ai/chat', { question: 'sales?' })
    expect(chat.statusCode).toBe(503)
    expect(chat.body).toMatch(/not|off|disabled|key/i)
    // the rest of the system keeps working
    expect(
      (await as(app, a.owner).get('/reports/dashboard?period=today'))
        .statusCode,
    ).toBe(200)
  })

  // ── Chat ──────────────────────────────────────────────────────────────────

  it('chat: runs the tool with the session store, answers, records usage and spend', async () => {
    await seedVariant(a.organizationId, 'Shirt', 1000)
    await seedVariant(b.organizationId, 'Other store item', 1000)
    const fake = useFake(
      fakeToolUse(
        'get_stock_status',
        { filter: 'all', noSalesDays: null, productId: null, limit: 20 },
        'tu1',
      ),
      fakeJson(answer, {
        usage: fakeUsage({ inputTokens: 5000, outputTokens: 500 }),
      }),
    )
    const res = await as(app, a.manager).post('/ai/chat', {
      question: 'What is low?',
    })
    expect(res.statusCode, res.body).toBe(200)
    const body = res.json() as Json
    expect(body.answer).toBe('You sold 3 items.')
    expect(body.conversationId).toMatch(/^[0-9a-f-]{36}$/)

    // the tool result the model saw only has store A
    const second = JSON.stringify(fake.calls[1]?.messages)
    expect(second).toContain('Shirt')
    expect(second).not.toContain('Other store item')

    const calls = await prisma.aiCalls.findMany()
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({
      organizationId: a.organizationId,
      feature: 'chat',
      outcome: 'ok',
    })
    expect(calls[0]?.costMicroUsd).toBeGreaterThan(0)

    const status = (await as(app, a.manager).get('/ai/status')).json() as Json
    expect(
      (status.usage as Json[]).find(u => u.metric === 'aiChat')?.used,
    ).toBe(1)
    expect((status.spend as Json).usedMicroUsd).toBe(calls[0]?.costMicroUsd)
  })

  it('chat: keeps the conversation per user and rejects another store/user id', async () => {
    useFake(fakeJson(answer), fakeJson(answer))
    const first = (
      await as(app, a.manager).post('/ai/chat', { question: 'one' })
    ).json() as Json
    const again = await as(app, a.manager).post('/ai/chat', {
      question: 'two',
      conversationId: first.conversationId,
    })
    expect(again.statusCode, again.body).toBe(200)
    expect(await prisma.aiChatMessages.count()).toBe(4)

    const other = await as(app, a.owner).post('/ai/chat', {
      question: 'two',
      conversationId: first.conversationId,
    })
    expect(other.statusCode).toBe(404)
  })

  it('chat: monthly count quota blocks, and a failure gives the count back', async () => {
    useFake(
      new Error('network down'),
      fakeJson(answer),
      fakeJson(answer),
      fakeJson(answer),
    )
    const failed = await as(app, a.manager).post('/ai/chat', { question: 'q' })
    expect(failed.statusCode).toBe(502)
    for (let i = 0; i < 3; i++)
      expect(
        (await as(app, a.manager).post('/ai/chat', { question: 'q' }))
          .statusCode,
      ).toBe(200)
    // 3 used of 3: the failed call did not consume one
    const blocked = await as(app, a.manager).post('/ai/chat', { question: 'q' })
    expect(blocked.statusCode).toBe(429)
    // Standard limit error: code, resource, limit (no `metric`).
    expect(blocked.json()).toMatchObject({
      code: 'ai_quota_reached',
      resource: 'aiChat',
      limit: 3,
    })
    expect(blocked.json()).not.toHaveProperty('metric')
    expect(await prisma.aiCalls.count({ where: { outcome: 'failed' } })).toBe(1)
  })

  it('chat: concurrent calls never exceed the quota', async () => {
    useFake(...Array.from({ length: 8 }, () => fakeJson(answer)))
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        as(app, a.manager).post('/ai/chat', { question: 'q' }),
      ),
    )
    const ok = results.filter(r => r.statusCode === 200).length
    expect(ok).toBe(3)
    expect(results.filter(r => r.statusCode === 429)).toHaveLength(5)
  })

  it('chat: the spend cap blocks before the model is called', async () => {
    await prisma.usageCounters.deleteMany()
    const cheap = await createStore('Cheap')
    await subscribe(cheap.organizationId, { ...FEATURES, aiSpendMicroUsd: 10 })
    const fake = useFake(fakeJson(answer))
    const res = await as(app, cheap.manager).post('/ai/chat', { question: 'q' })
    expect(res.statusCode).toBe(429)
    expect(res.json()).toMatchObject({
      code: 'ai_budget_reached',
      resource: 'aiSpendMicroUsd',
    })
    expect(fake.calls).toHaveLength(0)
  })

  it('chat: a plan without the AI metrics fails closed', async () => {
    const bare = await createStore('Bare')
    await subscribe(bare.organizationId, { seats: 5 })
    const fake = useFake(fakeJson(answer))
    const res = await as(app, bare.manager).post('/ai/chat', { question: 'q' })
    expect(res.statusCode).toBe(429)
    expect(fake.calls).toHaveLength(0)
  })

  it('chat: an invalid answer is a 502 and the count is refunded', async () => {
    useFake(fakeText('not json'))
    const res = await as(app, a.manager).post('/ai/chat', { question: 'q' })
    expect(res.statusCode).toBe(502)
    const status = (await as(app, a.manager).get('/ai/status')).json() as Json
    expect(
      (status.usage as Json[]).find(u => u.metric === 'aiChat')?.used,
    ).toBe(0)
  })

  // ── Photo / invoice ───────────────────────────────────────────────────────

  const invoice = (over: Json = {}) => ({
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
    ...over,
  })

  it('extraction: builds a reviewable draft and writes nothing', async () => {
    const shirt = await seedVariant(a.organizationId, 'Shirt', 0)
    useFake(fakeJson(invoice()))
    const res = await as(app, a.manager).post('/ai/extractions', {
      dataBase64: PNG_B64,
    })
    expect(res.statusCode, res.body).toBe(200)
    const draft = res.json() as Json
    const payload = draft.payload as Json
    expect(draft.status).toBe('PENDING')
    expect(payload.invoiceTotalCents).toBe(5000)
    expect(payload.itemsTotalCents).toBe(5000)
    expect(payload.totalMatches).toBe(true)
    const lines = payload.lines as Json[]
    expect((lines[0]?.match as Json | null)?.variantId).toBe(shirt.id)
    expect(lines[1]?.match).toBeNull()
    // sale price is never invented
    expect(lines[1]?.labelPriceCents).toBeNull()
    expect(
      await prisma.products.count({
        where: { organizationId: a.organizationId },
      }),
    ).toBe(1)
    expect(await prisma.purchases.count()).toBe(0)
  })

  it('extraction: refuses a non-image, a bad base64 payload and an unreadable document', async () => {
    useFake(fakeJson(invoice({ documentType: 'unrecognized', items: [] })))
    const pdf = Buffer.from('%PDF-1.7 not an image at all').toString('base64')
    expect(
      (await as(app, a.manager).post('/ai/extractions', { dataBase64: pdf }))
        .statusCode,
    ).toBe(415)
    const res = await as(app, a.manager).post('/ai/extractions', {
      dataBase64: PNG_B64,
    })
    expect(res.statusCode).toBe(422)
    // the quota came back after the soft failure
    const status = (await as(app, a.manager).get('/ai/status')).json() as Json
    expect(
      (status.usage as Json[]).find(u => u.metric === 'aiExtraction')?.used,
    ).toBe(0)
  })

  it('draft confirm: writes through the normal flow once, is idempotent, audited as AI', async () => {
    const shirt = await seedVariant(a.organizationId, 'Shirt', 0)
    useFake(fakeJson(invoice()))
    const draft = (
      await as(app, a.manager).post('/ai/extractions', { dataBase64: PNG_B64 })
    ).json() as Json
    const body = {
      invoiceNumber: 'NF-1',
      lines: [
        {
          lineId: 1,
          include: true,
          variantId: shirt.id,
          quantityMilli: 2000,
          unitCostCents: 1000,
        },
        {
          lineId: 2,
          include: true,
          variantId: null,
          name: 'Brand new cap',
          quantityMilli: 3000,
          unitCostCents: 1000,
          priceCents: 2500,
        },
      ],
    }
    const first = await as(app, a.manager).post(
      `/ai/drafts/${draft.id}/confirm`,
      body,
    )
    expect(first.statusCode, first.body).toBe(200)
    const done = first.json() as Json
    expect(done.alreadyConfirmed).toBe(false)
    expect((done.createdVariantIds as string[]).length).toBe(1)

    const again = await as(app, a.manager).post(
      `/ai/drafts/${draft.id}/confirm`,
      body,
    )
    expect(again.statusCode, again.body).toBe(200)
    expect((again.json() as Json).alreadyConfirmed).toBe(true)

    expect(await prisma.purchases.count()).toBe(1)
    expect(
      await prisma.products.count({
        where: { organizationId: a.organizationId },
      }),
    ).toBe(2)
    const stock = await prisma.stockLevels.findFirstOrThrow({
      where: { variantId: shirt.id },
    })
    expect(stock.quantityMilli).toBe(2000)

    const audit = await prisma.auditLogs.findFirstOrThrow({
      where: { action: 'ai_draft.confirm' },
    })
    expect(audit.actorId).toBe(a.manager.userId)
    expect((audit.metadata as Json).origin).toBe('ai')

    // a confirmed draft cannot be discarded
    const discard = await as(app, a.manager).post(
      `/ai/drafts/${draft.id}/discard`,
    )
    expect(discard.statusCode).toBe(409)
  })

  it('draft confirm: a new product needs a sale price from the person', async () => {
    useFake(fakeJson(invoice()))
    const draft = (
      await as(app, a.manager).post('/ai/extractions', { dataBase64: PNG_B64 })
    ).json() as Json
    const res = await as(app, a.manager).post(
      `/ai/drafts/${draft.id}/confirm`,
      {
        lines: [
          {
            lineId: 2,
            include: true,
            variantId: null,
            name: 'Cap',
            quantityMilli: 1000,
            unitCostCents: 1000,
          },
        ],
      },
    )
    expect(res.statusCode).toBeGreaterThanOrEqual(400)
    expect(res.statusCode).toBeLessThan(500)
    expect(
      await prisma.products.count({
        where: { organizationId: a.organizationId },
      }),
    ).toBe(0)
    // still pending: the person can fix it and try again
    const view = (
      await as(app, a.manager).get(`/ai/drafts/${draft.id}`)
    ).json() as Json
    expect(view.status).toBe('PENDING')
  })

  it('drafts are isolated per store', async () => {
    useFake(fakeJson(invoice()))
    const draft = (
      await as(app, a.manager).post('/ai/extractions', { dataBase64: PNG_B64 })
    ).json() as Json
    expect(
      (await as(app, b.manager).get(`/ai/drafts/${draft.id}`)).statusCode,
    ).toBe(404)
    expect(
      (await as(app, b.manager).post(`/ai/drafts/${draft.id}/discard`))
        .statusCode,
    ).toBe(404)
    expect(
      (
        await as(app, b.manager).post(`/ai/drafts/${draft.id}/confirm`, {
          lines: [
            { lineId: 1, include: false, quantityMilli: 0, unitCostCents: 0 },
          ],
        })
      ).statusCode,
    ).toBe(404)
  })

  it('discard marks the draft and audits it', async () => {
    useFake(fakeJson(invoice()))
    const draft = (
      await as(app, a.manager).post('/ai/extractions', { dataBase64: PNG_B64 })
    ).json() as Json
    const res = await as(app, a.manager).post(`/ai/drafts/${draft.id}/discard`)
    expect(res.statusCode, res.body).toBe(200)
    expect(
      await prisma.auditLogs.count({ where: { action: 'ai_draft.discard' } }),
    ).toBe(1)
  })

  // ── Closing summary ───────────────────────────────────────────────────────

  async function closedSession() {
    const open = (
      await as(app, a.cashier).post('/cash-sessions', {
        openingFloatCents: 10_000,
      })
    ).json() as Json
    const closed = await as(app, a.cashier).post(
      `/cash-sessions/${open.id}/close`,
      {
        countedCents: 9_500,
      },
    )
    expect(closed.statusCode, closed.body).toBe(200)
    return open.id as string
  }

  it('closing summary: fixed text when the AI is off, and it can be saved', async () => {
    const id = await closedSession()
    const res = await as(app, a.manager).post('/ai/closing-summary', {
      cashSessionId: id,
    })
    expect(res.statusCode, res.body).toBe(200)
    const body = res.json() as Json
    expect(body.source).toBe('fallback')
    expect((body.summary as Json).headline).toBeTruthy()

    const saved = await as(app, a.manager).post('/ai/closing-summary/save', {
      cashSessionId: id,
      summary: body.summary,
    })
    expect(saved.statusCode, saved.body).toBe(200)
    const row = await prisma.cashSessions.findUniqueOrThrow({ where: { id } })
    expect(row.closingSummaryById).toBe(a.manager.userId)
  })

  it('closing summary: uses the model only when every number is in the facts', async () => {
    const id = await closedSession()
    useFake(
      fakeJson({
        headline: 'Sold 999 pieces',
        highlights: [],
        anomalies: [],
        runningOut: [],
      }),
    )
    const invented = (
      await as(app, a.manager).post('/ai/closing-summary', {
        cashSessionId: id,
      })
    ).json() as Json
    expect(invented.source).toBe('fallback')

    useFake(
      fakeJson({
        headline: 'Quiet shift.',
        highlights: [],
        anomalies: [],
        runningOut: [],
      }),
    )
    const good = (
      await as(app, a.manager).post('/ai/closing-summary', {
        cashSessionId: id,
      })
    ).json() as Json
    expect(good.source).toBe('ai')
  })

  it('closing summary: other store sessions are not found; open sessions are refused', async () => {
    const id = await closedSession()
    expect(
      (
        await as(app, b.manager).post('/ai/closing-summary', {
          cashSessionId: id,
        })
      ).statusCode,
    ).toBe(404)
    const open = (
      await as(app, b.cashier).post('/cash-sessions', { openingFloatCents: 0 })
    ).json() as Json
    expect(
      (
        await as(app, b.manager).post('/ai/closing-summary', {
          cashSessionId: open.id,
        })
      ).statusCode,
    ).toBe(409)
  })

  // ── Restock ───────────────────────────────────────────────────────────────

  it('restock: quantities come from the code; the model cannot change them', async () => {
    const v = await seedVariant(a.organizationId, 'Shirt', 3000)
    await as(app, a.cashier).post('/cash-sessions', { openingFloatCents: 0 })
    const sold = await as(app, a.cashier).post('/sales', {
      clientRequestId: randomUUID(),
      code: 'C1-000001',
      items: [
        {
          variantId: v.id,
          quantityMilli: 2000,
          unitPriceCents: 5000,
          discountCents: 0,
        },
      ],
      payments: [{ method: 'CASH', amountCents: 10_000 }],
    })
    expect(sold.statusCode, sold.body).toBe(201)

    // The model tries to push a quantity and an invented number in the reason.
    useFake(
      fakeJson({
        summary: 'Buy 777 shirts.',
        groups: [
          {
            supplierRef: null,
            items: [
              {
                variantRef: v.id,
                urgency: 'now',
                reason: 'Only 1 left, 555 sold.',
              },
            ],
          },
        ],
      }),
    )
    const res = await as(app, a.manager).post('/ai/restock', { targetDays: 28 })
    expect(res.statusCode, res.body).toBe(200)
    const body = res.json() as Json
    const plan = body.plan as Json
    const item = (plan.items as Json[])[0] as Json
    // 2 pieces in 28 days = 1/14 per day; 28 days target -> 2, stock 1 -> buy 1
    expect(item.variantId).toBe(v.id)
    expect(item.soldMilli).toBe(2000)
    expect(item.suggestedMilli).toBe(1000)
    // invented numbers are dropped, the server text is kept
    expect(item.reason).toBeNull()
    expect(plan.summary).toBeNull()

    const draft = await prisma.aiDrafts.findUniqueOrThrow({
      where: { id: body.draftId as string },
    })
    expect(draft.kind).toBe('RESTOCK_PLAN')
    expect(draft.status).toBe('PENDING')
  })

  it('restock: works without the AI (the list is the same, no model call)', async () => {
    const v = await seedVariant(a.organizationId, 'Shirt', 1000)
    void v
    const res = await as(app, a.manager).post('/ai/restock', { targetDays: 14 })
    expect(res.statusCode, res.body).toBe(200)
    expect((res.json() as Json).source).toBe('fallback')
  })

  // ── Demo ──────────────────────────────────────────────────────────────────

  const mutableEnv = env as unknown as Record<string, unknown>
  const original = { ...env }
  const restoreEnv = () => {
    mutableEnv.AI_DEMO_ORG_ID = original.AI_DEMO_ORG_ID
    mutableEnv.AI_DEMO_FREE_QUESTIONS = original.AI_DEMO_FREE_QUESTIONS
    mutableEnv.AI_DEMO_DAILY_BUDGET_USD = original.AI_DEMO_DAILY_BUDGET_USD
  }

  it('demo: off without a demo store; questions list is public', async () => {
    const list = await app.inject({ method: 'GET', url: '/ai/demo/questions' })
    expect(list.statusCode, list.body).toBe(200)
    expect((list.json() as Json).enabled).toBe(false)
    const ask = await app.inject({
      method: 'POST',
      url: '/ai/demo/ask',
      payload: { question: 'sales today?' },
    })
    expect(ask.statusCode).toBe(503)
  })

  it('demo: typed questions are capped per visitor and by the daily spend', async () => {
    mutableEnv.AI_DEMO_ORG_ID = a.organizationId
    mutableEnv.AI_DEMO_FREE_QUESTIONS = 2
    try {
      const fake = useFake(fakeJson(answer), fakeJson(answer), fakeJson(answer))
      const ask = (ua = 'visitor-1') =>
        app.inject({
          method: 'POST',
          url: '/ai/demo/ask',
          headers: { 'user-agent': ua },
          payload: { question: 'sales today?' },
        })
      const r1 = await ask()
      expect(r1.statusCode, r1.body).toBe(200)
      expect((r1.json() as Json).freeQuestionsLeft).toBe(1)
      expect((await ask()).statusCode).toBe(200)
      expect((await ask()).statusCode).toBe(429)
      expect(fake.calls).toHaveLength(2)
      // another visitor still has questions
      expect((await ask('visitor-2')).statusCode).toBe(200)

      // the daily spend cap stops everybody
      mutableEnv.AI_DEMO_DAILY_BUDGET_USD = 0.000001
      const blocked = await ask('visitor-3')
      expect(blocked.statusCode).toBe(429)
      expect(fake.calls).toHaveLength(3)
    } finally {
      restoreEnv()
    }
  })

  it('demo: suggested questions cost nothing and never call the model', async () => {
    mutableEnv.AI_DEMO_ORG_ID = a.organizationId
    try {
      const fake = useFake()
      const key = 'today:en'
      const hadCache = key in DEMO_CACHE
      ;(DEMO_CACHE as Record<string, unknown>)[key] = {
        status: 'answered',
        answer: 'Cached answer.',
        chart: null,
        asOf: localDate(new Date(), await storeTimezone(a.organizationId)),
      }
      try {
        const res = await app.inject({
          method: 'POST',
          url: '/ai/demo/ask',
          headers: { 'accept-language': 'en' },
          payload: { questionId: 'today' },
        })
        expect(res.statusCode, res.body).toBe(200)
        expect((res.json() as Json).source).toBe('cache')
        expect(fake.calls).toHaveLength(0)
        expect(await prisma.aiCalls.count()).toBe(0)
      } finally {
        if (!hadCache) delete (DEMO_CACHE as Record<string, unknown>)[key]
      }
      app.services.ai.setClient(null)
      const missing = await app.inject({
        method: 'POST',
        url: '/ai/demo/ask',
        headers: { 'accept-language': 'en' },
        payload: { questionId: 'profit' },
      })
      expect(missing.statusCode).toBe(404)
    } finally {
      restoreEnv()
    }
  })

  it('/entitlements/track no longer accepts AI metrics from the client', async () => {
    const res = await as(app, a.owner).post('/entitlements/track', {
      metric: 'aiChat',
    })
    expect(res.statusCode).toBe(400)
  })
})
