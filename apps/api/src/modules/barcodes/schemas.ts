import { z } from 'zod'
import { problemSchema } from '@/utils/problem.js'

export const barcodeErrorSchema = problemSchema

/** Digits only: other characters are rejected by the GTIN check anyway. */
export const suggestionParamsSchema = z.object({
  code: z.string().min(1).max(32),
})

export const suggestionResponseSchema = z.object({
  /** The scanned code as sent. */
  code: z.string(),
  name: z.string(),
  brand: z.string().nullable(),
  imageUrl: z.string().nullable(),
  /** Where the data came from, e.g. `openfoodfacts`. */
  source: z.string(),
  /** True when answered from the local cache. */
  cached: z.boolean(),
  /** Licence text to show wherever the data is displayed. */
  attribution: z.string(),
})

export const generateParamsSchema = z.object({ variantId: z.string().uuid() })
