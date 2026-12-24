import type { StockMovementType } from '@repo/database'
import { Prisma, prisma } from '@repo/database'
import { isStorageEnabled, publicUrlFor } from '@/modules/storage/client.js'
import { DomainError, notFound } from '@/utils/domain-error.js'
import { escapeLike, pageMeta } from '@/utils/pagination.js'
import {
  applyMovement,
  type DecrementLine,
  decrementStock,
  ensureStockLevel,
  type MovementRecord,
} from './ledger.js'

export type StockLevelRow = {
  variantId: string
  productId: string
  productName: string
  sku: string
  variantName: string
  unit: 'UNIT' | 'KG'
  categoryId: string | null
  quantityMilli: number
  minStockMilli: number
  isLow: boolean
  costCents: number
  attributes: Record<string, string> | null
  imageUrl: string | null
}

export type ListLevelsInput = {
  q?: string
  categoryId?: string
  lowStock?: boolean
  sort?: 'name' | 'shortage'
  page: number
  pageSize: number
}

export type ListMovementsInput = {
  variantId?: string
  type?: StockMovementType
  from?: Date
  to?: Date
  page: number
  pageSize: number
}

/** Rejects fractional units for products sold by unit (ADR 0003). */
export function assertQuantityFitsUnit(
  unit: 'UNIT' | 'KG',
  quantityMilli: number,
  key = 'stock:quantityNotWhole',
): void {
  if (unit === 'UNIT' && quantityMilli % 1000 !== 0) {
    throw new DomainError(400, key)
  }
}

export class StockService {
  /** `StoreSettings.allowNegativeStock`; a store without a settings row is strict (false). */
  async allowsNegativeStock(organizationId: string): Promise<boolean> {
    const settings = await prisma.storeSettings.findUnique({
      where: { organizationId },
      select: { allowNegativeStock: true },
    })
    return settings?.allowNegativeStock ?? false
  }

  async listLevels(
    organizationId: string,
    input: ListLevelsInput,
  ): Promise<{ items: StockLevelRow[]; total: number }> {
    const filters: Prisma.Sql[] = [
      Prisma.sql`v."organizationId" = ${organizationId}::uuid`,
      Prisma.sql`v."isActive" = true`,
    ]
    if (input.categoryId) {
      filters.push(Prisma.sql`p."categoryId" = ${input.categoryId}::uuid`)
    }
    if (input.q) {
      const like = `%${escapeLike(input.q)}%`
      filters.push(
        Prisma.sql`(p."name" ILIKE ${like} OR v."sku" ILIKE ${like} OR v."name" ILIKE ${like})`,
      )
    }
    if (input.lowStock) {
      filters.push(
        Prisma.sql`COALESCE(l."quantityMilli", 0) <= v."minStockMilli"`,
      )
    }
    const where = Prisma.join(filters, ' AND ')
    const { skip, take } = pageMeta(input.page, input.pageSize)

    const order =
      input.sort === 'shortage'
        ? Prisma.sql`(COALESCE(l."quantityMilli", 0) <= 0) DESC, (COALESCE(l."quantityMilli", 0) - v."minStockMilli"), p."name", v."sku", v."id"`
        : Prisma.sql`p."name", v."sku", v."id"`

    const [rows, count] = await Promise.all([
      prisma.$queryRaw<
        (Omit<StockLevelRow, 'imageUrl'> & { imageKey: string | null })[]
      >`
        SELECT v."id" AS "variantId", p."id" AS "productId", p."name" AS "productName",
               v."sku", v."name" AS "variantName", p."unit"::text AS "unit", p."categoryId",
               COALESCE(l."quantityMilli", 0) AS "quantityMilli", v."minStockMilli",
               (COALESCE(l."quantityMilli", 0) <= v."minStockMilli") AS "isLow",
               v."costCents", v."attributes",
               COALESCE(v."imageKey", p."imageKey") AS "imageKey"
          FROM "product_variants" v
          JOIN "products" p ON p."id" = v."productId"
          LEFT JOIN "stock_levels" l ON l."variantId" = v."id"
         WHERE ${where}
         ORDER BY ${order}
         LIMIT ${take} OFFSET ${skip}`,
      prisma.$queryRaw<{ count: bigint }[]>`
        SELECT count(*) AS "count"
          FROM "product_variants" v
          JOIN "products" p ON p."id" = v."productId"
          LEFT JOIN "stock_levels" l ON l."variantId" = v."id"
         WHERE ${where}`,
    ])
    const items = rows.map(({ imageKey, ...row }) => ({
      ...row,
      imageUrl: imageKey && isStorageEnabled ? publicUrlFor(imageKey) : null,
    }))
    return { items, total: Number(count[0]?.count ?? 0) }
  }

  async listMovements(organizationId: string, input: ListMovementsInput) {
    const where: Prisma.StockMovementsWhereInput = {
      organizationId,
      variantId: input.variantId,
      type: input.type,
      occurredAt:
        input.from || input.to ? { gte: input.from, lte: input.to } : undefined,
    }
    const [items, total] = await Promise.all([
      prisma.stockMovements.findMany({
        where,
        orderBy: [
          { occurredAt: 'desc' },
          { createdAt: 'desc' },
          { id: 'desc' },
        ],
        ...pageMeta(input.page, input.pageSize),
        include: {
          variant: {
            select: {
              name: true,
              sku: true,
              productId: true,
              product: { select: { name: true, unit: true } },
            },
          },
        },
      }),
      prisma.stockMovements.count({ where }),
    ])
    const userIds = [...new Set(items.flatMap(m => m.userId ?? []))]
    const users = await prisma.users.findMany({
      where: { id: { in: userIds } },
      select: { id: true, name: true },
    })
    const names = new Map(users.map(u => [u.id, u.name]))
    return {
      items: items.map(m => ({
        ...m,
        productId: m.variant.productId,
        productName: m.variant.product.name,
        unit: m.variant.product.unit,
        variantName: m.variant.name,
        sku: m.variant.sku,
        userName: m.userId ? (names.get(m.userId) ?? null) : null,
      })),
      total,
    }
  }

  /** Manual ADJUSTMENT or LOSS (owner/manager). Never takes stock below zero unless the store allows it. */
  async createAdjustment(
    organizationId: string,
    userId: string,
    input: {
      variantId: string
      type: 'ADJUSTMENT' | 'LOSS'
      /** Signed difference; or give `countedMilli` and let the lock decide. */
      quantityMilli?: number
      countedMilli?: number
      reason: string
    },
  ): Promise<MovementRecord> {
    const variant = await prisma.productVariants.findFirst({
      where: { id: input.variantId, organizationId },
      select: { costCents: true, product: { select: { unit: true } } },
    })
    if (!variant) throw notFound('catalog:variantNotFound')

    if (input.countedMilli !== undefined) {
      assertQuantityFitsUnit(variant.product.unit, input.countedMilli)
    } else if (input.quantityMilli !== undefined) {
      if (input.type === 'LOSS' && input.quantityMilli > 0) {
        throw new DomainError(400, 'stock:lossMustBeNegative')
      }
      assertQuantityFitsUnit(variant.product.unit, input.quantityMilli)
    }

    const allowNegative = await this.allowsNegativeStock(organizationId)
    return prisma.$transaction(async tx => {
      let delta = input.quantityMilli ?? 0
      if (input.countedMilli !== undefined) {
        // The count is authoritative: lock the row, read the balance as it is
        // now and record the difference to what was counted.
        await ensureStockLevel(tx, organizationId, input.variantId)
        const [row] = await tx.$queryRaw<
          { quantityMilli: number }[]
        >(Prisma.sql`
          SELECT "quantityMilli" FROM "stock_levels"
           WHERE "variantId" = ${input.variantId}::uuid
             AND "organizationId" = ${organizationId}::uuid
           FOR UPDATE`)
        const current = row?.quantityMilli ?? 0
        delta = input.countedMilli - current
        if (delta === 0) {
          throw new DomainError(409, 'stock:countUnchanged', {
            code: 'stock_count_unchanged',
            currentMilli: current,
          })
        }
        if (input.type === 'LOSS' && delta > 0) {
          throw new DomainError(400, 'stock:lossMustBeNegative')
        }
      }
      const movement = await applyMovement(
        tx,
        organizationId,
        input.variantId,
        input.type,
        delta,
        {
          allowNegative,
          userId,
          reason: input.reason,
          unitCostCents: variant.costCents,
        },
      )
      if (!movement) {
        throw new DomainError(409, 'stock:insufficient', {
          code: 'stock_insufficient',
          variants: [
            {
              variantId: input.variantId,
              quantityMilli: Math.abs(delta),
            },
          ],
        })
      }
      return movement
    })
  }

  /**
   * Online sale decrement in its own transaction (ADR 0002). Sales (M3) call
   * `decrementStock` directly inside their own transaction instead.
   * `allowNegative` is true for a manager override or offline sync; otherwise
   * the store setting decides.
   */
  async decrement(
    organizationId: string,
    lines: readonly DecrementLine[],
    options: { userId?: string | null; managerOverride?: boolean } = {},
  ): Promise<MovementRecord[]> {
    const allowNegative =
      options.managerOverride === true ||
      (await this.allowsNegativeStock(organizationId))
    return prisma.$transaction(tx =>
      decrementStock(tx, organizationId, lines, {
        allowNegative,
        userId: options.userId,
      }),
    )
  }
}
