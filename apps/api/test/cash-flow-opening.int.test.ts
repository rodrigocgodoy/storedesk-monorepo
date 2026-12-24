import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { addDays, localDate } from '../src/utils/store-time.js'
import { buildTestApp } from './helpers/build-app.js'
import { describeDb, resetDb } from './helpers/db.js'
import {
  as,
  createStore,
  installTestSession,
  type Json,
  type TestStore,
} from './helpers/store.js'

const today = () => localDate(new Date(), 'America/Sao_Paulo')
const day = (offset: number) => addDays(today(), offset)
const noon = (offset: number) => `${day(offset)}T12:00:00-03:00`

describeDb('cash flow opening balance (integração)', () => {
  let app: FastifyInstance
  let a: TestStore
  let rent: string

  beforeAll(async () => {
    app = await buildTestApp()
    installTestSession(app)
  })
  afterAll(() => app.close())
  beforeEach(async () => {
    await resetDb()
    a = await createStore('A')
    const categories = (
      await as(app, a.owner).get('/financial-categories')
    ).json() as Json
    rent = (categories.items as Json[]).find(c => c.systemKey === 'rent')
      ?.id as string
  })

  /** A R$ 100 bill due on `due`, paid on `paid` when given. */
  async function bill(due: number, paid?: number, paidAmountCents?: number) {
    const api = as(app, a.owner)
    const res = await api.post('/financial-entries', {
      direction: 'PAYABLE',
      categoryId: rent,
      description: 'Rent',
      amountCents: 10_000,
      dueDate: day(due),
    })
    expect(res.statusCode, res.body).toBe(201)
    if (paid === undefined) return
    const settled = await api.post(
      `/financial-entries/${(res.json() as Json).id}/settle`,
      { paidAt: noon(paid), paidAmountCents },
    )
    expect(settled.statusCode, settled.body).toBe(200)
  }

  /** What the screen shows: opening balance, then the forecast of each day. */
  async function flow(from: number, to: number) {
    const res = await as(app, a.owner).get(
      `/finance/cash-flow?from=${day(from)}&to=${day(to)}`,
    )
    expect(res.statusCode, res.body).toBe(200)
    const body = res.json() as Json
    const totals = body.totals as Record<string, number>
    const opening = body.openingBalanceCents as number
    return {
      opening,
      forecastOut: totals.forecastOutCents,
      closing:
        opening +
        (totals.forecastInCents as number) -
        (totals.forecastOutCents as number),
    }
  }

  it('counts once an entry paid before the range and due inside it', async () => {
    await bill(5, -10)
    expect(await flow(-3, 10)).toEqual({
      opening: -10_000,
      forecastOut: 0,
      closing: -10_000,
    })
  })

  it('forecasts an overdue open entry on the first day of the range', async () => {
    await bill(-10)
    const res = await as(app, a.owner).get(
      `/finance/cash-flow?from=${day(-3)}&to=${day(10)}`,
    )
    const body = res.json() as Json
    expect((body.days as Json[])[0]).toMatchObject({
      date: day(-3),
      forecastOutCents: 10_000,
    })
    expect(await flow(-3, 10)).toEqual({
      opening: 0,
      forecastOut: 10_000,
      closing: -10_000,
    })
  })

  it('forecasts on the first day an entry overdue then paid after the range', async () => {
    await bill(-10, 0)
    expect(await flow(-8, -5)).toMatchObject({
      forecastOut: 10_000,
      closing: -10_000,
    })
  })

  it('uses what was really paid in the running balance', async () => {
    await bill(5, 0, 10_800) // paid with interest, due and paid in range
    const inRange = await flow(-3, 10)
    expect(inRange).toEqual({
      opening: 0,
      forecastOut: 10_800,
      closing: -10_800,
    })
    // and the next range opens with the same amount
    expect((await flow(8, 20)).opening).toBe(-10_800)
  })

  it('forecasts on the paid day what was due outside the range', async () => {
    await bill(-10, -2, 10_500) // late, with interest
    await bill(20, -1) // early
    expect(await flow(-3, 10)).toEqual({
      opening: 0,
      forecastOut: 20_500,
      closing: -20_500,
    })
    // the same money opens the following range, once
    expect(await flow(1, 30)).toMatchObject({
      opening: -20_500,
      closing: -20_500,
    })
  })

  it('keeps an entry due and paid inside the range on its due date', async () => {
    await bill(5, -1)
    expect(await flow(-3, 10)).toEqual({
      opening: 0,
      forecastOut: 10_000,
      closing: -10_000,
    })
  })
})
