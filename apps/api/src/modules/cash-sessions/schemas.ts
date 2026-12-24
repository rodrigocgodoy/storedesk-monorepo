import { z } from 'zod'
import { paginationQuerySchema } from '@/utils/pagination.js'
import { problemSchema } from '@/utils/problem.js'

const uuid = z.string().uuid()
/** Cash amounts: up to R$ 1 million per entry keeps every sum inside int4. */
const cents = z.number().int().min(0).max(100_000_000)

export const cashErrorSchema = problemSchema.extend({
  code: z.string().optional(),
  cashSessionId: uuid.optional(),
  /** Only on `approval_required`. */
  reason: z.enum(['withdrawal']).optional(),
  /** Only on `approval_rate_limited`. */
  retryAfterSeconds: z.number().int().optional(),
  /** Only on `cash_register_busy`: who opened the register, and when. */
  holder: z
    .object({
      name: z.string(),
      openedAt: z.string(),
      registerCode: z.string(),
    })
    .optional(),
})

// ── Registers ───────────────────────────────────────────────────────────────

export const registerSchema = z.object({
  id: uuid,
  name: z.string(),
  code: z.string(),
  isActive: z.boolean(),
})
export const createRegisterBodySchema = z.object({
  name: z.string().trim().min(1).max(60),
  /** Short code that prefixes sale codes, e.g. "C1" (ADR 0004). */
  code: z
    .string()
    .trim()
    .min(1)
    .max(8)
    .regex(/^[A-Za-z0-9]+$/, 'letters and digits only')
    .transform(v => v.toUpperCase()),
})
export const updateRegisterBodySchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  isActive: z.boolean().optional(),
})
export const registerParamsSchema = z.object({ registerId: uuid })
export const listRegistersResponseSchema = z.object({
  items: z.array(registerSchema),
})

// ── Sessions ────────────────────────────────────────────────────────────────

export const sessionParamsSchema = z.object({ sessionId: uuid })

export const openSessionBodySchema = z.object({
  /** Omit to use the store's first active register (created on first use). */
  registerId: uuid.optional(),
  openingFloatCents: cents,
})

export const addMovementBodySchema = z.object({
  /** Sangria (cash taken out) or suprimento (cash put in). */
  type: z.enum(['WITHDRAWAL', 'SUPPLY']),
  amountCents: cents.min(1),
  reason: z.string().trim().min(1).max(200),
  /** Idempotency key generated on the device (UUID v7). */
  clientRequestId: uuid.optional(),
  /**
   * Manager PIN. Only needed by a cashier after 3 refused withdrawals in the
   * session (403 `approval_required`, reason `withdrawal`).
   */
  approval: z
    .object({ pin: z.string().regex(/^\d{4,8}$/, '4 to 8 digits') })
    .optional(),
})

/** Count per note or coin: face value in cents → how many (e.g. "10000": 2). */
const countBreakdownSchema = z.record(
  z.string().regex(/^\d{1,6}$/),
  z.number().int().min(0).max(100_000),
)

export const closeSessionBodySchema = z.object({
  /** What the operator counted. Typed BEFORE seeing the expected amount. */
  countedCents: cents,
  countBreakdown: countBreakdownSchema.optional(),
  notes: z.string().trim().max(500).optional(),
})

export const listSessionsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['OPEN', 'CLOSED']).optional(),
  operatorId: uuid.optional(),
  registerId: uuid.optional(),
  /** Inclusive lower bound on the opening time. */
  from: z.string().datetime().optional(),
  /** Exclusive upper bound on the opening time. */
  to: z.string().datetime().optional(),
  /** Only sessions whose count did not match. */
  onlyDifferences: z.enum(['true', 'false']).optional(),
})

const userRef = z.object({ id: uuid, name: z.string() })

/** What the operator sees: no expected amount, no difference. */
export const operatorSessionSchema = z.object({
  id: uuid,
  registerId: uuid,
  registerCode: z.string(),
  registerName: z.string(),
  status: z.enum(['OPEN', 'CLOSED']),
  openedAt: z.string(),
  closedAt: z.string().nullable(),
  openingFloatCents: z.number().int(),
})

/** Owner and manager: the same plus the frozen (or live) expected amount and difference. */
export const reviewSessionSchema = operatorSessionSchema.extend({
  openedBy: userRef,
  closedBy: userRef.nullable(),
  countedCents: z.number().int().nullable(),
  expectedCents: z.number().int().nullable(),
  /** counted − expected; negative = cash missing. */
  differenceCents: z.number().int().nullable(),
  countBreakdown: z.record(z.string(), z.number()).nullable(),
  closingNotes: z.string().nullable(),
  /** Sales of the session minus their recorded cost. Never sent to cashiers. */
  grossProfitCents: z.number().int(),
})

/** Close and open answer with whichever shape the caller may see. */
export const sessionViewSchema = z.union([
  reviewSessionSchema,
  operatorSessionSchema,
])

export const listSessionsResponseSchema = z.object({
  items: z.array(reviewSessionSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
})

export const movementSchema = z.object({
  id: uuid,
  type: z.enum(['OPENING_FLOAT', 'SALE', 'REFUND', 'WITHDRAWAL', 'SUPPLY']),
  amountCents: z.number().int(),
  reason: z.string().nullable(),
  userId: uuid,
  saleId: uuid.nullable(),
  occurredAt: z.string(),
})

export const sessionDetailSchema = reviewSessionSchema.extend({
  movements: z.array(
    movementSchema.extend({
      /** Who made the movement. */
      userName: z.string(),
    }),
  ),
  /** Sales by payment method (cash, Pix and card), completed sales only. */
  paymentsByMethod: z.array(
    z.object({
      method: z.enum(['CASH', 'PIX', 'DEBIT_CARD', 'CREDIT_CARD']),
      amountCents: z.number().int(),
      count: z.number().int(),
    }),
  ),
  salesCount: z.number().int(),
  cancelledSalesCount: z.number().int(),
})

export const movementResponseSchema = z.object({ movement: movementSchema })
