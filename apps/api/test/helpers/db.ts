import { randomUUID } from 'node:crypto'
import { prisma } from '@repo/database'
import { describe } from 'vitest'

/**
 * Infra para **testes de integração** com Postgres. Rodam só quando
 * `TEST_DATABASE_URL` está setado (CI sobe um Postgres; em dev, opt-in):
 *
 * ```ts
 * import { describeDb, resetDb, createUser } from './helpers/db.js'
 * describeDb('meu fluxo', () => { beforeEach(resetDb); it(...) })
 * ```
 *
 * Sem o banco, os blocos são pulados — `pnpm test` segue rodando os unitários.
 */
export const hasTestDb = Boolean(process.env.TEST_DATABASE_URL)

/** `describe` que só roda com banco de teste configurado. */
export const describeDb = hasTestDb ? describe : describe.skip

// Tabelas zeradas entre testes (ordem não importa com CASCADE). `teamMember`
// tem nome com maiúscula no banco (precisa de aspas).
const TABLES = [
  'users',
  'sessions',
  'accounts',
  'verifications',
  'organization',
  'member',
  'team',
  '"teamMember"',
  'invitation',
  'payments',
  'plans',
  'subscriptions',
  'usage_counters',
  'audit_logs',
  'api_keys',
  'notifications',
  'notification_preferences',
  // Storedesk domain (no foreign keys to organization, so CASCADE would not reach them)
  'store_settings',
  'categories',
  'products',
  'product_variants',
  'barcodes',
  'barcode_lookups',
  'barcode_sequences',
  'stock_levels',
  'stock_movements',
  'suppliers',
  'purchases',
  'purchase_items',
  'inventory_counts',
  'inventory_count_items',
  'customers',
  'registers',
  'cash_sessions',
  'cash_movements',
  'sales',
  'sale_items',
  'sale_payments',
  'returns',
  'return_items',
  'financial_categories',
  'financial_entries',
  'card_fee_rules',
  'approval_pins',
  'ai_drafts',
  'ai_calls',
  'ai_chat_messages',
]

/** Database names `resetDb` is allowed to wipe. */
const SAFE_DB_NAME = /(_test|_e2e)$/

/** `true` for the names `resetDb` may wipe (`*_test`, `*_e2e`). */
export const isDisposableDbName = (name: string) => SAFE_DB_NAME.test(name)

let verifiedDb: string | null = null

/**
 * Refuses to run unless the connected database is a throwaway one (its name
 * ends in `_test` or `_e2e`). A TRUNCATE against a dev database once emptied
 * it because a test run was pointed at it; the name is read from the live
 * connection, not from the env var, so a wrong URL cannot slip through.
 */
async function assertDisposableDb(): Promise<void> {
  if (verifiedDb) return
  const rows = await prisma.$queryRaw<
    { db: string }[]
  >`SELECT current_database() AS db`
  const db = rows[0]?.db ?? ''
  if (!isDisposableDbName(db)) {
    throw new Error(
      `resetDb() refused to TRUNCATE database "${db}": the name must end in "_test" or "_e2e". ` +
        'Run the suite with "pnpm test:db" (it starts a disposable database) and never point ' +
        'TEST_DATABASE_URL / DATABASE_URL at a development database.',
    )
  }
  verifiedDb = db
}

/** Zera o banco de teste (TRUNCATE … RESTART IDENTITY CASCADE). */
export async function resetDb(): Promise<void> {
  await assertDisposableDb()
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE ${TABLES.join(', ')} RESTART IDENTITY CASCADE;`,
  )
}

export async function createUser(
  over: { name?: string; email?: string; role?: string } = {},
) {
  return prisma.users.create({
    data: {
      name: over.name ?? 'Test User',
      email: over.email ?? `u-${randomUUID()}@test.dev`,
      role: over.role,
    },
  })
}

/** Cria uma organização com o usuário como `owner`. */
export async function createOrg(ownerId: string, name = 'Test Org') {
  return prisma.organization.create({
    data: {
      name,
      slug: `org-${randomUUID()}`,
      members: { create: { userId: ownerId, role: 'owner' } },
    },
  })
}

export async function createPlan(
  over: { slug?: string; features?: object; active?: boolean } = {},
) {
  return prisma.plans.create({
    data: {
      slug: over.slug ?? `plan-${randomUUID()}`,
      name: 'Test Plan',
      priceCents: 0,
      features: over.features ?? { seats: 1, apiCalls: 2 },
      active: over.active ?? true,
    },
  })
}
