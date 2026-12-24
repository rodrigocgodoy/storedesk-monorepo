import { prisma } from '@repo/database'
import { beforeEach, expect, it, vi } from 'vitest'
import { decrementStock } from '@/modules/stock/ledger.js'
import { StockService } from '@/modules/stock/service.js'
import { DomainError } from '@/utils/domain-error.js'
import { describeDb, resetDb } from './helpers/db.js'
import { createStore } from './helpers/store.js'

/**
 * ADR 0002, "last unit". The order of events is FORCED, never left to timing:
 *
 *   A: UPDATE ... (takes the row lock) ...... waits on a barrier ... commits
 *   B:                 starts, blocks on the lock (seen in pg_stat_activity)
 *   A commits -> B re-checks "quantityMilli >= qty" on the new value -> 0 rows -> 409
 *
 * If `AND "quantityMilli" + qty >= 0` is removed from the UPDATE in ledger.ts,
 * B succeeds and this test fails (balance -1000, two SALE movements).
 */
describeDb('last unit of stock (integração)', () => {
  const stock = new StockService()
  let organizationId: string
  let variantId: string

  async function waitForLockedWriter(): Promise<void> {
    await vi.waitFor(
      async () => {
        const waiting = await prisma.$queryRaw<{ n: bigint }[]>`
          SELECT count(*) AS n FROM pg_stat_activity
           WHERE datname = current_database()
             AND wait_event_type = 'Lock'
             AND query ILIKE '%UPDATE "stock_levels"%'`
        expect(Number(waiting[0]?.n)).toBeGreaterThanOrEqual(1)
      },
      { timeout: 15_000, interval: 50 },
    )
  }

  async function seedVariant(quantityMilli: number, org = organizationId) {
    const product = await prisma.products.create({
      data: { organizationId: org, name: `P-${Math.random()}` },
    })
    const variant = await prisma.productVariants.create({
      data: {
        organizationId: org,
        productId: product.id,
        sku: `S-${Math.random()}`,
        priceCents: 1000,
      },
    })
    await prisma.stockLevels.create({
      data: { organizationId: org, variantId: variant.id, quantityMilli },
    })
    return variant.id
  }

  beforeEach(async () => {
    await resetDb()
    organizationId = (await createStore()).organizationId
    variantId = await seedVariant(1000)
  })

  it('two concurrent sales of the last unit: exactly one wins, the other gets 409', async () => {
    let releaseA!: () => void
    const barrier = new Promise<void>(resolve => {
      releaseA = resolve
    })
    let aHoldsLock!: () => void
    const lockTaken = new Promise<void>(resolve => {
      aHoldsLock = resolve
    })

    // A: decrements (row now locked) and then waits before committing.
    const saleA = prisma.$transaction(
      async tx => {
        const movements = await decrementStock(
          tx,
          organizationId,
          [{ variantId, quantityMilli: 1000 }],
          { allowNegative: false },
        )
        aHoldsLock()
        await barrier
        return movements
      },
      { timeout: 60_000 },
    )
    await lockTaken

    // B: its own connection and transaction; it must block on A's row lock.
    const saleB = stock
      .decrement(organizationId, [{ variantId, quantityMilli: 1000 }])
      .then(
        () => ({ ok: true as const }),
        (error: unknown) => ({ ok: false as const, error }),
      )

    await waitForLockedWriter() // B is provably waiting on A, not racing it
    releaseA()

    const [a, b] = await Promise.all([saleA, saleB])
    expect(a).toHaveLength(1)
    expect(b.ok).toBe(false)
    if (b.ok) throw new Error('unreachable')
    expect(b.error).toBeInstanceOf(DomainError)
    expect((b.error as DomainError).statusCode).toBe(409)
    expect((b.error as DomainError).data).toMatchObject({
      code: 'stock_insufficient',
      variants: [{ variantId, quantityMilli: 1000 }],
    })

    const level = await prisma.stockLevels.findUniqueOrThrow({
      where: { variantId },
    })
    expect(level.quantityMilli).toBe(0)
    const sales = await prisma.stockMovements.findMany({
      where: { variantId, type: 'SALE' },
    })
    expect(sales).toHaveLength(1)
    expect(sales[0]).toMatchObject({
      quantityMilli: -1000,
      balanceAfterMilli: 0,
    })
  })

  it('many simultaneous sales of the last unit: still exactly one winner', async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        stock
          .decrement(organizationId, [{ variantId, quantityMilli: 1000 }])
          .then(
            () => 'sold',
            (error: unknown) =>
              error instanceof DomainError ? error.statusCode : 'crash',
          ),
      ),
    )
    expect(results.filter(r => r === 'sold')).toHaveLength(1)
    expect(results.filter(r => r === 409)).toHaveLength(7)
    expect(
      (await prisma.stockLevels.findUniqueOrThrow({ where: { variantId } }))
        .quantityMilli,
    ).toBe(0)
    expect(
      await prisma.stockMovements.count({ where: { variantId, type: 'SALE' } }),
    ).toBe(1)
  })

  it('a sale with several lines is all-or-nothing and reports every shortage', async () => {
    const plenty = await seedVariant(10_000)
    const scarce1 = await seedVariant(1000)
    const scarce2 = await seedVariant(2000)
    const error = await stock
      .decrement(organizationId, [
        { variantId: plenty, quantityMilli: 1000 },
        { variantId: scarce1, quantityMilli: 2000 },
        { variantId: scarce2, quantityMilli: 3000 },
      ])
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(DomainError)
    const shortages = ((error as DomainError).data?.variants ?? []) as {
      variantId: string
    }[]
    expect(shortages.map(s => s.variantId).sort()).toEqual(
      [scarce1, scarce2].sort(),
    )
    // nothing moved, not even the line that had enough stock
    const levels = await prisma.stockLevels.findMany({
      where: { variantId: { in: [plenty, scarce1, scarce2] } },
    })
    expect(
      Object.fromEntries(levels.map(l => [l.variantId, l.quantityMilli])),
    ).toEqual({
      [plenty]: 10_000,
      [scarce1]: 1000,
      [scarce2]: 2000,
    })
    expect(await prisma.stockMovements.count()).toBe(0)
  })

  it('opposite line orders do not deadlock (variants are locked sorted by id)', async () => {
    const x = await seedVariant(100_000)
    const y = await seedVariant(100_000)
    const runs = Array.from({ length: 10 }, (_, i) =>
      stock.decrement(organizationId, [
        { variantId: i % 2 ? x : y, quantityMilli: 1000 },
        { variantId: i % 2 ? y : x, quantityMilli: 1000 },
      ]),
    )
    await expect(Promise.all(runs)).resolves.toHaveLength(10)
    const levels = await prisma.stockLevels.findMany({
      where: { variantId: { in: [x, y] } },
    })
    expect(levels.map(l => l.quantityMilli)).toEqual([90_000, 90_000])
  })

  it('allowNegativeStock and a manager override drop the condition', async () => {
    const override = await stock.decrement(
      organizationId,
      [{ variantId, quantityMilli: 3000 }],
      { managerOverride: true },
    )
    expect(override[0]?.balanceAfterMilli).toBe(-2000)

    await prisma.storeSettings.create({
      data: { organizationId, allowNegativeStock: true },
    })
    const open = await stock.decrement(organizationId, [
      { variantId, quantityMilli: 1000 },
    ])
    expect(open[0]?.balanceAfterMilli).toBe(-3000)
  })

  it('a decrement never touches another store', async () => {
    const other = (await createStore('Other')).organizationId
    await expect(
      stock.decrement(other, [{ variantId, quantityMilli: 1000 }]),
    ).rejects.toBeInstanceOf(DomainError)
    expect(
      (await prisma.stockLevels.findUniqueOrThrow({ where: { variantId } }))
        .quantityMilli,
    ).toBe(1000)
  })
})
