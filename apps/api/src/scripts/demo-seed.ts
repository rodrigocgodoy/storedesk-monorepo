import { prisma } from '@repo/database'
import { resetDemoData } from '@/modules/demo/service.js'
import { DEMO_STORE_SLUG } from '@/scripts/seed-demo-users.js'
import { env } from '@/utils/environment.js'

/**
 * First-boot seed of the public demo, run by the `demo-seed` one-shot service
 * of `docker-compose.prod.yml` after the migrations and before the API takes
 * traffic. Compiled with the API, so it runs from the production image:
 *
 *   node dist/scripts/demo-seed.js            # seeds only when the store is missing
 *   node dist/scripts/demo-seed.js --force    # wipes and seeds again
 *
 * A no-op (exit 0) unless `DEMO_MODE=true`, so the service is harmless in a
 * real deployment. The daily reset is a job of the worker, not this script.
 */
async function main(): Promise<void> {
  if (!env.DEMO_MODE) {
    console.info('[demo-seed] DEMO_MODE is off: nothing to do')
    return
  }
  const force = process.argv.includes('--force')
  if (!force) {
    const store = await prisma.organization.findUnique({
      where: { slug: DEMO_STORE_SLUG },
      select: { id: true },
    })
    if (store) {
      console.info('[demo-seed] demo store already there: nothing to do')
      return
    }
  }
  const { sales, entries } = await resetDemoData()
  console.info(
    `[demo-seed] demo store ready: ${sales} sales, ${entries} financial entries`,
  )
}

main()
  .catch(error => {
    // Print the stack: connection errors have an empty message.
    console.error('[demo-seed] failed:', error)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
