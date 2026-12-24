import { randomUUID } from 'node:crypto'
import { prisma } from '@repo/database'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { localDate } from '../src/utils/store-time.js'
import { buildTestApp } from './helpers/build-app.js'
import { describeDb, resetDb } from './helpers/db.js'
import {
  as,
  createStore,
  installTestSession,
  type Json,
  type TestStore,
} from './helpers/store.js'

const TZ = 'America/Sao_Paulo'
const day = (offset: number) =>
  localDate(new Date(Date.now() + offset * 86_400_000), TZ)

describeDb('cash flow keeps the fee and settlement of past sales', () => {
  let app: FastifyInstance
  let a: TestStore
  let variantId: string
  let seq = 0

  beforeAll(async () => {
    app = await buildTestApp()
    installTestSession(app)
  })
  afterAll(() => app.close())
  beforeEach(async () => {
    await resetDb()
    a = await createStore('A')
    seq = 0
    const product = await prisma.products.create({
      data: { organizationId: a.organizationId, name: 'P', unit: 'UNIT' },
    })
    const variant = await prisma.productVariants.create({
      data: {
        organizationId: a.organizationId,
        productId: product.id,
        sku: 'S-1',
        priceCents: 10_000,
        costCents: 4000,
      },
    })
    variantId = variant.id
    await prisma.stockLevels.create({
      data: {
        organizationId: a.organizationId,
        variantId,
        quantityMilli: 100_000,
      },
    })
    await as(app, a.manager).post('/cash-sessions', { openingFloatCents: 0 })
  })

  const setPixRule = (feeBasisPoints: number, settlementDays: number) =>
    as(app, a.owner).put('/card-fee-rules', {
      method: 'PIX',
      feeBasisPoints,
      settlementDays,
    })

  const sellPix = async () => {
    const res = await as(app, a.manager).post('/sales', {
      clientRequestId: randomUUID(),
      code: `C1-${String(++seq).padStart(6, '0')}`,
      items: [
        {
          variantId,
          quantityMilli: 1000,
          unitPriceCents: 10_000,
          discountCents: 0,
        },
      ],
      payments: [{ method: 'PIX', amountCents: 10_000 }],
    })
    expect(res.statusCode).toBe(201)
  }

  const flow = async (from: string, to: string) =>
    (
      await as(app, a.owner).get(`/finance/cash-flow?from=${from}&to=${to}`)
    ).json() as Json

  it('changing the rule does not move sales already made; new sales use it', async () => {
    expect((await setPixRule(99, 0)).statusCode).toBe(200)
    await sellPix()
    const before = await flow(day(0), day(3))
    expect(before.days[0]).toMatchObject({
      realizedInCents: 9901,
      forecastInCents: 9901,
    })
    const openingTomorrow = (await flow(day(1), day(3))).openingBalanceCents
    expect(openingTomorrow).toBe(9901)

    // the owner changes the rule: 5% and two days
    expect((await setPixRule(500, 2)).statusCode).toBe(200)
    const after = await flow(day(0), day(3))
    expect(after).toEqual(before)
    expect((await flow(day(1), day(3))).openingBalanceCents).toBe(9901)

    // a new sale uses the new rule: net 9500, in two days
    await sellPix()
    const next = await flow(day(0), day(3))
    expect(next.days[0]).toMatchObject({
      realizedInCents: 9901,
      forecastInCents: 9901,
    })
    expect(next.days[2]).toMatchObject({
      forecastInCents: 9500,
      realizedInCents: 0,
    })
    const stored = await prisma.salePayments.findMany({
      orderBy: { createdAt: 'asc' },
    })
    expect(stored.map(p => [p.feeCents, p.settlementDays])).toEqual([
      [99, 0],
      [500, 2],
    ])
  })
})
