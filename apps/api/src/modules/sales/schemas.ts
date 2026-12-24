import { z } from 'zod'
import { pinSchema } from '@/modules/approvals/schemas.js'
import { paginationQuerySchema } from '@/utils/pagination.js'
import { problemSchema } from '@/utils/problem.js'

const uuid = z.string().uuid()
const paymentMethod = z.enum(['CASH', 'PIX', 'DEBIT_CARD', 'CREDIT_CARD'])

export const saleErrorSchema = problemSchema.extend({
  code: z.string().optional(),
  reason: z.enum(['discount', 'stock', 'cancel', 'return']).optional(),
  retryAfterSeconds: z.number().int().optional(),
  totalCents: z.number().int().optional(),
  paidCents: z.number().int().optional(),
  cashSessionId: uuid.optional(),
  /** `return_exceeds_sold`: the line and how much of it can still come back. */
  saleItemId: uuid.optional(),
  remainingMilli: z.number().int().optional(),
  variants: z
    .array(
      z.object({
        variantId: uuid,
        quantityMilli: z.number().int().optional(),
        currentPriceCents: z.number().int().optional(),
      }),
    )
    .optional(),
})

const saleItemInputSchema = z.object({
  variantId: uuid,
  /** Thousandths: 1 unit = 1000, 1 kg = 1000. Up to 1000 units or kg a line. */
  quantityMilli: z.number().int().min(1).max(1_000_000),
  /** What the customer is charged per unit or kg, in cents. */
  unitPriceCents: z.number().int().min(0).max(100_000_000),
  /** Discount on this line, in cents (the POS turns a percent into cents). */
  discountCents: z.number().int().min(0).max(2_000_000_000).default(0),
})

const paymentInputSchema = z.object({
  method: paymentMethod,
  /** Amount applied to the sale total. */
  amountCents: z.number().int().min(1).max(2_000_000_000),
  /** Cash handed over by the customer; omit when exact. CASH only. */
  tenderedCents: z.number().int().min(1).max(2_000_000_000).optional(),
  /** Credit card only. */
  installments: z.number().int().min(1).max(24).default(1),
  /** Terminal authorization code typed by the cashier (no TEF). */
  authorizationCode: z.string().trim().min(1).max(40).optional(),
})

export const createSaleBodySchema = z.object({
  /** UUID generated on the device when the sale is created; makes retries safe. */
  clientRequestId: uuid,
  /** `<register code>-<sequence>` generated on the device, e.g. "C1-000123". */
  code: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[A-Za-z0-9._-]+$/, 'letters, digits and . _ - only'),
  /** `OFFLINE_SYNC` for sales replayed from the offline queue (never refused for stock). */
  origin: z.enum(['ONLINE', 'OFFLINE_SYNC']).default('ONLINE'),
  /** Default: the caller's open session. The offline queue sends it explicitly. */
  cashSessionId: uuid.optional(),
  /** Device time of the sale. Offline sales keep their real time. */
  occurredAt: z.string().datetime().optional(),
  items: z.array(saleItemInputSchema).min(1).max(200),
  /** Discount on the whole sale, in cents. */
  orderDiscountCents: z.number().int().min(0).max(2_000_000_000).default(0),
  /** Split payment; must add up to the total to the cent. Empty only when the total is 0. */
  payments: z.array(paymentInputSchema).max(10),
  /** Sell without stock online ("stock says 0, sell anyway"). Needs a manager. */
  stockOverride: z.boolean().default(false),
  /** Manager PIN for a discount above 10 % or `stockOverride`, when the caller is a cashier. */
  approval: z.object({ pin: pinSchema }).optional(),
})

export const cancelSaleBodySchema = z.object({
  reason: z.string().trim().min(1).max(200),
  /** Manager PIN; required when a cashier cancels. */
  approval: z.object({ pin: pinSchema }).optional(),
})

export const saleParamsSchema = z.object({ saleId: uuid })

const refundMethod = z.enum(['CASH', 'PIX', 'CARD_REVERSAL'])

export const createReturnBodySchema = z.object({
  /** Idempotency key: a retry with the same id returns the stored return. */
  clientRequestId: uuid,
  items: z
    .array(
      z.object({
        saleItemId: uuid,
        /** Thousandths to take back; at most what is left to return. */
        quantityMilli: z.number().int().min(1).max(1_000_000),
        /** false for goods that cannot be sold again (no stock movement). */
        restock: z.boolean().default(true),
      }),
    )
    .min(1)
    .max(100)
    .refine(
      items => new Set(items.map(i => i.saleItemId)).size === items.length,
      'repeated item',
    ),
  /** CASH leaves the drawer; PIX and CARD_REVERSAL are paid back by hand. */
  refundMethod,
  reason: z.string().trim().min(1).max(200),
  /** Manager PIN; required when a cashier makes the return. */
  approval: z.object({ pin: pinSchema }).optional(),
})

export const listSalesQuerySchema = paginationQuerySchema.extend({
  /** Inclusive lower bound on the sale time. */
  from: z.string().datetime().optional(),
  /** Exclusive upper bound on the sale time. */
  to: z.string().datetime().optional(),
  cashSessionId: uuid.optional(),
  /** The register (drawer) where the sale was made, over all its sessions. */
  registerId: uuid.optional(),
  /** Sales with at least one payment of this method (split sales included). */
  paymentMethod: paymentMethod.optional(),
  /** The cashier who made the sale. */
  operatorId: uuid.optional(),
  status: z.enum(['COMPLETED', 'CANCELLED']).optional(),
  /** Only offline sales that took stock below zero (the manager review list). */
  hasStockConflict: z.enum(['true', 'false']).optional(),
  /** Flagged and not reviewed yet (`true`) or the rest. Owner and manager. */
  needsReview: z.enum(['true', 'false']).optional(),
  /** Part of the sale code. */
  q: z.string().trim().min(1).max(40).optional(),
})

export const reviewReasonSchema = z.enum([
  'DISCOUNT_ABOVE_LIMIT',
  'PRICE_MISMATCH',
  'ITEM_UNAVAILABLE',
  'OUTSIDE_SESSION_WINDOW',
  'STOCK_CONFLICT',
])

export const reviewSaleBodySchema = z.object({
  note: z.string().trim().min(1).max(500).optional(),
})

const saleItemSchema = z.object({
  id: uuid,
  variantId: uuid,
  description: z.string(),
  unit: z.enum(['UNIT', 'KG']),
  quantityMilli: z.number().int(),
  unitPriceCents: z.number().int(),
  discountCents: z.number().int(),
  orderDiscountShareCents: z.number().int(),
  totalCents: z.number().int(),
  returnedQuantityMilli: z.number().int(),
  /** Owner and manager only. */
  unitCostCents: z.number().int().optional(),
})

const salePaymentSchema = z.object({
  id: uuid,
  method: paymentMethod,
  amountCents: z.number().int(),
  tenderedCents: z.number().int().nullable(),
  installments: z.number().int(),
  authorizationCode: z.string().nullable(),
  /** Card fee; owner and manager only. */
  feeCents: z.number().int().optional(),
})

export const saleSummarySchema = z.object({
  id: uuid,
  code: z.string(),
  origin: z.enum(['ONLINE', 'OFFLINE_SYNC']),
  status: z.enum(['COMPLETED', 'CANCELLED']),
  cashSessionId: uuid,
  cashierId: uuid,
  cashierName: z.string(),
  /** Code of the register (drawer) where the sale was made. */
  registerCode: z.string(),
  /** Methods used to pay, each once. Empty when the total is 0. */
  paymentMethods: z.array(paymentMethod),
  occurredAt: z.string(),
  createdAt: z.string(),
  subtotalCents: z.number().int(),
  itemDiscountCents: z.number().int(),
  orderDiscountCents: z.number().int(),
  totalCents: z.number().int(),
  changeCents: z.number().int(),
  hasStockConflict: z.boolean(),
  /** Review fields: owner and manager only, absent for a cashier. */
  needsReview: z.boolean().optional(),
  reviewReasons: z.array(reviewReasonSchema).optional(),
  reviewedAt: z.string().nullable().optional(),
  reviewedById: uuid.nullable().optional(),
  reviewedByName: z.string().nullable().optional(),
  reviewNote: z.string().nullable().optional(),
  itemsCount: z.number().int(),
})

export const saleReturnSchema = z.object({
  id: uuid,
  saleId: uuid,
  refundMethod,
  /** Money to give back, the sum of the items. */
  totalCents: z.number().int(),
  reason: z.string(),
  createdById: uuid,
  /** Owner or manager who approved it (themselves or by PIN). */
  approvedById: uuid.nullable(),
  /** Session whose drawer paid the cash refund; null for Pix and card. */
  cashSessionId: uuid.nullable(),
  createdAt: z.string(),
  items: z.array(
    z.object({
      id: uuid,
      saleItemId: uuid,
      quantityMilli: z.number().int(),
      amountCents: z.number().int(),
      restock: z.boolean(),
    }),
  ),
})

export const saleSchema = saleSummarySchema.extend({
  clientRequestId: uuid,
  discountApprovedById: uuid.nullable(),
  stockOverrideById: uuid.nullable(),
  cancelledAt: z.string().nullable(),
  cancelledById: uuid.nullable(),
  /** Owner or manager who approved the cancellation (themselves or by PIN). */
  cancelApprovedById: uuid.nullable(),
  cancelReason: z.string().nullable(),
  items: z.array(saleItemSchema),
  payments: z.array(salePaymentSchema),
  /** Returns of this sale, oldest first. */
  returns: z.array(saleReturnSchema),
})

export const createReturnResponseSchema = saleReturnSchema.extend({
  /** CASH leaves the drawer (REFUND movement); Pix and card are returned by hand. */
  handledBy: z.enum(['CASH_DRAWER', 'MANUAL']),
  sale: saleSchema,
})

/** Cancelling also says what must be paid back and how it was handled. */
export const cancelSaleResponseSchema = saleSchema.extend({
  refunds: z.array(
    z.object({
      method: paymentMethod,
      amountCents: z.number().int(),
      /** CASH leaves the drawer (REFUND movement); Pix and card are returned by hand. */
      handledBy: z.enum(['CASH_DRAWER', 'MANUAL']),
    }),
  ),
})

export const listSalesResponseSchema = z.object({
  items: z.array(saleSummarySchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
})

export const receiptSchema = z.object({
  store: z.object({
    name: z.string(),
    legalName: z.string().nullable(),
    document: z.string().nullable(),
    phone: z.string().nullable(),
    address: z.string().nullable(),
    footer: z.string().nullable(),
  }),
  code: z.string(),
  status: z.enum(['COMPLETED', 'CANCELLED']),
  occurredAt: z.string(),
  registerCode: z.string(),
  cashierName: z.string(),
  items: z.array(
    z.object({
      description: z.string(),
      unit: z.enum(['UNIT', 'KG']),
      quantityMilli: z.number().int(),
      unitPriceCents: z.number().int(),
      discountCents: z.number().int(),
      orderDiscountShareCents: z.number().int(),
      totalCents: z.number().int(),
    }),
  ),
  subtotalCents: z.number().int(),
  itemDiscountCents: z.number().int(),
  orderDiscountCents: z.number().int(),
  totalCents: z.number().int(),
  changeCents: z.number().int(),
  payments: z.array(
    z.object({
      method: paymentMethod,
      amountCents: z.number().int(),
      tenderedCents: z.number().int().nullable(),
      installments: z.number().int(),
    }),
  ),
})
