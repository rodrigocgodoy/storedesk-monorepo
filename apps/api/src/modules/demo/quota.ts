import { prisma } from '@repo/database'
import { DomainError } from '@/utils/domain-error.js'
import { isDemoMode } from './guard.js'

/**
 * Most rows the demo store may create per day. The demo data is wiped every day
 * (`resetDemoData`), so the counters start again with it. Seeded rows count
 * too, which is fine: the numbers are far above what the seed creates.
 */
export type DemoQuotaKind = 'sales' | 'products' | 'entries' | 'purchases'

/** Mutable on purpose: tests lower the numbers instead of creating hundreds. */
export const DEMO_QUOTAS: Record<DemoQuotaKind, number> = {
  sales: 500,
  products: 200,
  entries: 200,
  purchases: 100,
}

const DAY_MS = 24 * 60 * 60 * 1000

async function countSince(
  kind: DemoQuotaKind,
  organizationId: string,
  since: Date,
): Promise<number> {
  const where = { organizationId, createdAt: { gte: since } }
  if (kind === 'sales') return prisma.sales.count({ where })
  if (kind === 'products') return prisma.products.count({ where })
  if (kind === 'purchases') return prisma.purchases.count({ where })
  return prisma.financialEntries.count({ where })
}

/**
 * Demo mode only: refuses with 429 `demo_quota_reached` once the store created
 * its daily limit of `kind` in the last 24 hours. No-op outside demo mode.
 */
export async function assertDemoQuota(
  kind: DemoQuotaKind,
  organizationId: string,
  now = Date.now(),
): Promise<void> {
  if (!isDemoMode()) return
  const limit = DEMO_QUOTAS[kind]
  const used = await countSince(kind, organizationId, new Date(now - DAY_MS))
  if (used >= limit) {
    throw new DomainError(429, `demo:quota.${kind}`, {
      code: 'demo_quota_reached',
      resource: kind,
      limit,
    })
  }
}
