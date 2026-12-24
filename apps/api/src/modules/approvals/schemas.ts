import { z } from 'zod'
import { problemSchema } from '@/utils/problem.js'

/** Problem body plus the extension members of approval errors. */
export const approvalErrorSchema = problemSchema.extend({
  code: z.string().optional(),
  reason: z
    .enum([
      'discount',
      'stock',
      'cancel',
      'withdrawal',
      'return',
      'quickProduct',
    ])
    .optional(),
  retryAfterSeconds: z.number().int().optional(),
})

export const pinSchema = z.string().regex(/^\d{4,8}$/, '4 to 8 digits')

export const setPinBodySchema = z.object({
  pin: pinSchema,
  /** To change an existing PIN, send this or `password`. */
  currentPin: pinSchema.optional(),
  password: z.string().min(1).max(200).optional(),
})
export const pinStatusSchema = z.object({ isSet: z.boolean() })
export const checkPinBodySchema = z.object({ pin: pinSchema })
export const checkPinResponseSchema = z.object({
  approved: z.literal(true),
  approverName: z.string(),
})
