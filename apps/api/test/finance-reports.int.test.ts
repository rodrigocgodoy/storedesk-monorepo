import { randomUUID } from 'node:crypto'
import { prisma } from '@repo/database'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { getDashboard } from '../src/modules/reports/service.js'
import { seedDemoActivity } from '../src/scripts/seed-demo-activity.js'
import { addDays, localDate } from '../src/utils/store-time.js'
import { buildTestApp } from './helpers/build-app.js'
import { createUser, describeDb, resetDb } from './helpers/db.js'
import {
  as,
  createStore,
  installTestSession,
  type Json,
  type TestMember,
  type TestStore,
} from './helpers/store.js'

const TZ = 'America/Sao_Paulo'
const today = () => localDate(new Date(), TZ)

describeDb('finance and reports (integração)', () => {
  let app: FastifyInstance
  let a: TestStore
  let b: TestStore
  let seq = 0

  beforeAll(async () => {
    app = await buildTestApp()
    installTestSession(app)
  })
  afterAll(() => app.close())
  beforeEach(async () => {
    await resetDb()
    app.services.approvals.resetLimits()
    a = await createStore('A')
    b = await createStore('B')
    seq = 0
  })

  async function seedVariant(
    organizationId: string,
    name: string,
    priceCents: number,
    costCents: number,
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
        priceCents,
        costCents,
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

  const openSession = async (who: TestMember) =>
    (
      await as(app, who).post('/cash-sessions', { openingFloatCents: 10_000 })
    ).json() as Json

  async function sell(
    who: TestMember,
    items: { id: string; price: number; qty?: number; discount?: number }[],
    payments: { method: string; amountCents: number; installments?: number }[],
    over: Record<string, unknown> = {},
  ) {
    const res = await as(app, who).post('/sales', {
      clientRequestId: randomUUID(),
      code: `C1-${String(++seq).padStart(6, '0')}`,
      items: items.map(i => ({
        variantId: i.id,
        quantityMilli: i.qty ?? 1000,
        unitPriceCents: i.price,
        discountCents: i.discount ?? 0,
      })),
      payments,
      ...over,
    })
    expect(res.statusCode, res.body).toBe(201)
    return res.json() as Json
  }

  /**
   * Shirt: price 5000, cost 2000. Pants: price 10000, cost 6000.
   * Sale 1: 2 shirts, cash.                         10000 (cost 4000)
   * Sale 2: 1 pants - 500 line, - 500 sale discount, 9000 (cost 6000)
   *         split: 4000 Pix + 5000 credit card.
   * Sale 3: 1 pants, cancelled: counts nothing.
   */
  async function scenario() {
    const shirt = await seedVariant(a.organizationId, 'Shirt', 5000, 2000)
    const pants = await seedVariant(
      a.organizationId,
      'Pants',
      10_000,
      6000,
      3000,
    )
    await prisma.cardFeeRules.create({
      data: {
        organizationId: a.organizationId,
        method: 'CREDIT_CARD',
        installmentsFrom: 1,
        installmentsTo: 1,
        feeBasisPoints: 300,
        settlementDays: 30,
      },
    })
    const session = await openSession(a.cashier)
    await sell(
      a.cashier,
      [{ id: shirt.id, price: 5000, qty: 2000 }],
      [{ method: 'CASH', amountCents: 10_000 }],
    )
    await sell(
      a.cashier,
      [{ id: pants.id, price: 10_000, discount: 500 }],
      [
        { method: 'PIX', amountCents: 4000 },
        { method: 'CREDIT_CARD', amountCents: 5000 },
      ],
      { orderDiscountCents: 500 },
    )
    const cancelled = await sell(
      a.cashier,
      [{ id: pants.id, price: 10_000 }],
      [{ method: 'CASH', amountCents: 10_000 }],
    )
    const res = await as(app, a.manager).post(`/sales/${cancelled.id}/cancel`, {
      reason: 'customer gave up',
    })
    expect(res.statusCode, res.body).toBe(200)
    // Today's cost changes; reports keep the cost of the moment of the sale.
    await prisma.productVariants.updateMany({ data: { costCents: 9999 } })

    // Another store sells too; none of it may show up in store A.
    const other = await seedVariant(b.organizationId, 'Other', 7000, 1000)
    await openSession(b.cashier)
    await sell(
      b.cashier,
      [{ id: other.id, price: 7000 }],
      [{ method: 'PIX', amountCents: 7000 }],
    )
    return { shirt, pants, session }
  }

  it('dashboard figures match the sales: discount, split, cancelled', async () => {
    const { session, pants } = await scenario()

    for (const period of ['today', '7d', 'month']) {
      const res = await as(app, a.owner).get(
        `/reports/dashboard?period=${period}`,
      )
      expect(res.statusCode, res.body).toBe(200)
      const body = res.json() as Json
      expect(body).toMatchObject({
        period,
        to: today(),
        revenueCents: 19_000,
        grossProfitCents: 9000,
        salesCount: 2,
        averageTicketCents: 9500,
      })
      expect(body.paymentMethods).toEqual([
        { method: 'CASH', amountCents: 10_000, count: 1 },
        { method: 'CREDIT_CARD', amountCents: 5000, count: 1 },
        { method: 'PIX', amountCents: 4000, count: 1 },
      ])
      expect(body.salesByHour).toHaveLength(24)
      const hours = body.salesByHour as Json[]
      expect(hours.reduce((n, h) => n + (h.salesCount as number), 0)).toBe(2)
      expect(hours.reduce((n, h) => n + (h.revenueCents as number), 0)).toBe(
        19_000,
      )
      expect(body.topProducts).toMatchObject([
        {
          productName: 'Shirt',
          quantityMilli: 2000,
          revenueCents: 10_000,
          cogsCents: 4000,
          grossProfitCents: 6000,
          marginBps: 6000,
        },
        {
          productName: 'Pants',
          quantityMilli: 1000,
          revenueCents: 9000,
          cogsCents: 6000,
          grossProfitCents: 3000,
          marginBps: 3333,
        },
      ])
      // 3 pants - 1 sold (the cancelled one came back) = 2 = the minimum.
      expect(body.lowStock).toMatchObject({
        total: 1,
        items: [{ variantId: pants.id, quantityMilli: 2000 }],
      })
      expect(body.openCashSessions).toMatchObject([
        { id: session.id, salesCount: 2, revenueCents: 19_000 },
      ])
    }

    const summary = (
      await as(app, a.manager).get(
        `/reports/sales-summary?from=${addDays(today(), -1)}&to=${today()}`,
      )
    ).json() as Json
    expect(summary).toMatchObject({
      salesCount: 2,
      revenueCents: 19_000,
      discountCents: 1000,
      cogsCents: 10_000,
      grossProfitCents: 9000,
      cardFeeCents: 150,
    })
    expect(summary.byDay).toEqual([
      {
        date: addDays(today(), -1),
        salesCount: 0,
        revenueCents: 0,
        grossProfitCents: 0,
      },
      {
        date: today(),
        salesCount: 2,
        revenueCents: 19_000,
        grossProfitCents: 9000,
      },
    ])

    const range = `from=${today()}&to=${today()}`
    const profit = (
      await as(app, a.owner).get(`/reports/product-profit?${range}&pageSize=1`)
    ).json() as Json
    expect(profit).toMatchObject({
      total: 2,
      pageSize: 1,
      items: [{ productName: 'Shirt', grossProfitCents: 6000 }],
    })
    const top = (
      await as(app, a.owner).get(`/reports/top-products?${range}&limit=1`)
    ).json() as Json
    expect(top.items).toMatchObject([{ productName: 'Shirt' }])

    const pl = (
      await as(app, a.owner).get(
        `/finance/profit-and-loss?month=${today().slice(0, 7)}`,
      )
    ).json() as Json
    expect(pl).toMatchObject({
      revenueCents: 19_000,
      cardFeeCents: 150,
      netRevenueCents: 18_850,
      cogsCents: 10_000,
      marginCents: 8850,
      resultCents: 8850,
    })
  }, 30_000)

  it('a sale belongs to the day of the store, not the UTC day', async () => {
    const shirt = await seedVariant(a.organizationId, 'Shirt', 5000, 2000)
    await openSession(a.cashier)
    // 23:30 in São Paulo on 10 March is 02:30 UTC on the 11th.
    await sell(
      a.cashier,
      [{ id: shirt.id, price: 5000 }],
      [{ method: 'PIX', amountCents: 5000 }],
      { origin: 'OFFLINE_SYNC', occurredAt: '2026-03-11T02:30:00.000Z' },
    )
    const dashboard = await getDashboard(
      a.organizationId,
      'today',
      new Date('2026-03-11T02:45:00.000Z'),
    )
    expect(dashboard).toMatchObject({ from: '2026-03-10', salesCount: 1 })
    expect(dashboard.salesByHour[23]).toMatchObject({ salesCount: 1 })
    const next = await getDashboard(
      a.organizationId,
      'today',
      new Date('2026-03-11T12:00:00.000Z'),
    )
    expect(next.salesCount).toBe(0)
  })

  it('shows the session gross profit at close to owner and manager only', async () => {
    const { session } = await scenario()
    const url = `/cash-sessions/${session.id}`

    const current = await as(app, a.cashier).get('/cash-sessions/current')
    expect(current.json()).not.toHaveProperty('grossProfitCents')
    const detail = await as(app, a.manager).get(url)
    expect(detail.json()).toMatchObject({ grossProfitCents: 9000 })
    const list = await as(app, a.owner).get('/cash-sessions')
    expect((list.json() as Json).items).toMatchObject([
      { grossProfitCents: 9000 },
    ])

    const closed = await as(app, a.cashier).post(`${url}/close`, {
      countedCents: 20_000,
    })
    expect(closed.statusCode).toBe(200)
    for (const field of [
      'grossProfitCents',
      'expectedCents',
      'differenceCents',
    ]) {
      expect(closed.json()).not.toHaveProperty(field)
    }

    const other = await openSession(a.manager)
    const managerClose = await as(app, a.manager).post(
      `/cash-sessions/${other.id}/close`,
      { countedCents: 10_000 },
    )
    expect(managerClose.json()).toMatchObject({
      grossProfitCents: 0,
      expectedCents: 10_000,
    })
  })

  const categoryId = async (who: TestMember, systemKey: string) => {
    const res = await as(app, who).get('/financial-categories')
    expect(res.statusCode, res.body).toBe(200)
    const items = (res.json() as Json).items as Json[]
    return items.find(c => c.systemKey === systemKey)?.id as string
  }

  const entryBody = (category: string, over: Record<string, unknown> = {}) => ({
    direction: 'PAYABLE',
    categoryId: category,
    description: 'Rent',
    amountCents: 3000,
    dueDate: today(),
    ...over,
  })

  it('refuses cashiers and anonymous on every new route', async () => {
    const id = randomUUID()
    const range = `from=${today()}&to=${today()}`
    const routes: ['get' | 'post' | 'patch' | 'put', string, object?][] = [
      ['get', '/financial-entries'],
      ['post', '/financial-entries', entryBody(id)],
      ['patch', `/financial-entries/${id}`, { description: 'x' }],
      ['post', `/financial-entries/${id}/settle`, {}],
      ['post', `/financial-entries/${id}/cancel`, {}],
      ['get', '/financial-categories'],
      ['post', '/financial-categories', { name: 'x', kind: 'EXPENSE' }],
      ['patch', `/financial-categories/${id}`, { name: 'x' }],
      ['get', '/card-fee-rules'],
      [
        'put',
        '/card-fee-rules',
        { method: 'PIX', feeBasisPoints: 1, settlementDays: 0 },
      ],
      ['get', `/finance/cash-flow?${range}`],
      ['get', '/finance/profit-and-loss?month=2026-12'],
      ['get', '/reports/dashboard'],
      ['get', `/reports/sales-summary?${range}`],
      ['get', `/reports/top-products?${range}`],
      ['get', `/reports/product-profit?${range}`],
      ['get', '/reports/low-stock'],
    ]
    for (const [method, url, body] of routes) {
      const cashier = await as(app, a.cashier)[method](url, body as object)
      expect(cashier.statusCode, `${method} ${url}`).toBe(403)
      const anonymous = await app.inject({
        method: method.toUpperCase() as 'GET',
        url,
        payload: body,
      })
      expect(anonymous.statusCode, `${method} ${url}`).toBe(401)
    }
  })

  it('keeps each store to its own money', async () => {
    const rentA = await categoryId(a.owner, 'rent')
    const rentB = await categoryId(b.owner, 'rent')
    expect(rentA).not.toBe(rentB)
    const created = await as(app, a.manager).post(
      '/financial-entries',
      entryBody(rentA),
    )
    expect(created.statusCode, created.body).toBe(201)
    const entry = created.json() as Json
    const url = `/financial-entries/${entry.id}`
    const supplierB = await prisma.suppliers.create({
      data: { organizationId: b.organizationId, name: 'B supplier' },
    })

    const intruder = as(app, b.owner)
    expect((await intruder.patch(url, { description: 'x' })).statusCode).toBe(
      404,
    )
    expect((await intruder.post(`${url}/settle`)).statusCode).toBe(404)
    expect((await intruder.post(`${url}/cancel`)).statusCode).toBe(404)
    expect(
      (await intruder.post('/financial-entries', entryBody(rentA))).statusCode,
    ).toBe(404)
    expect(
      (
        await as(app, a.owner).post(
          '/financial-entries',
          entryBody(rentA, { supplierId: supplierB.id }),
        )
      ).statusCode,
    ).toBe(404)
    expect(
      (await intruder.patch(`/financial-categories/${rentA}`, { name: 'x' }))
        .statusCode,
    ).toBe(404)
    await as(app, a.owner).put('/card-fee-rules', {
      method: 'PIX',
      feeBasisPoints: 99,
      settlementDays: 0,
    })

    const range = `from=${today()}&to=${today()}`
    expect((await intruder.get('/financial-entries')).json()).toMatchObject({
      total: 0,
      amountCents: 0,
    })
    expect((await intruder.get('/card-fee-rules')).json()).toEqual({
      items: [],
    })
    expect(
      (await intruder.get(`/finance/cash-flow?${range}`)).json(),
    ).toMatchObject({ totals: { forecastOutCents: 0 } })
    expect(
      (
        await intruder.get(
          `/finance/profit-and-loss?month=${today().slice(0, 7)}`,
        )
      ).json(),
    ).toMatchObject({ expensesCents: 0 })
    await seedVariant(a.organizationId, 'Low', 100, 50, 0)
    expect((await intruder.get('/reports/low-stock')).json()).toEqual({
      items: [],
      total: 0,
    })
  })

  it('creates, edits, settles and cancels entries', async () => {
    const rent = await categoryId(a.owner, 'rent')
    const goods = await categoryId(a.owner, 'suppliers')
    const sales = await categoryId(a.owner, 'sales')
    const api = as(app, a.manager)
    const create = async (over: Record<string, unknown> = {}) => {
      const res = await api.post('/financial-entries', entryBody(rent, over))
      expect(res.statusCode, res.body).toBe(201)
      return res.json() as Json
    }
    const late = await create({ dueDate: addDays(today(), -3) })
    expect(late).toMatchObject({ overdue: true, status: 'OPEN' })
    const bill = await create({ categoryId: goods, amountCents: 7000 })
    const wrong = await api.post('/financial-entries', entryBody(sales))
    expect(wrong.statusCode).toBe(422)

    const url = `/financial-entries/${late.id}`
    expect((await api.patch(url, { amountCents: 3500 })).json()).toMatchObject({
      amountCents: 3500,
    })
    const paid = await api.post(`${url}/settle`, { paidAmountCents: 3600 })
    expect(paid.json()).toMatchObject({
      status: 'PAID',
      paidAmountCents: 3600,
      overdue: false,
    })
    expect((await api.post(`${url}/settle`)).statusCode).toBe(409)
    expect((await api.patch(url, { amountCents: 1 })).statusCode).toBe(409)

    const listed = (
      await api.get('/financial-entries?status=OPEN&direction=PAYABLE')
    ).json() as Json
    expect(listed).toMatchObject({ total: 1, amountCents: 7000 })

    const month = today().slice(0, 7)
    const pl = () => api.get(`/finance/profit-and-loss?month=${month}`)
    // Paying the supplier is not an expense: the goods are cost of goods sold.
    const expected = (late.dueDate as string).startsWith(month) ? 3600 : 0
    expect((await pl()).json()).toMatchObject({ expensesCents: expected })

    const flow = (
      await api.get(
        `/finance/cash-flow?from=${addDays(today(), -5)}&to=${today()}`,
      )
    ).json() as Json
    expect(flow.totals).toEqual({
      forecastInCents: 0,
      forecastOutCents: 10_600, // 3600 really paid + 7000 open
      realizedInCents: 0,
      realizedOutCents: 3600,
    })

    expect((await api.post(`${url}/cancel`)).json()).toMatchObject({
      status: 'CANCELLED',
    })
    expect((await api.post(`${url}/cancel`)).statusCode).toBe(409)
    await api.post(`/financial-entries/${bill.id}/cancel`)
    expect((await pl()).json()).toMatchObject({ expensesCents: 0 })
  })

  it('cash flow puts card money on its settlement date, net of the fee', async () => {
    await scenario()
    const flow = (
      await as(app, a.owner).get(
        `/finance/cash-flow?from=${today()}&to=${addDays(today(), 30)}`,
      )
    ).json() as Json
    const days = flow.days as Json[]
    expect(days).toHaveLength(31)
    expect(days[0]).toMatchObject({
      forecastInCents: 14_000,
      realizedInCents: 14_000,
    })
    expect(days[30]).toMatchObject({
      forecastInCents: 4850,
      realizedInCents: 0,
    })
    const tooLong = await as(app, a.owner).get(
      `/finance/cash-flow?from=2026-01-01&to=2026-06-01`,
    )
    expect(tooLong.statusCode).toBe(400)
  })

  it('manages categories and lets only the owner set card fees', async () => {
    const api = as(app, a.manager)
    const rent = await categoryId(a.manager, 'rent')
    const body = { name: 'Freight', kind: 'EXPENSE' }
    const created = await api.post('/financial-categories', body)
    expect(created.statusCode).toBe(201)
    expect((await api.post('/financial-categories', body)).statusCode).toBe(409)
    const archive = { archived: true }
    expect(
      (await api.patch(`/financial-categories/${rent}`, archive)).statusCode,
    ).toBe(409)
    await api.patch(
      `/financial-categories/${(created.json() as Json).id}`,
      archive,
    )
    const names = ((await api.get('/financial-categories')).json() as Json)
      .items as Json[]
    expect(names).toHaveLength(9)

    const rule = {
      method: 'CREDIT_CARD',
      installmentsFrom: 2,
      installmentsTo: 6,
      feeBasisPoints: 449,
      settlementDays: 30,
    }
    expect((await api.put('/card-fee-rules', rule)).statusCode).toBe(403)
    const owner = as(app, a.owner)
    expect((await owner.put('/card-fee-rules', rule)).statusCode).toBe(200)
    expect(
      (await owner.put('/card-fee-rules', { ...rule, feeBasisPoints: 500 }))
        .statusCode,
    ).toBe(200)
    expect(
      (await owner.put('/card-fee-rules', { ...rule, installmentsFrom: 4 }))
        .statusCode,
    ).toBe(409)
    expect(
      (await owner.put('/card-fee-rules', { ...rule, method: 'PIX' }))
        .statusCode,
    ).toBe(422)
    expect((await api.get('/card-fee-rules')).json()).toMatchObject({
      items: [{ installmentsFrom: 2, feeBasisPoints: 500 }],
    })
  })

  it('demo activity fills the dashboard and the month, once', async () => {
    const demo = await prisma.organization.create({
      data: { name: 'Trama Moda', slug: 'trama-moda' },
    })
    await prisma.member.create({
      data: {
        organizationId: demo.id,
        userId: a.cashier.userId,
        role: 'cashier',
      },
    })
    for (let i = 0; i < 6; i += 1) {
      await seedVariant(demo.id, `Demo ${i}`, 5990 + i * 1000, 2000, 5000)
    }
    await prisma.suppliers.create({
      data: { organizationId: demo.id, name: 'Malhas' },
    })
    const stock = () =>
      prisma.stockLevels.aggregate({
        where: { organizationId: demo.id },
        _sum: { quantityMilli: true },
      })

    const now = new Date()
    const first = await seedDemoActivity({ now, environment: 'development' })
    expect(first.sales).toBeGreaterThan(35 * 4)
    expect(await seedDemoActivity({ now, environment: 'development' })).toEqual(
      {
        sales: 0,
        entries: 0,
      },
    )
    expect((await stock())._sum.quantityMilli).toBe(30_000)

    const dashboard = await getDashboard(demo.id, 'today', now)
    expect(dashboard.salesCount).toBeGreaterThan(0)
    expect(dashboard.grossProfitCents).toBeGreaterThan(0)
    // Drawer history agrees with the sales: cash movements = frozen expected.
    const sessions = await prisma.cashSessions.findMany({
      where: { organizationId: demo.id },
      include: { movements: true },
    })
    for (const s of sessions) {
      expect(s.movements.reduce((n, m) => n + m.amountCents, 0)).toBe(
        s.expectedCents,
      )
    }
    const month = await app.services.finance.profitAndLoss(
      demo.id,
      addDays(`${today().slice(0, 7)}-01`, -1).slice(0, 7),
    )
    expect(month.expensesCents).toBeGreaterThan(0)
  }, 60_000)

  it('compares the dashboard with the same days before, cut at the same hour', async () => {
    const shirt = await seedVariant(a.organizationId, 'Shirt', 5000, 2000)
    await openSession(a.cashier)
    const at = async (iso: string) => {
      const sale = await sell(
        a.cashier,
        [{ id: shirt.id, price: 5000 }],
        [{ method: 'CASH', amountCents: 5000 }],
      )
      await prisma.sales.update({
        where: { id: sale.id as string },
        data: { occurredAt: new Date(iso) },
      })
    }
    // "now" is 10/03 12:00 in Sao Paulo (15:00 UTC).
    const now = new Date('2026-03-10T15:00:00.000Z')
    await at('2026-03-10T13:00:00.000Z') // today
    await at('2026-03-09T14:59:00.000Z') // yesterday before noon
    await at('2026-03-09T15:01:00.000Z') // yesterday after noon: not compared

    const today = await getDashboard(a.organizationId, 'today', now)
    expect(today).toMatchObject({ salesCount: 1, revenueCents: 5000 })
    expect(today.previous).toEqual({
      from: '2026-03-09',
      to: '2026-03-09',
      until: '2026-03-09T15:00:00.000Z',
      revenueCents: 5000,
      grossProfitCents: 3000,
      salesCount: 1,
      averageTicketCents: 5000,
    })
    const month = await getDashboard(a.organizationId, 'month', now)
    expect(month.previous).toMatchObject({
      from: '2026-02-19',
      to: '2026-02-28',
      salesCount: 0,
      averageTicketCents: 0,
    })
  })

  it('top products carry the photo key and the current stock', async () => {
    const { pants } = await scenario()
    await prisma.productVariants.update({
      where: { id: pants.id },
      data: { imageKey: 'variant/pants.jpg' },
    })
    const res = await as(app, a.owner).get(
      `/reports/top-products?from=${today()}&to=${today()}`,
    )
    expect(res.statusCode, res.body).toBe(200)
    expect((res.json() as Json).items).toMatchObject([
      { productName: 'Shirt', imageKey: null, stockQuantityMilli: 8000 },
      {
        productName: 'Pants',
        imageKey: 'variant/pants.jpg',
        stockQuantityMilli: 2000,
      },
    ])
  })

  it('sales filter by payment method and register, inside the cashier scope', async () => {
    const { session } = await scenario()
    const count = async (who: TestMember, query: string) => {
      const res = await as(app, who).get(`/sales?status=COMPLETED&${query}`)
      expect(res.statusCode, res.body).toBe(200)
      return (res.json() as Json).total
    }
    const registerId = session.registerId as string
    expect(await count(a.owner, 'paymentMethod=CASH')).toBe(1)
    expect(await count(a.owner, 'paymentMethod=PIX')).toBe(1)
    expect(await count(a.owner, 'paymentMethod=DEBIT_CARD')).toBe(0)
    expect(await count(a.owner, `registerId=${registerId}`)).toBe(2)
    expect(await count(b.owner, `registerId=${registerId}`)).toBe(0)
    // the manager sold nothing: the register filter must not widen a cashier
    const other = await createUser()
    await prisma.member.create({
      data: {
        userId: other.id,
        organizationId: a.organizationId,
        role: 'cashier',
      },
    })
    const stranger = { userId: other.id, organizationId: a.organizationId }
    expect(await count(stranger, `registerId=${registerId}`)).toBe(0)
  })

  it('session detail names who made each movement; receipt serves the back office', async () => {
    const { session } = await scenario()
    await prisma.users.update({
      where: { id: a.manager.userId },
      data: { name: 'Gerente Ana' },
    })
    await as(app, a.manager).post(`/cash-sessions/${session.id}/movements`, {
      type: 'WITHDRAWAL',
      amountCents: 100,
      reason: 'Sangria',
    })
    const detail = (
      await as(app, a.owner).get(`/cash-sessions/${session.id}`)
    ).json() as Json
    expect(detail.movements).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'WITHDRAWAL',
          userName: 'Gerente Ana',
        }),
      ]),
    )
    expect(
      (await as(app, a.cashier).get(`/cash-sessions/${session.id}`)).statusCode,
    ).toBe(403)
    const sale = await prisma.sales.findFirstOrThrow({
      where: { organizationId: a.organizationId },
    })
    const receipt = await as(app, a.owner).get(`/sales/${sale.id}/receipt`)
    expect(receipt.statusCode, receipt.body).toBe(200)
  })
})
