import { createHash, randomBytes } from 'node:crypto'
import { prisma } from '@repo/database'
import { DEMO_STORE_SLUG as SLUG } from '@/modules/demo/store.js'
import { ensureDefaultCategories } from '@/modules/finance/categories.js'
import { calculateSale, cardFeeCents } from '@/modules/sales/calc.js'
import { applyMovement, type Tx } from '@/modules/stock/ledger.js'
import { env } from '@/utils/environment.js'
import {
  addDays,
  dateValue,
  localDate,
  startOfDaySql,
  storeTimezone,
} from '@/utils/store-time.js'

/**
 * Demo movement for "Trama Moda": about five weeks of sales (with their cash
 * sessions, cash movements and stock movements), card fee rules and financial
 * entries, so the dashboard and the month view are not empty. Runs after the
 * catalog seed and the demo users (`pnpm db:seed:demo`).
 *
 * Idempotent: a day that already has demo sales is left alone, so running it
 * again on a later date only fills the new days. Stock balances do not change:
 * each demo sale is preceded by an adjustment that brings the goods in.
 * DEV ONLY, like the demo users.
 */

const DAYS = 35

const FEE_RULES = [
  { method: 'PIX', from: 1, to: 1, bps: 99, days: 0 },
  { method: 'DEBIT_CARD', from: 1, to: 1, bps: 199, days: 1 },
  { method: 'CREDIT_CARD', from: 1, to: 1, bps: 349, days: 30 },
  { method: 'CREDIT_CARD', from: 2, to: 6, bps: 449, days: 30 },
  { method: 'CREDIT_CARD', from: 7, to: 12, bps: 549, days: 30 },
] as const

/** Day of the month, category and amount of the monthly bills. */
const BILLS = [
  { day: 5, key: 'rent', name: 'Aluguel da loja', cents: 450_000 },
  { day: 5, key: 'payroll', name: 'Salários da equipe', cents: 780_000 },
  { day: 10, key: 'utilities', name: 'Água, luz e internet', cents: 86_400 },
  { day: 15, key: 'marketing', name: 'Anúncios no Instagram', cents: 60_000 },
  { day: 20, key: 'taxes', name: 'Simples Nacional', cents: 241_000 },
] as const

export class DemoActivityRefused extends Error {}

/** Deterministic pseudo random numbers, so every machine gets the same demo. */
function randomFrom(seed: string) {
  let counter = 0
  return (max: number) => {
    const hash = createHash('sha256').update(`${seed}:${counter++}`).digest()
    return hash.readUInt32BE(0) % max
  }
}

function uuidFrom(seed: string): string {
  const h = createHash('sha256').update(seed).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}

type Variant = {
  id: string
  name: string
  priceCents: number
  costCents: number
  product: { name: string; unit: 'UNIT' | 'KG' }
}

export async function seedDemoActivity(
  options: { now?: Date; environment?: string; allowProduction?: boolean } = {},
) {
  const environment = options.environment ?? env.ENV
  const allowProduction =
    options.allowProduction ??
    process.env.DEMO_USERS_ALLOW_PRODUCTION === 'true'
  if (environment === 'production' && !allowProduction) {
    throw new DemoActivityRefused(
      'Refusing to write demo sales with ENV=production.',
    )
  }
  const now = options.now ?? new Date()

  const store = await prisma.organization.findUnique({
    where: { slug: SLUG },
    select: { id: true },
  })
  if (!store) {
    throw new Error(`Store "${SLUG}" not found. Run pnpm db:seed:demo.`)
  }
  const organizationId = store.id
  const members = await prisma.member.findMany({ where: { organizationId } })
  const cashierId = (
    members.find(m => m.role === 'cashier') ??
    members.find(m => m.role === 'owner')
  )?.userId
  if (!cashierId) {
    throw new Error('The demo store has no member. Run the demo users first.')
  }

  if ((await prisma.cardFeeRules.count({ where: { organizationId } })) === 0) {
    await prisma.cardFeeRules.createMany({
      data: FEE_RULES.map(r => ({
        organizationId,
        method: r.method,
        installmentsFrom: r.from,
        installmentsTo: r.to,
        feeBasisPoints: r.bps,
        settlementDays: r.days,
      })),
    })
  }

  const register = await prisma.registers.upsert({
    where: { organizationId_code: { organizationId, code: 'C1' } },
    create: { organizationId, code: 'C1', name: 'Caixa 1' },
    update: {},
  })
  const variants = await prisma.productVariants.findMany({
    where: { organizationId, isActive: true, product: { unit: 'UNIT' } },
    include: { product: { select: { name: true, unit: true } } },
    orderBy: { sku: 'asc' },
  })
  if (variants.length === 0) {
    throw new Error('The demo store has no product. Run pnpm db:seed:demo.')
  }

  const timezone = await storeTimezone(organizationId)
  const today = localDate(now, timezone)
  let sales = 0
  for (let back = DAYS - 1; back >= 0; back -= 1) {
    sales += await seedDay({
      organizationId,
      cashierId,
      registerId: register.id,
      variants,
      day: addDays(today, -back),
      timezone,
      now,
    })
  }
  const entries = await seedEntries(organizationId, today)
  return { sales, entries }
}

async function seedDay(input: {
  organizationId: string
  cashierId: string
  registerId: string
  variants: Variant[]
  day: string
  timezone: string
  now: Date
}): Promise<number> {
  const { organizationId, cashierId, day, now } = input
  const prefix = `DM-${day.slice(2).split('-').join('')}-`
  const done = await prisma.sales.count({
    where: { organizationId, code: { startsWith: prefix } },
  })
  if (done > 0) return 0

  const [row] = await prisma.$queryRaw<{ start: Date }[]>`
    SELECT ${startOfDaySql(day, input.timezone)} AS "start"`
  const start = (row as { start: Date }).start
  const at = (hour: number, minute: number, order: number) => {
    const planned = start.getTime() + (hour * 60 + minute) * 60_000
    // Nothing in the future: today's later sales are moved before "now".
    const latest = now.getTime() - (20 - order) * 60_000
    return new Date(Math.max(start.getTime(), Math.min(planned, latest)))
  }

  const random = randomFrom(`${SLUG}:${day}`)
  const count = 5 + random(7)
  await prisma.$transaction(
    async tx => {
      const float = 10_000
      const session = await tx.cashSessions.create({
        data: {
          organizationId,
          registerId: input.registerId,
          openedById: cashierId,
          openedAt: at(9, 0, 0),
          openingFloatCents: float,
          status: 'CLOSED',
          closedById: cashierId,
          closedAt: at(19, 30, 19),
        },
      })
      await tx.cashMovements.create({
        data: {
          organizationId,
          cashSessionId: session.id,
          type: 'OPENING_FLOAT',
          amountCents: float,
          userId: cashierId,
          occurredAt: at(9, 0, 0),
        },
      })
      let drawer = float
      for (let n = 1; n <= count; n += 1) {
        const occurredAt = at(
          10 + Math.floor(((n - 1) * 9) / count),
          random(60),
          n,
        )
        drawer += await seedSale(tx, {
          organizationId,
          cashierId,
          sessionId: session.id,
          code: `${prefix}${String(n).padStart(2, '0')}`,
          occurredAt,
          variants: input.variants,
          random,
          // Today is left without one, so its numbers are easy to check.
          cancelled:
            n === 3 &&
            day.endsWith('2') &&
            now.getTime() > start.getTime() + 86_400_000,
        })
      }
      await tx.cashSessions.update({
        where: { id: session.id },
        data: {
          countedCents: drawer,
          expectedCents: drawer,
          differenceCents: 0,
        },
      })
    },
    { timeout: 60_000 },
  )
  return count
}

/** Writes one sale like the API does; returns the cash it left in the drawer. */
async function seedSale(
  tx: Tx,
  input: {
    organizationId: string
    cashierId: string
    sessionId: string
    code: string
    occurredAt: Date
    variants: Variant[]
    random: (max: number) => number
    cancelled: boolean
  },
): Promise<number> {
  const { organizationId, cashierId, random, occurredAt, cancelled } = input
  const picked = Array.from({ length: 1 + random(3) }, () => ({
    variant: input.variants[random(input.variants.length)] as Variant,
    quantityMilli: random(6) === 0 ? 2000 : 1000,
  }))
  const items = picked.map(p => ({
    variantId: p.variant.id,
    quantityMilli: p.quantityMilli,
    unitPriceCents: p.variant.priceCents,
    // One line in eight gets R$ 5 off.
    discountCents: random(8) === 0 && p.variant.priceCents > 5000 ? 500 : 0,
  }))
  const total = items.reduce(
    (sum, i) =>
      sum + (i.unitPriceCents * i.quantityMilli) / 1000 - i.discountCents,
    0,
  )
  const methods = ['PIX', 'PIX', 'DEBIT_CARD', 'CREDIT_CARD', 'CASH'] as const
  const method = methods[random(methods.length)] ?? 'PIX'
  const cashPart = Math.floor(total / 2)
  const payments =
    random(10) === 0
      ? [
          { method: 'CASH' as const, amountCents: cashPart },
          { method: 'PIX' as const, amountCents: total - cashPart },
        ]
      : [{ method, amountCents: total }]
  const calc = calculateSale(items, 0, payments)

  const sale = await tx.sales.create({
    data: {
      organizationId,
      clientRequestId: uuidFrom(`${organizationId}:${input.code}`),
      code: input.code,
      cashSessionId: input.sessionId,
      cashierId,
      status: cancelled ? 'CANCELLED' : 'COMPLETED',
      cancelledAt: cancelled ? occurredAt : null,
      cancelledById: cancelled ? cashierId : null,
      cancelReason: cancelled ? 'Cliente desistiu (demo)' : null,
      subtotalCents: calc.subtotalCents,
      itemDiscountCents: calc.itemDiscountCents,
      orderDiscountCents: 0,
      totalCents: calc.totalCents,
      receiptToken: randomBytes(18).toString('base64url'),
      occurredAt,
      createdAt: occurredAt,
    },
  })

  const rules = await tx.cardFeeRules.findMany({ where: { organizationId } })
  for (const p of payments) {
    const installments = p.method === 'CREDIT_CARD' ? 1 + random(3) : 1
    const rule = rules.find(
      r =>
        r.method === p.method &&
        r.installmentsFrom <= installments &&
        installments <= r.installmentsTo,
    )
    await tx.salePayments.create({
      data: {
        organizationId,
        saleId: sale.id,
        method: p.method,
        amountCents: p.amountCents,
        tenderedCents: p.method === 'CASH' ? p.amountCents : null,
        installments,
        feeCents: rule ? cardFeeCents(p.amountCents, rule.feeBasisPoints) : 0,
        createdAt: occurredAt,
      },
    })
  }

  for (const [position, item] of items.entries()) {
    const variant = (picked[position] as (typeof picked)[number]).variant
    const line = calc.lines[position] as (typeof calc.lines)[number]
    const saleItem = await tx.saleItems.create({
      data: {
        organizationId,
        saleId: sale.id,
        position,
        variantId: variant.id,
        description: [variant.product.name, variant.name]
          .filter(Boolean)
          .join(' '),
        unit: variant.product.unit,
        quantityMilli: item.quantityMilli,
        unitPriceCents: item.unitPriceCents,
        unitCostCents: variant.costCents,
        discountCents: line.discountCents,
        totalCents: line.totalCents,
      },
    })
    const move = (
      type: 'ADJUSTMENT' | 'SALE' | 'SALE_CANCEL',
      deltaMilli: number,
    ) =>
      applyMovement(tx, organizationId, variant.id, type, deltaMilli, {
        allowNegative: true,
        userId: cashierId,
        saleItemId: type === 'ADJUSTMENT' ? undefined : saleItem.id,
        unitCostCents: variant.costCents,
        reason: 'Demo activity',
        occurredAt,
      })
    if (!cancelled) await move('ADJUSTMENT', item.quantityMilli)
    await move('SALE', -item.quantityMilli)
    if (cancelled) await move('SALE_CANCEL', item.quantityMilli)
  }

  if (calc.cashCents > 0) {
    const movement = {
      organizationId,
      cashSessionId: input.sessionId,
      userId: cashierId,
      saleId: sale.id,
      occurredAt,
    }
    await tx.cashMovements.create({
      data: { ...movement, type: 'SALE', amountCents: calc.cashCents },
    })
    if (cancelled) {
      await tx.cashMovements.create({
        data: { ...movement, type: 'REFUND', amountCents: -calc.cashCents },
      })
    }
  }
  return cancelled ? 0 : calc.cashCents
}

/**
 * Bills of last month (paid), of this month (paid once due, except the taxes,
 * left overdue or open) and of next month, plus supplier payables and one
 * receivable.
 */
async function seedEntries(
  organizationId: string,
  today: string,
): Promise<number> {
  await ensureDefaultCategories(organizationId)
  const categories = await prisma.financialCategories.findMany({
    where: { organizationId, systemKey: { not: null } },
  })
  const categoryOf = new Map(categories.map(c => [c.systemKey, c.id]))
  const suppliers = await prisma.suppliers.findMany({
    where: { organizationId },
    orderBy: { name: 'asc' },
  })

  const monthStart = `${today.slice(0, 7)}-01`
  const months = [addDays(monthStart, -1), monthStart, addDays(monthStart, 32)]
  type Entry = {
    direction: 'PAYABLE' | 'RECEIVABLE'
    key: string
    description: string
    cents: number
    due: string
    paid: boolean
    supplierId?: string
  }
  const planned: Entry[] = []
  for (const month of months) {
    for (const bill of BILLS) {
      const due = `${month.slice(0, 7)}-${String(bill.day).padStart(2, '0')}`
      planned.push({
        direction: 'PAYABLE',
        key: bill.key,
        description: bill.name,
        cents: bill.cents,
        due,
        paid: due < today && !(bill.key === 'taxes' && month === monthStart),
      })
    }
  }
  // Monthly anchors keep these from multiplying when the seed runs again.
  const month = today.slice(0, 7)
  for (const [index, supplier] of suppliers.slice(0, 3).entries()) {
    planned.push({
      direction: 'PAYABLE',
      key: 'suppliers',
      description: `Boleto ${supplier.name}`,
      cents: 320_000 + index * 115_000,
      due: `${month}-${['08', '18', '28'][index]}`,
      paid: index === 0 && `${month}-08` < today,
      supplierId: supplier.id,
    })
  }
  planned.push({
    direction: 'RECEIVABLE',
    key: 'other_income',
    description: 'Conserto e ajustes de roupas',
    cents: 45_000,
    due: `${month}-12`,
    paid: `${month}-12` < today,
  })

  let created = 0
  for (const entry of planned) {
    const dueDate = dateValue(entry.due)
    const exists = await prisma.financialEntries.count({
      where: { organizationId, description: entry.description, dueDate },
    })
    const categoryId = categoryOf.get(entry.key)
    if (exists > 0 || !categoryId) continue
    await prisma.financialEntries.create({
      data: {
        organizationId,
        direction: entry.direction,
        categoryId,
        description: entry.description,
        amountCents: entry.cents,
        dueDate,
        supplierId: entry.supplierId,
        ...(entry.paid
          ? {
              status: 'PAID' as const,
              paidAt: new Date(`${entry.due}T15:00:00Z`),
              paidAmountCents: entry.cents,
              paymentMethod: 'PIX' as const,
            }
          : {}),
      },
    })
    created += 1
  }
  return created
}

// Only run as a command, not when a test imports `seedDemoActivity`.
if (/seed-demo-activity\.(ts|js)$/.test(process.argv[1] ?? '')) {
  seedDemoActivity()
    .then(({ sales, entries }) => {
      console.info(
        `[seed:demo] activity: ${sales} sales and ${entries} financial entries added`,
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
