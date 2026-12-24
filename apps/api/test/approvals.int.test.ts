import { prisma } from '@repo/database'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { hashPin, verifyPin } from '../src/modules/approvals/pin.js'
import { buildTestApp } from './helpers/build-app.js'
import { describeDb, resetDb } from './helpers/db.js'
import {
  as,
  createStore,
  installTestSession,
  type Json,
  type TestStore,
} from './helpers/store.js'

it('hashes a PIN with a random salt and checks it in constant time', async () => {
  const one = await hashPin('1234')
  const two = await hashPin('1234')
  expect(one).not.toBe(two)
  expect(one).not.toContain('1234')
  expect(await verifyPin('1234', one)).toBe(true)
  expect(await verifyPin('1235', one)).toBe(false)
  expect(await verifyPin('1234', 'garbage')).toBe(false)
})

describeDb('approval PIN (integração)', () => {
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
    app.services.approvals.resetLimits()
    a = await createStore('A')
    b = await createStore('B')
  })

  it('manager and owner set a PIN; it is stored hashed; cashier cannot set one', async () => {
    expect(
      (await as(app, a.cashier).put('/approval-pin', { pin: '1234' }))
        .statusCode,
    ).toBe(403)
    expect(
      (await as(app, a.manager).put('/approval-pin', { pin: '12' })).statusCode,
    ).toBe(400)
    const res = await as(app, a.manager).put('/approval-pin', { pin: '4321' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ isSet: true })
    const row = await prisma.approvalPins.findFirstOrThrow({
      where: { userId: a.manager.userId },
    })
    expect(row.pinHash).toMatch(/^scrypt\$/)
    expect(row.pinHash).not.toContain('4321')
    expect(
      ((await as(app, a.manager).get('/approval-pin')).json() as Json).isSet,
    ).toBe(true)
    expect(
      ((await as(app, a.owner).get('/approval-pin')).json() as Json).isSet,
    ).toBe(false)
  })

  it('a cashier can check a manager PIN of THIS store only', async () => {
    await as(app, a.manager).put('/approval-pin', { pin: '4321' })
    await as(app, b.manager).put('/approval-pin', { pin: '9999' })
    const ok = await as(app, a.cashier).post('/approvals/check', {
      pin: '4321',
    })
    expect(ok.statusCode).toBe(200)
    expect(ok.json()).toMatchObject({ approved: true })
    // Store B's PIN means nothing in store A.
    const wrong = await as(app, a.cashier).post('/approvals/check', {
      pin: '9999',
    })
    expect(wrong.statusCode).toBe(403)
    expect(wrong.json()).toMatchObject({ code: 'approval_invalid_pin' })
  })

  it('a cashier PIN does not approve anything', async () => {
    // Even if a cashier row somehow had a PIN (role changed later), it is ignored.
    await as(app, a.manager).put('/approval-pin', { pin: '1111' })
    await prisma.member.updateMany({
      where: { userId: a.manager.userId },
      data: { role: 'cashier' },
    })
    const res = await as(app, a.cashier).post('/approvals/check', {
      pin: '1111',
    })
    expect(res.statusCode).toBe(403)
  })

  it('rate limits wrong PINs: the 6th try is 429 even with the right PIN', async () => {
    await as(app, a.manager).put('/approval-pin', { pin: '4321' })
    for (let i = 0; i < 5; i++) {
      const res = await as(app, a.cashier).post('/approvals/check', {
        pin: '0000',
      })
      expect(res.statusCode).toBe(403)
    }
    const blocked = await as(app, a.cashier).post('/approvals/check', {
      pin: '4321',
    })
    expect(blocked.statusCode).toBe(429)
    expect(blocked.json()).toMatchObject({ code: 'approval_rate_limited' })
    expect((blocked.json() as Json).retryAfterSeconds).toBeGreaterThan(0)
  })

  it('the limit window slides: after 15 minutes the cashier may try again', async () => {
    await as(app, a.manager).put('/approval-pin', { pin: '4321' })
    const t0 = Date.now()
    for (let i = 0; i < 5; i++) {
      await expect(
        app.services.approvals.verify(
          a.organizationId,
          a.cashier.userId,
          '0000',
          t0,
        ),
      ).rejects.toMatchObject({ statusCode: 403 })
    }
    await expect(
      app.services.approvals.verify(
        a.organizationId,
        a.cashier.userId,
        '4321',
        t0 + 1000,
      ),
    ).rejects.toMatchObject({ statusCode: 429 })
    await expect(
      app.services.approvals.verify(
        a.organizationId,
        a.cashier.userId,
        '4321',
        t0 + 16 * 60_000,
      ),
    ).resolves.toMatchObject({ approverId: a.manager.userId })
  })

  it('repeated lockouts grow: 15 min, 30 min, 60 min; a right PIN does not reset them', async () => {
    await as(app, a.manager).put('/approval-pin', { pin: '4321' })
    const approvals = app.services.approvals
    const verify = (pin: string, at: number) =>
      approvals.verify(a.organizationId, a.cashier.userId, pin, at)
    const burst = async (at: number) => {
      for (let i = 0; i < 5; i++) {
        await expect(verify('0000', at)).rejects.toMatchObject({
          statusCode: 403,
        })
      }
    }
    const min = 60_000
    const t0 = Date.now()

    await burst(t0)
    // first lock: one window
    await expect(verify('4321', t0 + 14 * min)).rejects.toMatchObject({
      statusCode: 429,
    })
    // free again; a right PIN works, but the strike stays
    await expect(verify('4321', t0 + 16 * min)).resolves.toBeDefined()
    const t1 = t0 + 17 * min
    await burst(t1)
    // second lock: 30 minutes
    await expect(verify('4321', t1 + 29 * min)).rejects.toMatchObject({
      statusCode: 429,
    })
    await expect(verify('4321', t1 + 31 * min)).resolves.toBeDefined()
    const t2 = t1 + 32 * min
    await burst(t2)
    // third lock: 60 minutes
    await expect(verify('4321', t2 + 59 * min)).rejects.toMatchObject({
      statusCode: 429,
    })
    await expect(verify('4321', t2 + 61 * min)).resolves.toBeDefined()
    // a day without lockouts: back to the first duration
    const t3 = t2 + 61 * min + 25 * 60 * min
    await burst(t3)
    await expect(verify('4321', t3 + 16 * min)).resolves.toBeDefined()
  })
})
