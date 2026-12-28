import { prisma } from '../src/client.js'
import { seedPlans } from '../src/seed-plans.js'

/** Seed dos planos. Idempotente (upsert por `slug`); os dados ficam em `src/seed-plans.ts`. */
async function main() {
  const count = await seedPlans()
  // eslint-disable-next-line no-console
  console.log(`Seeded ${count} plans`)
}

main()
  .then(() => prisma.$disconnect())
  .catch(async error => {
    console.error(error)
    await prisma.$disconnect()
    process.exit(1)
  })
