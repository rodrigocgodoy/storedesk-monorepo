import { suggestBarcode } from '@repo/api-client/hooks'
import type { SuggestBarcode200 } from '@repo/api-client/models'
import { apiProblem } from './api-error'
import { parseBarcodes, type VariantRow } from './variant-grid'

export type Suggestion = SuggestBarcode200

/** Suffix of `form.suggest.errors.*`, one message per outcome. */
export type SuggestionErrorKey =
  | 'invalid'
  | 'notFound'
  | 'rateLimited'
  | 'unavailable'
  | 'failed'

export async function fetchSuggestion(code: string): Promise<Suggestion> {
  const { data } = await suggestBarcode(encodeURIComponent(code))
  return data
}

/** The API answers 400, 404, 429 and 503 with Problem Details; the status says which. */
export function suggestionError(error: unknown): SuggestionErrorKey {
  switch (apiProblem(error).status) {
    case 400:
      return 'invalid'
    case 404:
      return 'notFound'
    case 429:
      return 'rateLimited'
    case 503:
      return 'unavailable'
    default:
      return 'failed'
  }
}

/** The product has no brand field, so the brand goes after the name. */
export function suggestedName({ name, brand }: Suggestion): string {
  const base = name.trim()
  const maker = brand?.trim()
  if (!maker || base.toLowerCase().includes(maker.toLowerCase())) return base
  return `${base} ${maker}`.slice(0, 200)
}

/** First code typed on any variant row: what "fill from barcode" looks up. */
export function firstCode(rows: VariantRow[]): string | undefined {
  for (const row of rows) {
    const [code] = parseBarcodes(row.barcodes)
    if (code) return code
  }
  return undefined
}
