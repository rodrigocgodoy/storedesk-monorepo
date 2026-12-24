import { z } from 'zod'
import { calendarDaySchema } from '@/utils/calendar-day.js'
import { paginationQuerySchema } from '@/utils/pagination.js'
import { problemSchema } from '@/utils/problem.js'
import { daysBetween } from '@/utils/store-time.js'

/** Longest range a report accepts (a year and its comparison). */
const MAX_REPORT_DAYS = 731

export const daySchema = calendarDaySchema.refine(
  day => day >= '2000-01-01' && day <= '2100-12-31',
  'out of range',
)

export const rangeShape = { from: daySchema, to: daySchema }

export const validRange =
  (maxDays: number) => (range: { from: string; to: string }) =>
    range.from <= range.to && daysBetween(range.from, range.to) < maxDays

const rangeError = { message: 'invalid period', path: ['to'] }

export const rangeQuerySchema = z
  .object(rangeShape)
  .refine(validRange(MAX_REPORT_DAYS), rangeError)

export const dashboardQuerySchema = z.object({
  period: z.enum(['today', '7d', 'month']).default('today'),
})

export const topProductsQuerySchema = z
  .object({
    ...rangeShape,
    sortBy: z.enum(['revenue', 'quantity', 'profit']).default('revenue'),
    limit: z.coerce.number().int().min(1).max(100).default(10),
  })
  .refine(validRange(MAX_REPORT_DAYS), rangeError)

export const productProfitQuerySchema = paginationQuerySchema
  .extend({
    ...rangeShape,
    sortBy: z.enum(['revenue', 'quantity', 'profit']).default('profit'),
  })
  .refine(validRange(MAX_REPORT_DAYS), rangeError)

export const lowStockQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
})

export const reportErrorSchema = problemSchema

const int = z.number().int()
const method = z.enum(['CASH', 'PIX', 'DEBIT_CARD', 'CREDIT_CARD'])
const unit = z.enum(['UNIT', 'KG'])

const paymentMethodSchema = z.object({ method, amountCents: int, count: int })

export const productSalesSchema = z.object({
  productId: z.string(),
  productName: z.string(),
  unit,
  quantityMilli: int,
  revenueCents: int,
  cogsCents: int,
  grossProfitCents: int,
  /** Profit over revenue in basis points; null without revenue. */
  marginBps: int.nullable(),
  imageKey: z.string().nullable(),
  imageUrl: z.string().nullable(),
  /** Stock on hand now (thousandths), active variants only. */
  stockQuantityMilli: int,
})

export const lowStockResponseSchema = z.object({
  items: z.array(
    z.object({
      variantId: z.string(),
      productId: z.string(),
      productName: z.string(),
      variantName: z.string(),
      sku: z.string(),
      unit,
      quantityMilli: int,
      minStockMilli: int,
    }),
  ),
  total: int,
})

export const dashboardResponseSchema = z.object({
  period: z.enum(['today', '7d', 'month']),
  from: z.string(),
  to: z.string(),
  /** Net of returns. */
  revenueCents: int,
  /** Money given back in the period, already out of `revenueCents`. */
  returnsCents: int,
  grossProfitCents: int,
  salesCount: int,
  averageTicketCents: int,
  /** Same number of days before `from`, cut at the same time of day. */
  previous: z.object({
    from: z.string(),
    to: z.string(),
    until: z.string(),
    revenueCents: int,
    grossProfitCents: int,
    salesCount: int,
    averageTicketCents: int,
  }),
  salesByHour: z.array(
    z.object({ hour: int, salesCount: int, revenueCents: int }),
  ),
  paymentMethods: z.array(paymentMethodSchema),
  topProducts: z.array(productSalesSchema),
  lowStock: lowStockResponseSchema,
  openCashSessions: z.array(
    z.object({
      id: z.string(),
      registerCode: z.string(),
      registerName: z.string(),
      openedByName: z.string(),
      openedAt: z.string(),
      salesCount: int,
      revenueCents: int,
    }),
  ),
})

export const salesSummaryResponseSchema = z.object({
  from: z.string(),
  to: z.string(),
  salesCount: int,
  /** Net of returns. */
  revenueCents: int,
  /** Money given back in the range, already out of `revenueCents`. */
  returnsCents: int,
  discountCents: int,
  cogsCents: int,
  grossProfitCents: int,
  cardFeeCents: int,
  averageTicketCents: int,
  byDay: z.array(
    z.object({
      date: z.string(),
      salesCount: int,
      revenueCents: int,
      grossProfitCents: int,
    }),
  ),
  paymentMethods: z.array(paymentMethodSchema),
})

export const topProductsResponseSchema = z.object({
  items: z.array(productSalesSchema),
})

export const productProfitResponseSchema = z.object({
  items: z.array(productSalesSchema),
  total: int,
  page: int,
  pageSize: int,
})
