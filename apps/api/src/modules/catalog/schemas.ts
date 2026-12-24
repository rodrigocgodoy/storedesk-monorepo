import { z } from 'zod'
import { paginationQuerySchema, queryBoolean } from '@/utils/pagination.js'
import { problemSchema } from '@/utils/problem.js'

export const catalogErrorSchema = problemSchema

/** Quick registration by a cashier: manager PIN errors. */
export const quickProductErrorSchema = problemSchema.extend({
  code: z.string().optional(),
  /** Only on `approval_required`. */
  reason: z.enum(['quickProduct']).optional(),
  /** Only on `approval_rate_limited`. */
  retryAfterSeconds: z.number().int().optional(),
})

const uuid = z.string().uuid()
const productUnitSchema = z.enum(['UNIT', 'KG'])

// ── Categories ──────────────────────────────────────────────────────────────

export const categorySchema = z.object({
  id: uuid,
  name: z.string(),
  parentId: uuid.nullable(),
  sortOrder: z.number().int(),
})

export const categoryParamsSchema = z.object({ categoryId: uuid })

export const createCategoryBodySchema = z.object({
  name: z.string().trim().min(1).max(100),
  parentId: uuid.nullable().optional(),
  sortOrder: z.number().int().min(0).max(100000).optional(),
})

export const updateCategoryBodySchema = createCategoryBodySchema.partial()

export const listCategoriesResponseSchema = z.object({
  items: z.array(categorySchema),
})

export const deleteResponseSchema = z.object({ deleted: z.boolean() })

// ── Variants and products ───────────────────────────────────────────────────

const attributesSchema = z.record(
  z.string().min(1).max(50),
  z.string().max(100),
)

export const barcodeSchema = z.object({ id: uuid, code: z.string() })

/** Variant as a cashier sees it: no cost. Quantities in thousandths, prices in cents. */
export const variantPublicSchema = z.object({
  id: uuid,
  productId: uuid,
  sku: z.string(),
  name: z.string(),
  attributes: attributesSchema.nullable(),
  priceCents: z.number().int(),
  minStockMilli: z.number().int(),
  quantityMilli: z.number().int(),
  /** Stock never counted (quick registration): sell without a stock limit. */
  stockPending: z.boolean(),
  imageKey: z.string().nullable(),
  imageUrl: z.string().nullable(),
  isActive: z.boolean(),
  archivedAt: z.string().nullable(),
  barcodes: z.array(barcodeSchema),
})

/** Variant for owner/manager: adds the cost. */
export const variantSchema = variantPublicSchema.extend({
  costCents: z.number().int(),
})

const productPublicBase = z.object({
  id: uuid,
  name: z.string(),
  description: z.string().nullable(),
  categoryId: uuid.nullable(),
  unit: productUnitSchema,
  imageKey: z.string().nullable(),
  imageUrl: z.string().nullable(),
  isActive: z.boolean(),
  archivedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const productPublicSchema = productPublicBase.extend({
  variants: z.array(variantPublicSchema),
})

export const productSchema = productPublicBase.extend({
  supplierId: uuid.nullable(),
  variants: z.array(variantSchema),
})

/** A product response is the full schema for owner/manager, the public one for cashiers. */
export const productResponseSchema = z.union([
  productSchema,
  productPublicSchema,
])

/** Quantities and balances are int4 in the database. */
const milli = z.number().int().min(0).max(2_147_483_647)

const priceCents = z.number().int().min(0).max(100_000_000)

const variantFields = {
  sku: z.string().trim().min(1).max(64),
  name: z.string().trim().max(100).optional(),
  attributes: attributesSchema.nullable().optional(),
  priceCents,
  costCents: priceCents.optional(),
  minStockMilli: milli.optional(),
}

const barcodeCode = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9._\-/]+$/, 'letters, digits and . _ - / only')

export const createVariantBodySchema = z.object({
  ...variantFields,
  barcodes: z.array(barcodeCode).max(10).optional(),
  /** Opening balance, recorded as an OPENING movement. */
  openingStockMilli: milli.optional(),
})

export const updateVariantBodySchema = z.object({
  sku: variantFields.sku.optional(),
  name: variantFields.name,
  attributes: variantFields.attributes,
  priceCents: priceCents.optional(),
  costCents: variantFields.costCents,
  minStockMilli: variantFields.minStockMilli,
})

export const createProductBodySchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).nullable().optional(),
  categoryId: uuid.nullable().optional(),
  supplierId: uuid.nullable().optional(),
  unit: productUnitSchema.default('UNIT'),
  /** At least one. A product without size/colour has a single variant with an empty name. */
  variants: z.array(createVariantBodySchema).min(1).max(100),
})

/**
 * Register-side shortcut for a barcode nobody knows yet: name, price and code
 * are enough. SKU is derived from the code; cost and stock start at zero.
 */
export const quickProductBodySchema = z.object({
  name: z.string().trim().min(1).max(200),
  /** A product registered at the counter is sold at once: never for free. */
  priceCents: priceCents.min(1),
  barcode: barcodeCode,
  unit: productUnitSchema.default('UNIT'),
  /**
   * Manager PIN. A cashier may register a product only with it (403
   * `approval_required`, reason `quickProduct`); owner and manager need none.
   */
  approval: z
    .object({ pin: z.string().regex(/^\d{4,8}$/, '4 to 8 digits') })
    .optional(),
})

/** `unit` cannot change after creation: it would reinterpret every stored quantity. */
export const updateProductBodySchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(5000).nullable().optional(),
  categoryId: uuid.nullable().optional(),
  supplierId: uuid.nullable().optional(),
})

export const productParamsSchema = z.object({ productId: uuid })
export const variantParamsSchema = z.object({ variantId: uuid })
export const barcodeParamsSchema = z.object({ barcodeId: uuid })
export const barcodeCodeParamsSchema = z.object({
  code: z.string().min(1).max(64),
})

export const addBarcodeBodySchema = z.object({ code: barcodeCode })

export const listProductsQuerySchema = paginationQuerySchema.extend({
  /** Matches name, SKU or an exact barcode: what the cashier types or scans. */
  q: z.string().trim().min(1).max(100).optional(),
  categoryId: uuid.optional(),
  supplierId: uuid.optional(),
  includeArchived: queryBoolean.optional(),
  /**
   * By active variants: `out` has a sold out one, `low` has one at or below
   * the minimum (and still in stock), `ok` has neither.
   */
  stockState: z.enum(['ok', 'low', 'out']).optional(),
})

const page = <T extends z.ZodTypeAny>(item: T) =>
  z.object({
    items: z.array(item),
    total: z.number().int(),
    page: z.number().int(),
    pageSize: z.number().int(),
  })

export const listProductsResponseSchema = z.union([
  page(productSchema),
  page(productPublicSchema),
])

// ── Barcode lookup ──────────────────────────────────────────────────────────

const lookupBase = z.object({
  barcode: z.string(),
  variantId: uuid,
  productId: uuid,
  productName: z.string(),
  categoryId: uuid.nullable(),
  unit: productUnitSchema,
  sku: z.string(),
  variantName: z.string(),
  attributes: attributesSchema.nullable(),
  priceCents: z.number().int(),
  quantityMilli: z.number().int(),
  /** Stock never counted (quick registration): sell without a stock limit. */
  stockPending: z.boolean(),
})

export const variantLookupPublicSchema = lookupBase
export const variantLookupSchema = lookupBase.extend({
  costCents: z.number().int(),
})
export const variantLookupResponseSchema = z.union([
  variantLookupSchema,
  variantLookupPublicSchema,
])

// ── Images ──────────────────────────────────────────────────────────────────

export const productImageUploadBodySchema = z.object({
  /** PNG, JPEG or WebP. The size limit is enforced by the storage policy. */
  contentType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
})

export const productImageUploadResponseSchema = z.object({
  url: z.string(),
  fields: z.record(z.string(), z.string()),
  key: z.string(),
  publicUrl: z.string(),
  maxBytes: z.number().int(),
})

/** `key` from the presign response, or `null` to remove the photo. */
export const setImageBodySchema = z.object({
  key: z.string().min(1).max(300).nullable(),
})
