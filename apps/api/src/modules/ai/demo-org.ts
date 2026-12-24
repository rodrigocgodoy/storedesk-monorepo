import { prisma } from '@repo/database'
import { isDemoMode } from '@/modules/demo/guard.js'
import { DEMO_STORE_SLUG } from '@/modules/demo/store.js'
import { env } from '@/utils/environment.js'

/**
 * The store the public AI demo asks about, or null when there is none now.
 *
 * In demo mode it is found by the seed slug, on every call: the daily reset
 * truncates every table, so the store gets a NEW id each day and any id kept in
 * the environment would point to nothing. Between the truncate and the reseed
 * the store does not exist: callers answer 503 for that short window.
 *
 * Outside demo mode `AI_DEMO_ORG_ID` is an optional override (a demo store on a
 * normal database, for development and for the fill command).
 */
export async function resolveDemoOrgId(): Promise<string | null> {
  if (isDemoMode()) {
    const store = await prisma.organization.findUnique({
      where: { slug: DEMO_STORE_SLUG },
      select: { id: true },
    })
    return store?.id ?? null
  }
  return env.AI_DEMO_ORG_ID || null
}
