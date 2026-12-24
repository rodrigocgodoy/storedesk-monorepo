import { z } from 'zod'
import { paginationQuerySchema, queryBoolean } from '@/utils/pagination.js'
import { problemSchema } from '@/utils/problem.js'

export const stockMovementTypeSchema = z.enum([
  'OPENING',
  'PURCHASE',
  'SALE',
  'SALE_CANCEL',
  'RETURN',
  'ADJUSTMENT',
  'LOSS',
  'INVENTORY_COUNT',
])

export const productUnitSchema = z.enum(['UNIT', 'KG'])

/** Quantities are integer thousandths (ADR 0003): 1 unit = 1000, 1 kg = 1000. */
const levelBase = z.object({
  variantId: z.string().uuid(),
  productId: z.string().uuid(),
  productName: z.string(),
  sku: z.string(),
  variantName: z.string(),
  unit: productUnitSchema,
  categoryId: z.string().uuid().nullable(),
  quantityMilli: z.number().int(),
  minStockMilli: z.number().int(),
  isLow: z.boolean(),
  attributes: z.record(z.string(), z.string()).nullable(),
  /** Variant photo, or the product one. */
  imageUrl: z.string().nullable(),
})

/** Cashier view: no cost. */
export const stockLevelPublicSchema = levelBase
/** Owner/manager view. */
export const stockLevelSchema = levelBase.extend({
  costCents: z.number().int(),
})

export const listStockLevelsQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().min(1).max(100).optional(),
  categoryId: z.string().uuid().optional(),
  lowStock: queryBoolean.optional(),
  /** `shortage`: what is running out first. Default: product name. */
  sort: z.enum(['name', 'shortage']).optional(),
})

const page = <T extends z.ZodTypeAny>(item: T) =>
  z.object({
    items: z.array(item),
    total: z.number().int(),
    page: z.number().int(),
    pageSize: z.number().int(),
  })

export const listStockLevelsResponseSchema = z.union([
  page(stockLevelSchema),
  page(stockLevelPublicSchema),
])

export const stockMovementSchema = z.object({
  id: z.string().uuid(),
  variantId: z.string().uuid(),
  type: stockMovementTypeSchema,
  quantityMilli: z.number().int(),
  balanceAfterMilli: z.number().int(),
  unitCostCents: z.number().int().nullable(),
  reason: z.string().nullable(),
  userId: z.string().uuid().nullable(),
  occurredAt: z.string(),
})

export const listStockMovementsQuerySchema = paginationQuerySchema.extend({
  variantId: z.string().uuid().optional(),
  type: stockMovementTypeSchema.optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
})

/** A ledger line as listed: says which variant moved and who did it. */
export const stockMovementListItemSchema = stockMovementSchema.extend({
  productId: z.string().uuid(),
  productName: z.string(),
  variantName: z.string(),
  sku: z.string(),
  unit: productUnitSchema,
  userName: z.string().nullable(),
})

export const listStockMovementsResponseSchema = page(
  stockMovementListItemSchema,
)

export const createStockAdjustmentBodySchema = z
  .object({
    variantId: z.string().uuid(),
    type: z.enum(['ADJUSTMENT', 'LOSS']),
    /** Signed: positive adds stock, negative removes it. A LOSS must be negative. */
    quantityMilli: z
      .number()
      .int()
      .min(-2_147_483_647)
      .max(2_147_483_647)
      .refine(value => value !== 0, 'must not be zero')
      .optional(),
    /**
     * What was physically counted. The server takes the difference against the
     * balance it holds at that moment (under the row lock), so a sale or a
     * receipt that landed while the user was counting cannot skew the result
     * (ADR 0011). Send this or `quantityMilli`, not both.
     */
    countedMilli: z.number().int().min(0).max(2_147_483_647).optional(),
    reason: z.string().trim().min(1).max(500),
  })
  .refine(
    body =>
      (body.quantityMilli === undefined) !== (body.countedMilli === undefined),
    'send either quantityMilli or countedMilli',
  )

export const stockErrorSchema = problemSchema

export const stockInsufficientSchema = problemSchema.extend({
  code: z.literal('stock_insufficient'),
  variants: z.array(
    z.object({ variantId: z.string().uuid(), quantityMilli: z.number().int() }),
  ),
})

/** The resulting balance does not fit the database column (int4). */
export const stockBalanceOutOfRangeSchema = problemSchema.extend({
  code: z.literal('stock_balance_out_of_range'),
})

/** A count equal to the balance the server holds: nothing to record. */
export const stockCountUnchangedSchema = problemSchema.extend({
  code: z.literal('stock_count_unchanged'),
  currentMilli: z.number().int(),
})

/** 409 of a stock write: a shortage or an out-of-range balance. */
export const stockConflictSchema = z.union([
  stockInsufficientSchema,
  stockBalanceOutOfRangeSchema,
  stockCountUnchangedSchema,
])
