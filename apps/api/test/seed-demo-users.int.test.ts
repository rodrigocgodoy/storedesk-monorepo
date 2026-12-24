import { prisma } from '@repo/database'
import type { FastifyInstance } from 'fastify'
import { afterEach, beforeEach, expect, it } from 'vitest'
import {
  DEMO_PASSWORD,
  DEMO_USERS,
  DemoUsersRefused,
  ensureDemoUsers,
} from '@/scripts/seed-demo-users.js'
import { buildTestApp } from './helpers/build-app.js'
import { describeDb, resetDb } from './helpers/db.js'

describeDb('demo logins for the demo store', () => {
  let app: FastifyInstance
  beforeEach(async () => {
    app = await buildTestApp()
    await resetDb()
    await prisma.organization.create({
      data: { name: 'Trama Moda', slug: 'trama-moda' },
    })
  })
  afterEach(() => app.close())

  const signIn = (email: string, password = DEMO_PASSWORD) =>
    app.inject({
      method: 'POST',
      url: '/auth/sign-in/email',
      headers: { origin: 'http://localhost:5180' },
      payload: { email, password },
    })

  it('creates owner, manager and cashier that can really sign in', async () => {
    const first = await ensureDemoUsers({ environment: 'development' })
    expect(first.every(r => r.created)).toBe(true)

    for (const demo of DEMO_USERS) {
      const res = await signIn(demo.email)
      expect(res.statusCode).toBe(200)
      const member = await prisma.member.findFirst({
        where: { users: { email: demo.email } },
      })
      expect(member?.role).toBe(demo.role)
    }
    expect(
      (await signIn(DEMO_USERS[0].email, 'wrong-password')).statusCode,
    ).toBe(401)
    // only membership is the demo store (no personal organization)
    expect(await prisma.organization.count()).toBe(1)
  })

  it('is idempotent', async () => {
    await ensureDemoUsers({ environment: 'development' })
    const again = await ensureDemoUsers({ environment: 'development' })
    expect(again.every(r => !r.created)).toBe(true)
    expect(await prisma.users.count()).toBe(3)
    expect(await prisma.accounts.count()).toBe(3)
    expect(await prisma.member.count()).toBe(3)
  })

  it('refuses in production unless explicitly allowed', async () => {
    await expect(
      ensureDemoUsers({ environment: 'production' }),
    ).rejects.toBeInstanceOf(DemoUsersRefused)
    expect(await prisma.users.count()).toBe(0)
    const allowed = await ensureDemoUsers({
      environment: 'production',
      allowProduction: true,
    })
    expect(allowed).toHaveLength(3)
  })
})
