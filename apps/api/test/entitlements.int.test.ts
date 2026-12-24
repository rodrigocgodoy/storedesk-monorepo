import { prisma } from '@repo/database'
import { beforeEach, expect, it } from 'vitest'
import { EntitlementsService } from '@/modules/entitlements/service.js'
import { SubscriptionService } from '@/modules/subscription/service.js'
import {
  createOrg,
  createPlan,
  createUser,
  describeDb,
  resetDb,
} from './helpers/db.js'

const svc = () => new EntitlementsService(new SubscriptionService())

async function orgOnPlan(features: object) {
  const user = await createUser()
  const org = await createOrg(user.id)
  const plan = await createPlan({ features })
  await prisma.subscriptions.create({
    data: {
      ownerId: org.id,
      ownerType: 'ORGANIZATION',
      planId: plan.id,
      status: 'ACTIVE',
      currentPeriodEnd: new Date(Date.now() + 86_400_000),
    },
  })
  return org
}

describeDb('EntitlementsService (integração)', () => {
  beforeEach(resetDb)

  it('consome apiCalls e bloqueia ao atingir o limite do plano', async () => {
    const org = await orgOnPlan({ apiCalls: 2 })
    const e = svc()
    expect((await e.consume(org.id, 'apiCalls')).allowed).toBe(true)
    expect((await e.consume(org.id, 'apiCalls')).allowed).toBe(true)
    const third = await e.consume(org.id, 'apiCalls')
    expect(third.allowed).toBe(false)
    expect(third.used).toBe(2) // não incrementou além do limite
  })

  it('seats reflete a contagem de membros (contagem viva)', async () => {
    const org = await orgOnPlan({ seats: 3 })
    const q = await svc().checkQuota(org.id, 'seats')
    expect(q.used).toBe(1) // só o owner
    expect(q.limit).toBe(3)
    expect(q.allowed).toBe(true)
  })

  it('métrica ilimitada (-1) sempre permite', async () => {
    const org = await orgOnPlan({ apiCalls: -1 })
    const q = await svc().checkQuota(org.id, 'apiCalls')
    expect(q.unlimited).toBe(true)
    expect(q.allowed).toBe(true)
  })

  it('métrica ai* ausente no plano bloqueia (fail closed)', async () => {
    const org = await orgOnPlan({ seats: 5 })
    const e = svc()
    const q = await e.reserve(org.id, 'aiChat', 1)
    expect(q.allowed).toBe(false)
    expect((await e.checkQuota(org.id, 'aiChat')).allowed).toBe(false)
  })

  it('reserve é atômico: concorrência nunca passa do limite', async () => {
    const org = await orgOnPlan({ aiChat: 3 })
    const e = svc()
    const results = await Promise.all(
      Array.from({ length: 10 }, () => e.reserve(org.id, 'aiChat', 1)),
    )
    expect(results.filter(r => r.allowed)).toHaveLength(3)
    const row = await prisma.usageCounters.findFirstOrThrow({
      where: { organizationId: org.id, metric: 'aiChat' },
    })
    expect(row.used).toBe(3)
  })

  it('adjust devolve uma reserva', async () => {
    const org = await orgOnPlan({ aiChat: 1 })
    const e = svc()
    const first = await e.reserve(org.id, 'aiChat', 1)
    expect(first.allowed).toBe(true)
    await e.adjust(org.id, 'aiChat', first.period, -1)
    expect((await e.reserve(org.id, 'aiChat', 1)).allowed).toBe(true)
  })
})
