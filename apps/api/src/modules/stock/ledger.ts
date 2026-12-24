import type { StockMovements, StockMovementType } from '@repo/database'
import { Prisma } from '@repo/database'
import { DomainError, notFound } from '@/utils/domain-error.js'

/**
 * Stock ledger primitives (ADR 0001, ADR 0002).
 *
 * THIS FILE IS THE ONLY PLACE THAT INSERTS `stock_movements` ROWS (a test
 * enforces it). Every function takes the caller's transaction, so the movement
 * and the `stock_levels` projection always commit or roll back together.
 */

const INT4_MAX = 2_147_483_647
const INT4_MIN = -2_147_483_648

export type Tx = Prisma.TransactionClient

export type MovementRecord = StockMovements

type MovementSource = {
  saleItemId?: string
  purchaseItemId?: string
  returnItemId?: string
  inventoryCountItemId?: string
}

type Meta = {
  userId?: string | null
  reason?: string | null
  unitCostCents?: number | null
  occurredAt?: Date
} & MovementSource

/** Makes sure the variant has a `stock_levels` row (balance 0). Idempotent. */
export async function ensureStockLevel(
  tx: Tx,
  organizationId: string,
  variantId: string,
): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO "stock_levels" ("id", "organizationId", "variantId", "quantityMilli", "updatedAt")
    VALUES (gen_random_uuid(), ${organizationId}::uuid, ${variantId}::uuid, 0, now())
    ON CONFLICT ("variantId") DO NOTHING`
}

async function insertMovement(
  tx: Tx,
  organizationId: string,
  variantId: string,
  type: StockMovementType,
  quantityMilli: number,
  balanceAfterMilli: number,
  meta: Meta,
): Promise<MovementRecord> {
  const row = await tx.stockMovements.create({
    data: {
      organizationId,
      variantId,
      type,
      quantityMilli,
      balanceAfterMilli,
      unitCostCents: meta.unitCostCents ?? null,
      reason: meta.reason ?? null,
      userId: meta.userId ?? null,
      occurredAt: meta.occurredAt,
      saleItemId: meta.saleItemId,
      purchaseItemId: meta.purchaseItemId,
      returnItemId: meta.returnItemId,
      inventoryCountItemId: meta.inventoryCountItemId,
    },
  })
  return row
}

/**
 * Adds `deltaMilli` (signed, non-zero) to a variant balance and records the
 * movement. The balance is changed by one atomic UPDATE, never read-then-write.
 *
 * With `allowNegative = false` a movement that would take the balance below
 * zero changes nothing and returns `null`; the caller decides what to do.
 */
export async function applyMovement(
  tx: Tx,
  organizationId: string,
  variantId: string,
  type: StockMovementType,
  deltaMilli: number,
  options: { allowNegative: boolean } & Meta,
): Promise<MovementRecord | null> {
  if (!Number.isInteger(deltaMilli) || deltaMilli === 0) {
    throw new RangeError('deltaMilli must be a non-zero integer')
  }
  // Balances are int4 (ADR 0003). All arithmetic is done in bigint so a value
  // out of range is refused by the WHERE below instead of raising an overflow.
  // A strict store refuses only movements that would take the balance below
  // zero: a positive movement always passes, even on a negative balance.
  const strictShortage = !options.allowNegative && deltaMilli < 0
  const update = () =>
    tx.$queryRaw<{ quantityMilli: number }[]>(Prisma.sql`
      UPDATE "stock_levels"
         SET "quantityMilli" = "quantityMilli" + ${deltaMilli}, "updatedAt" = now()
       WHERE "variantId" = ${variantId}::uuid AND "organizationId" = ${organizationId}::uuid
         ${strictShortage ? Prisma.sql`AND "quantityMilli"::bigint + ${deltaMilli}::bigint >= 0` : Prisma.empty}
         AND "quantityMilli"::bigint + ${deltaMilli}::bigint BETWEEN ${INT4_MIN} AND ${INT4_MAX}
      RETURNING "quantityMilli"`)

  // The UPDATE comes first: it is the statement that takes the row lock and
  // that a concurrent sale waits on. Only when it touches nothing do we look
  // at why: no row yet (a variant that never had stock), a balance out of
  // range, or a real shortage.
  let rows = await update()
  if (rows.length === 0) {
    const level = await tx.stockLevels.findFirst({
      where: { variantId, organizationId },
      select: { quantityMilli: true },
    })
    if (!level) {
      // Every stock write goes through here: the variant must belong to this
      // store before a row is created under its name (ADR 0005).
      const variant = await tx.productVariants.findFirst({
        where: { id: variantId, organizationId },
        select: { id: true },
      })
      if (!variant) throw notFound('catalog:variantNotFound')
      await ensureStockLevel(tx, organizationId, variantId)
      rows = await update()
    } else if (
      level.quantityMilli + deltaMilli > INT4_MAX ||
      level.quantityMilli + deltaMilli < INT4_MIN
    ) {
      throw new DomainError(409, 'stock:balanceOutOfRange', {
        code: 'stock_balance_out_of_range',
      })
    }
  }

  const balance = rows[0]?.quantityMilli
  if (balance === undefined) return null
  // Goods received, adjusted or counted: from here on the balance is real.
  if (type !== 'SALE' && type !== 'SALE_CANCEL' && type !== 'RETURN') {
    await tx.productVariants.updateMany({
      where: { id: variantId, organizationId, stockPending: true },
      data: { stockPending: false },
    })
  }
  return insertMovement(
    tx,
    organizationId,
    variantId,
    type,
    deltaMilli,
    balance,
    options,
  )
}

export type DecrementLine = {
  variantId: string
  quantityMilli: number
  saleItemId?: string
  unitCostCents?: number | null
  /** The variant's stock was never counted: no shortage for this line. */
  unlimited?: boolean
}

export type StockShortage = { variantId: string; quantityMilli: number }

/**
 * Online sale decrement (ADR 0002): the "last unit" rule.
 *
 * For each line, one conditional UPDATE
 *
 *   UPDATE stock_levels SET "quantityMilli" = "quantityMilli" - $qty
 *    WHERE "variantId" = $v AND "organizationId" = $org AND "quantityMilli" >= $qty
 *   RETURNING "quantityMilli"
 *
 * The row lock makes a concurrent sale of the last unit wait; when it resumes
 * the condition is re-checked against the committed balance, finds 0 rows and
 * fails. One row: a SALE movement is inserted with the balance from RETURNING.
 *
 * - Lines are processed sorted by variant id, so two sales touching the same
 *   variants always lock in the same order (no deadlocks).
 * - Every shortage is collected before failing, so the cashier sees all of them.
 *   On any shortage this THROWS `DomainError(409, 'stock:insufficient')`; the
 *   caller's transaction must roll back (a thrown error inside
 *   `prisma.$transaction` does that).
 * - `allowNegative = true` drops the condition. Callers pass it for
 *   `StoreSettings.allowNegativeStock`, a manager override, or offline sales,
 *   which are never rejected.
 */
export async function decrementStock(
  tx: Tx,
  organizationId: string,
  lines: readonly DecrementLine[],
  options: {
    allowNegative: boolean
    userId?: string | null
    occurredAt?: Date
  },
): Promise<MovementRecord[]> {
  for (const line of lines) {
    if (!Number.isInteger(line.quantityMilli) || line.quantityMilli <= 0) {
      throw new RangeError('quantityMilli must be a positive integer')
    }
  }
  const sorted = [...lines].sort((a, b) =>
    a.variantId < b.variantId ? -1 : a.variantId > b.variantId ? 1 : 0,
  )

  const movements: MovementRecord[] = []
  const shortages: StockShortage[] = []
  for (const line of sorted) {
    const movement = await applyMovement(
      tx,
      organizationId,
      line.variantId,
      'SALE',
      -line.quantityMilli,
      {
        allowNegative: options.allowNegative || line.unlimited === true,
        userId: options.userId,
        occurredAt: options.occurredAt,
        saleItemId: line.saleItemId,
        unitCostCents: line.unitCostCents,
      },
    )
    if (movement) movements.push(movement)
    else
      shortages.push({
        variantId: line.variantId,
        quantityMilli: line.quantityMilli,
      })
  }

  if (shortages.length > 0) {
    throw new DomainError(409, 'stock:insufficient', {
      code: 'stock_insufficient',
      variants: shortages,
    })
  }
  return movements
}
