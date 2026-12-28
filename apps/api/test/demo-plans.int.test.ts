import { prisma } from '@repo/database'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { resetDemoData } from '../src/modules/demo/service.js'
import { DEMO_STORE_SLUG } from '../src/modules/demo/store.js'
import { buildTestApp } from './helpers/build-app.js'
import { describeDb, resetDb } from './helpers/db.js'
import { as, installTestSession } from './helpers/store.js'

type Json = Record<string, unknown>

describeDb('demo seed: plans and AI quotas', () => {
  let app: FastifyInstance

  beforeAll(async () => {
    app = await buildTestApp()
    installTestSession(app)
    await resetDb()
  })
  afterAll(() => app.close())

  it('the demo seed and the daily reset leave the plans in place, so the AI quotas are above zero', async () => {
    for (let round = 0; round < 2; round++) {
      // The second round is the daily reset: it truncates `plans` first.
      await resetDemoData({ demoMode: true })
      expect(await prisma.plans.count()).toBe(3)

      const store = await prisma.organization.findUniqueOrThrow({
        where: { slug: DEMO_STORE_SLUG },
        select: { id: true },
      })
      const manager = await prisma.users.findFirstOrThrow({
        where: { email: 'manager@trama-moda.test' },
        select: { id: true },
      })
      const res = await as(app, {
        userId: manager.id,
        organizationId: store.id,
      }).get('/ai/status')
      expect(res.statusCode, res.body).toBe(200)
      const status = res.json() as Json
      for (const row of status.usage as { limit: number }[]) {
        expect(row.limit).toBeGreaterThan(0)
      }
      expect(
        (status.spend as { limitMicroUsd: number }).limitMicroUsd,
      ).toBeGreaterThan(0)
    }
  })
})
