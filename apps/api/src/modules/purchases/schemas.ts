import { z } from 'zod'
import { calendarDaySchema } from '@/utils/calendar-day.js'
import { paginationQuerySchema } from '@/utils/pagination.js'
import { problemSchema } from '@/utils/problem.js'

export const purchaseErrorSchema = problemSchema

const INT4_MAX = 2_147_483_647
const uuid = z.string().uuid()

/** Quantities are integer thousandths (ADR 0003); costs are cents per unit or kg. */
export const purchaseItemInputSchema = z.object({
  variantId: uuid,
  quantityMilli: z.number().int().min(1).max(INT4_MAX),
  /** What one unit (or one kg) cost, in cents. */
  unitCostCents: z.number().int().min(0).max(100_000_000),
})

export const createPurchaseBodySchema = z.object({
  supplierId: uuid.nullable().optional(),
  /** Supplier invoice number, free text. */
  invoiceNumber: z.string().trim().min(1).max(60).nullable().optional(),
  /** When the goods arrived. Default: now. Not more than a day ahead. */
  receivedAt: z.string().datetime().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  items: z.array(purchaseItemInputSchema).min(1).max(200),
  /** Retry key: the same one again returns the first receipt (200), no duplicate. */
  clientRequestId: uuid.optional(),
  /**
   * Creates an account payable for this receipt (category "suppliers").
   * `amountCents` defaults to the purchase total (freight or an invoice that
   * differs from the items can be sent here).
   */
  payable: z
    .object({
      dueDate: calendarDaySchema,
      amountCents: z.number().int().min(1).max(INT4_MAX).optional(),
    })
    .optional(),
})

export const purchaseParamsSchema = z.object({ purchaseId: uuid })

export const listPurchasesQuerySchema = paginationQuerySchema.extend({
  supplierId: uuid.optional(),
  /** Inclusive lower bound on the received date. */
  from: z.string().datetime().optional(),
  /** Exclusive upper bound on the received date. */
  to: z.string().datetime().optional(),
})

const purchaseBase = z.object({
  id: uuid,
  status: z.enum(['DRAFT', 'ORDERED', 'RECEIVED', 'CANCELLED']),
  supplierId: uuid.nullable(),
  supplierName: z.string().nullable(),
  /** Name of the member who registered the receipt. */
  receivedByName: z.string().nullable(),
  invoiceNumber: z.string().nullable(),
  notes: z.string().nullable(),
  receivedAt: z.string().nullable(),
  totalCents: z.number().int(),
  itemsCount: z.number().int(),
  createdAt: z.string(),
})

export const purchaseSummarySchema = purchaseBase

export const purchaseItemSchema = z.object({
  id: uuid,
  variantId: uuid,
  productId: uuid,
  productName: z.string(),
  sku: z.string(),
  variantName: z.string(),
  quantityMilli: z.number().int(),
  unitCostCents: z.number().int(),
  totalCents: z.number().int(),
})

export const purchaseSchema = purchaseBase.extend({
  items: z.array(purchaseItemSchema),
})

/** The create response also says how each variant's average cost moved. */
export const createPurchaseResponseSchema = purchaseSchema.extend({
  /** The account payable created with the receipt, if one was asked for. */
  payable: z
    .object({
      id: uuid,
      dueDate: z.string(),
      amountCents: z.number().int(),
    })
    .nullable(),
  costChanges: z.array(
    z.object({
      variantId: uuid,
      fromCents: z.number().int(),
      toCents: z.number().int(),
    }),
  ),
})

export const listPurchasesResponseSchema = z.object({
  items: z.array(purchaseSummarySchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
})
