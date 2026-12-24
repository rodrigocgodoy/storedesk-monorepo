import { z } from 'zod'
import { problemSchema } from '@/utils/problem.js'

/**
 * Problem body of the AI routes. `code`, `resource` and `limit` are set by the
 * demo guard (`demo_action_disabled`, `demo_quota_reached`), so the demo UI can
 * tell "turned off in the demo" and "daily demo limit" from a plain refusal.
 */
export const aiErrorSchema = problemSchema.extend({
  code: z.string().optional(),
  resource: z.string().optional(),
  limit: z.number().int().optional(),
})

const uuid = z.string().uuid()

// ── Status ──────────────────────────────────────────────────────────────────

export const aiStatusSchema = z.object({
  /** false = no model key on this server: every AI route answers 503. */
  enabled: z.boolean(),
  models: z.object({
    chat: z.string(),
    extraction: z.string(),
    summary: z.string(),
    restock: z.string(),
  }),
  /** Usage of the current month against the plan quotas. */
  usage: z.array(
    z.object({
      metric: z.enum(['aiChat', 'aiExtraction', 'aiSummary', 'aiRestock']),
      used: z.number().int(),
      limit: z.number().int().nullable(),
    }),
  ),
  /** Spend of the month in millionths of a US dollar, against the cap. */
  spend: z.object({
    usedMicroUsd: z.number().int(),
    limitMicroUsd: z.number().int(),
  }),
  period: z.string(),
})

// ── Ask your store ──────────────────────────────────────────────────────────

export const chatBodySchema = z.object({
  question: z.string().trim().min(1).max(500),
  /** Omit to start a conversation; send it back to continue. */
  conversationId: uuid.optional(),
})

export const chatChartSchema = z.object({
  type: z.enum(['bar', 'line', 'pie']),
  xField: z.string(),
  yField: z.string(),
  data: z.array(z.record(z.string(), z.union([z.string(), z.number()]))),
})

export const chatAnswerResponseSchema = z.object({
  conversationId: uuid,
  status: z.enum([
    'answered',
    'no_data',
    'out_of_scope',
    'needs_clarification',
  ]),
  answer: z.string(),
  chart: chatChartSchema.nullable(),
})

// ── Photo / invoice ─────────────────────────────────────────────────────────

export const extractionBodySchema = z.object({
  /** The photo, base64 encoded (JPEG, PNG or WebP; 10 MB at most). */
  dataBase64: z.string().min(16).max(14_500_000),
})

const draftLineSchema = z.object({
  lineId: z.number().int(),
  name: z.string().nullable(),
  barcode: z.string().nullable(),
  size: z.string().nullable(),
  color: z.string().nullable(),
  unit: z.enum(['UNIT', 'KG']),
  quantityMilli: z.number().int().nullable(),
  unitCostCents: z.number().int().nullable(),
  labelPriceCents: z.number().int().nullable(),
  match: z
    .object({
      variantId: uuid,
      productName: z.string(),
      variantName: z.string(),
    })
    .nullable(),
  needsReview: z.array(z.string()),
})

export const catalogDraftPayloadSchema = z.object({
  documentType: z.enum([
    'product_photo',
    'label',
    'supplier_invoice',
    'unrecognized',
  ]),
  supplierName: z.string().nullable(),
  supplierMatch: z.object({ id: uuid, name: z.string() }).nullable(),
  invoiceNumber: z.string().nullable(),
  invoiceTotalCents: z.number().int().nullable(),
  itemsTotalCents: z.number().int().nullable(),
  totalMatches: z.boolean().nullable(),
  lines: z.array(draftLineSchema),
  warnings: z.array(z.string()),
})

export const restockItemSchema = z.object({
  variantId: uuid,
  productName: z.string(),
  variantName: z.string(),
  supplierId: uuid.nullable(),
  unit: z.enum(['UNIT', 'KG']),
  stockMilli: z.number().int(),
  soldMilli: z.number().int(),
  avgDailyMilli: z.number().int(),
  coverageDays: z.number().nullable(),
  suggestedMilli: z.number().int(),
  urgency: z.enum(['now', 'soon', 'watch']),
  reason: z.string().nullable(),
})

export const restockDraftPayloadSchema = z.object({
  targetDays: z.number().int(),
  windowDays: z.number().int(),
  summary: z.string().nullable(),
  items: z.array(restockItemSchema),
})

export const draftViewSchema = z.object({
  id: uuid,
  kind: z.enum(['CATALOG_EXTRACTION', 'RESTOCK_PLAN']),
  status: z.enum(['PENDING', 'CONFIRMED', 'DISCARDED', 'EXPIRED']),
  expiresAt: z.string(),
  createdAt: z.string(),
  payload: z.union([catalogDraftPayloadSchema, restockDraftPayloadSchema]),
  /** What was saved on confirm (ids of what was created). */
  result: z
    .object({
      purchaseId: uuid.nullable(),
      createdVariantIds: z.array(uuid),
      receivedVariantIds: z.array(uuid),
    })
    .nullable(),
})

export const draftParamsSchema = z.object({ draftId: uuid })

export const confirmBodySchema = z.object({
  supplierId: uuid.nullable().optional(),
  invoiceNumber: z.string().trim().max(60).nullable().optional(),
  lines: z
    .array(
      z.object({
        lineId: z.number().int().min(1),
        /** false = leave this line out. */
        include: z.boolean(),
        /** Existing variant, or null/omitted to create a new product. */
        variantId: uuid.nullable().optional(),
        name: z.string().trim().min(1).max(120).optional(),
        unit: z.enum(['UNIT', 'KG']).optional(),
        barcode: z.string().trim().max(20).nullable().optional(),
        size: z.string().trim().max(20).nullable().optional(),
        color: z.string().trim().max(30).nullable().optional(),
        /** 0 = register the product only, with no stock entry. */
        quantityMilli: z.number().int().min(0).max(1_000_000_000),
        unitCostCents: z.number().int().min(0).max(100_000_000),
        /** Sale price of a NEW product. Never filled by the AI. */
        priceCents: z
          .number()
          .int()
          .min(1)
          .max(100_000_000)
          .nullable()
          .optional(),
      }),
    )
    .min(1)
    .max(100),
})

export const confirmResponseSchema = z.object({
  draftId: uuid,
  status: z.literal('CONFIRMED'),
  purchaseId: uuid.nullable(),
  createdVariantIds: z.array(uuid),
  receivedVariantIds: z.array(uuid),
  /** true when this call only returned the earlier result. */
  alreadyConfirmed: z.boolean(),
})

export const discardResponseSchema = z.object({
  draftId: uuid,
  status: z.literal('DISCARDED'),
})

// ── Closing summary ─────────────────────────────────────────────────────────

export const closingSummaryBodySchema = z.object({ cashSessionId: uuid })

export const closingSummaryContentSchema = z.object({
  headline: z.string().max(300),
  highlights: z.array(z.string().max(300)).max(5),
  anomalies: z.array(z.string().max(300)).max(10),
  runningOut: z.array(z.string().max(200)).max(10),
})

export const closingSummaryResponseSchema = z.object({
  /** "fallback" = fixed text built from the numbers (AI off, over quota or failed). */
  source: z.enum(['ai', 'fallback']),
  summary: closingSummaryContentSchema,
})

export const closingSummarySaveBodySchema = z.object({
  cashSessionId: uuid,
  summary: closingSummaryContentSchema,
})

export const closingSummarySavedSchema = z.object({
  cashSessionId: uuid,
  savedAt: z.string(),
})

// ── Restock ─────────────────────────────────────────────────────────────────

export const restockBodySchema = z.object({
  /** Days of stock the owner wants to have after the purchase. */
  targetDays: z.number().int().min(3).max(60).default(14),
})

export const restockResponseSchema = z.object({
  draftId: uuid,
  source: z.enum(['ai', 'fallback']),
  plan: restockDraftPayloadSchema,
})

// ── Public demo ─────────────────────────────────────────────────────────────

export const demoQuestionSchema = z.object({
  id: z.string(),
  text: z.string(),
  /** false until the cache is filled (see the fill command). */
  cached: z.boolean(),
})

export const demoQuestionsResponseSchema = z.object({
  enabled: z.boolean(),
  questions: z.array(demoQuestionSchema),
  freeQuestionsPerVisitor: z.number().int(),
})

export const demoAskBodySchema = z
  .object({
    /** A suggested question: answered from the cache, no cost. */
    questionId: z.string().min(1).max(40).optional(),
    /** A typed question: uses the model, limited per visitor and per day. */
    question: z.string().trim().min(1).max(300).optional(),
  })
  .refine(b => Boolean(b.questionId) !== Boolean(b.question), {
    message: 'Send either questionId or question',
  })

export const demoAskResponseSchema = z.object({
  source: z.enum(['cache', 'ai']),
  status: z.enum([
    'answered',
    'no_data',
    'out_of_scope',
    'needs_clarification',
  ]),
  answer: z.string(),
  chart: chatChartSchema.nullable(),
  /** Free questions the visitor still has today. */
  freeQuestionsLeft: z.number().int(),
})
