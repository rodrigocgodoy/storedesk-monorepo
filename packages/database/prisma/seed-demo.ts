import { prisma } from '../src/client.js'
import { seedDemoCatalog } from '../src/seed-demo.js'

// Command entry for `pnpm db:seed:demo`; the seed itself lives in src/seed-demo.ts.
seedDemoCatalog()
  .catch(error => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
