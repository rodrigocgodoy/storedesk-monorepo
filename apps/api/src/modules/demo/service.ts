import { prisma } from '@repo/database'
import { seedDemoCatalog } from '@repo/database/seed-demo'
import { seedPlans } from '@repo/database/seed-plans'
import { isStorageEnabled } from '@/modules/storage/client.js'
import { StorageService } from '@/modules/storage/service.js'
import { seedDemoActivity } from '@/scripts/seed-demo-activity.js'
import { ensureDemoUsers } from '@/scripts/seed-demo-users.js'
import { env } from '@/utils/environment.js'
import { resetDemoUploadCounters } from './uploads.js'

/**
 * Deletes from the bucket everything that is not a photo the seed just attached
 * to a product or variant (visitor uploads, avatars, photos of the days before).
 * No-op without storage. Returns how many files were deleted.
 */
export async function pruneDemoBucket(): Promise<number> {
  if (!isStorageEnabled) return 0
  const [products, variants] = await Promise.all([
    prisma.products.findMany({
      where: { imageKey: { not: null } },
      select: { imageKey: true },
    }),
    prisma.productVariants.findMany({
      where: { imageKey: { not: null } },
      select: { imageKey: true },
    }),
  ])
  const keep = new Set<string>()
  for (const row of [...products, ...variants]) {
    if (row.imageKey) keep.add(row.imageKey)
  }
  return new StorageService().pruneExcept(keep)
}

export class DemoModeOff extends Error {}

/**
 * Wipes every table (except Prisma's migration history) and seeds the demo
 * store again: plans (with the AI quotas), catalog, the three demo logins and about five weeks of sales.
 *
 * DESTRUCTIVE. It refuses to run unless `DEMO_MODE=true`, because it deletes
 * every user, store and sale in the database. Sessions are dropped too, so
 * visitors are signed out and sign back in with the demo buttons.
 */
export async function resetDemoData(
  options: { demoMode?: boolean } = {},
): Promise<{ sales: number; entries: number }> {
  const demoMode = options.demoMode ?? env.DEMO_MODE
  if (!demoMode) {
    throw new DemoModeOff('Refusing to reset: DEMO_MODE is not on.')
  }

  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`
  if (tables.length > 0) {
    const list = tables
      .map(t => `"public"."${t.tablename.replace(/"/g, '""')}"`)
      .join(', ')
    await prisma.$executeRawUnsafe(
      `TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`,
    )
  }

  // The truncate above also emptied `plans`: the AI quotas live there.
  await seedPlans()
  await seedDemoCatalog()
  await ensureDemoUsers({ allowProduction: true })
  const activity = await seedDemoActivity({ allowProduction: true })
  resetDemoUploadCounters()
  await pruneDemoBucket()
  return activity
}
