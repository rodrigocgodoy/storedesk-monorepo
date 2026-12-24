import { prisma } from '@repo/database'
import { hashPin } from '@/modules/approvals/pin.js'
import { DEMO_STORE_SLUG } from '@/modules/demo/store.js'
import { auth } from '@/utils/auth.js'
import { env } from '@/utils/environment.js'

/**
 * Demo logins for the "Trama Moda" store (`pnpm db:seed:demo` runs this right
 * after the catalog seed). Three users, one per store role:
 *
 *   owner@trama-moda.test / manager@trama-moda.test / cashier@trama-moda.test
 *
 * The password hash comes from Better Auth's own hasher (`auth.$context`), so
 * these accounts log in exactly like real ones. Users are written without
 * opening a session, so no "personal organization" is created for them: their
 * only membership is Trama Moda.
 *
 * Idempotent: existing users keep their password and approval PIN (a changed password is not
 * reset), and the membership role is only created, never overwritten.
 * DEV ONLY: refuses to run when `ENV=production` unless
 * `DEMO_USERS_ALLOW_PRODUCTION=true` is set explicitly.
 */

export { DEMO_STORE_SLUG }
export const DEMO_DOMAIN = 'trama-moda.test'
export const DEMO_PASSWORD = process.env.DEMO_USERS_PASSWORD || 'demo-trama-123'

/**
 * Manager approval PIN of the demo owner and manager (discounts, returns...).
 * Public on purpose: `GET /demo/config` shows it, and visitors cannot change it
 * while demo mode is on.
 */
export const DEMO_MANAGER_PIN = process.env.DEMO_MANAGER_PIN || '2468'

export const DEMO_USERS = [
  { role: 'owner', name: 'Demo Owner', email: `owner@${DEMO_DOMAIN}` },
  { role: 'manager', name: 'Demo Manager', email: `manager@${DEMO_DOMAIN}` },
  { role: 'cashier', name: 'Demo Cashier', email: `cashier@${DEMO_DOMAIN}` },
] as const

export type DemoUserResult = { email: string; role: string; created: boolean }

export class DemoUsersRefused extends Error {}

export async function ensureDemoUsers(
  options: { environment?: string; allowProduction?: boolean } = {},
): Promise<DemoUserResult[]> {
  const environment = options.environment ?? env.ENV
  const allowProduction =
    options.allowProduction ??
    process.env.DEMO_USERS_ALLOW_PRODUCTION === 'true'
  if (environment === 'production' && !allowProduction) {
    throw new DemoUsersRefused(
      'Refusing to create demo users with ENV=production. They have a public, documented password. Set DEMO_USERS_ALLOW_PRODUCTION=true only if you really mean it.',
    )
  }

  const organization = await prisma.organization.findUnique({
    where: { slug: DEMO_STORE_SLUG },
    select: { id: true },
  })
  if (!organization) {
    throw new Error(
      `Store "${DEMO_STORE_SLUG}" not found. Run the catalog seed first (pnpm db:seed:demo).`,
    )
  }

  const ctx = await auth.$context
  const results: DemoUserResult[] = []

  for (const demo of DEMO_USERS) {
    let user = await prisma.users.findUnique({
      where: { email: demo.email },
      select: { id: true },
    })
    let created = false
    if (!user) {
      const row = await ctx.internalAdapter.createUser({
        name: demo.name,
        email: demo.email,
        emailVerified: true,
      })
      user = { id: row.id }
      created = true
    }

    const credential = await prisma.accounts.findFirst({
      where: { userId: user.id, providerId: 'credential' },
      select: { id: true },
    })
    if (!credential) {
      await ctx.internalAdapter.linkAccount({
        userId: user.id,
        providerId: 'credential',
        accountId: user.id,
        password: await ctx.password.hash(DEMO_PASSWORD),
      })
    }

    const member = await prisma.member.findFirst({
      where: { userId: user.id, organizationId: organization.id },
      select: { id: true },
    })
    if (!member) {
      await prisma.member.create({
        data: {
          userId: user.id,
          organizationId: organization.id,
          role: demo.role,
        },
      })
    }
    if (demo.role === 'owner' || demo.role === 'manager') {
      // Created once; a PIN that already exists is left alone.
      const key = { organizationId: organization.id, userId: user.id }
      const pin = await prisma.approvalPins.findUnique({
        where: { organizationId_userId: key },
        select: { id: true },
      })
      if (!pin) {
        await prisma.approvalPins.create({
          data: { ...key, pinHash: await hashPin(DEMO_MANAGER_PIN) },
        })
      }
    }
    results.push({ email: demo.email, role: demo.role, created })
  }
  return results
}

// Only run as a command, not when a test imports `ensureDemoUsers`.
if (/seed-demo-users\.(ts|js)$/.test(process.argv[1] ?? '')) {
  ensureDemoUsers()
    .then(results => {
      for (const r of results) {
        console.info(
          `[seed:demo] login ${r.role}: ${r.email} (${r.created ? 'created' : 'already there'})`,
        )
      }
      console.info(
        `[seed:demo] demo password: see packages/database/prisma/README.md`,
      )
    })
    .catch(error => {
      console.error(
        `[seed:demo] ${error instanceof Error ? error.message : String(error)}`,
      )
      process.exitCode = 1
    })
    .finally(() => prisma.$disconnect())
}
