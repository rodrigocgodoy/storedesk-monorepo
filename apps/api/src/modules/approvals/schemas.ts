import { z } from 'zod'
import { problemSchema } from '@/utils/problem.js'

/** Problem body plus the extension members of approval errors. */
export const approvalErrorSchema = problemSchema.extend({
  code: z.string().optional(),
  reason: z.enum(['discount', 'stock', 'cancel']).optional(),
  retryAfterSeconds: z.number().int().optional(),
})

export const pinSchema = z.string().regex(/^\d{4,8}$/, '4 to 8 digits')

export const setPinBodySchema = z.object({ pin: pinSchema })
export const pinStatusSchema = z.object({ isSet: z.boolean() })
export const checkPinBodySchema = z.object({ pin: pinSchema })
export const checkPinResponseSchema = z.object({
  approved: z.literal(true),
  approverName: z.string(),
})
