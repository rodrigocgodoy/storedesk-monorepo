import { z } from 'zod'
import { daySchema, rangeShape, validRange } from '@/modules/reports/schemas.js'
import { paginationQuerySchema } from '@/utils/pagination.js'
import { problemSchema } from '@/utils/problem.js'
import { MAX_SETTLEMENT_DAYS } from './service.js'

const uuid = z.string().uuid()
const int = z.number().int()
/** Up to R$ 10 million per entry: every value and fee stays inside int4. */
const amount = int.min(1).max(1_000_000_000)
const direction = z.enum(['PAYABLE', 'RECEIVABLE'])
const status = z.enum(['OPEN', 'PAID', 'CANCELLED'])
const kind = z.enum(['INCOME', 'EXPENSE'])
const method = z.enum(['CASH', 'PIX', 'DEBIT_CARD', 'CREDIT_CARD'])
const booleanText = z.enum(['true', 'false'])

export const financeErrorSchema = problemSchema

// ── Categories ──────────────────────────────────────────────────────────────

const categoryName = z.string().trim().min(1).max(60)

export const categorySchema = z.object({
  id: uuid,
  name: z.string(),
  kind,
  /** Set on default categories; stable even when renamed. */
  systemKey: z.string().nullable(),
  archived: z.boolean(),
})
export const listCategoriesQuerySchema = z.object({
  kind: kind.optional(),
  includeArchived: booleanText.optional(),
})
export const listCategoriesResponseSchema = z.object({
  items: z.array(categorySchema),
})
export const createCategoryBodySchema = z.object({
  name: categoryName,
  kind,
})
export const updateCategoryBodySchema = z.object({
  name: categoryName.optional(),
  archived: z.boolean().optional(),
})
export const categoryParamsSchema = z.object({ categoryId: uuid })

// ── Entries ─────────────────────────────────────────────────────────────────

const description = z.string().trim().min(1).max(200)
const notes = z.string().trim().max(500)

export const entrySchema = z.object({
  id: uuid,
  direction,
  status,
  description: z.string(),
  categoryId: uuid,
  categoryName: z.string(),
  supplierId: uuid.nullable(),
  supplierName: z.string().nullable(),
  amountCents: int,
  dueDate: z.string(),
  /** Open and due before today (store timezone). */
  overdue: z.boolean(),
  paidAt: z.string().nullable(),
  paidAmountCents: int.nullable(),
  paymentMethod: method.nullable(),
  notes: z.string().nullable(),
  createdAt: z.string(),
  cancelledAt: z.string().nullable(),
})
export const listEntriesQuerySchema = paginationQuerySchema.extend({
  direction: direction.optional(),
  status: status.optional(),
  categoryId: uuid.optional(),
  supplierId: uuid.optional(),
  /** Due period, both days inclusive. */
  dueFrom: daySchema.optional(),
  dueTo: daySchema.optional(),
  overdue: booleanText.optional(),
})
export const listEntriesResponseSchema = z.object({
  items: z.array(entrySchema),
  total: int,
  page: int,
  pageSize: int,
  /** Sum of every entry that matches the filters, not only this page. */
  amountCents: int,
})
export const createEntryBodySchema = z.object({
  direction,
  categoryId: uuid,
  description,
  amountCents: amount,
  dueDate: daySchema,
  supplierId: uuid.nullish(),
  notes: notes.nullish(),
})
export const updateEntryBodySchema = z.object({
  categoryId: uuid.optional(),
  description: description.optional(),
  amountCents: amount.optional(),
  dueDate: daySchema.optional(),
  supplierId: uuid.nullable().optional(),
  notes: notes.nullable().optional(),
})
export const settleEntryBodySchema = z.object({
  /** Defaults to now. */
  paidAt: z.string().datetime({ offset: true }).optional(),
  /** Defaults to the entry amount; differs with interest or discount. */
  paidAmountCents: amount.optional(),
  paymentMethod: method.optional(),
})
export const entryParamsSchema = z.object({ entryId: uuid })

// ── Card fees ───────────────────────────────────────────────────────────────

const installments = int.min(1).max(24)

export const cardFeeRuleSchema = z.object({
  id: uuid,
  method,
  installmentsFrom: int,
  installmentsTo: int,
  /** 1 bp = 0.01 %. */
  feeBasisPoints: int,
  settlementDays: int,
})
export const listCardFeeRulesResponseSchema = z.object({
  items: z.array(cardFeeRuleSchema),
})
export const upsertCardFeeRuleBodySchema = z
  .object({
    method: z.enum(['PIX', 'DEBIT_CARD', 'CREDIT_CARD']),
    installmentsFrom: installments.default(1),
    installmentsTo: installments.default(1),
    feeBasisPoints: int.min(0).max(5000),
    settlementDays: int.min(0).max(MAX_SETTLEMENT_DAYS),
  })
  .refine(rule => rule.installmentsFrom <= rule.installmentsTo, {
    message: 'installmentsTo must not be below installmentsFrom',
    path: ['installmentsTo'],
  })

// ── Cash flow and profit and loss ───────────────────────────────────────────

export const cashFlowQuerySchema = z
  .object(rangeShape)
  .refine(validRange(93), { message: 'invalid period', path: ['to'] })

const flow = {
  forecastInCents: int,
  forecastOutCents: int,
  realizedInCents: int,
  realizedOutCents: int,
}
export const cardFeeRuleParamsSchema = z.object({ ruleId: uuid })

export const cashFlowResponseSchema = z.object({
  from: z.string(),
  to: z.string(),
  /** Realized balance of everything recorded before `from`. */
  openingBalanceCents: int,
  days: z.array(z.object({ date: z.string(), ...flow })),
  totals: z.object(flow),
})

export const profitAndLossQuerySchema = z.object({
  month: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/, 'use YYYY-MM'),
})
export const profitAndLossResponseSchema = z.object({
  month: z.string(),
  /** Net of returns. */
  revenueCents: int,
  /** Money given back in the month, already out of `revenueCents`. */
  returnsCents: int,
  cardFeeCents: int,
  netRevenueCents: int,
  cogsCents: int,
  marginCents: int,
  marginBps: int.nullable(),
  otherIncomeCents: int,
  expensesCents: int,
  expensesByCategory: z.array(
    z.object({ categoryId: uuid, name: z.string(), amountCents: int }),
  ),
  resultCents: int,
})
