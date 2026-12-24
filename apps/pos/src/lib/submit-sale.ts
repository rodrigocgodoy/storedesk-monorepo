import { createSale } from '@repo/api-client/hooks'
import { type ApiProblem, isUnreachable, parseApiError } from './api-error'
import { type PaidItem, replayDiffers } from './replay'
import type { SaleBody } from './sale'

export interface SavedSale {
  id: string
  code: string
  totalCents: number
  changeCents: number
  hasStockConflict: boolean
  /** True when the server answered with a replay of an earlier request. */
  replayed: boolean
  /** Saved on this device only; it goes to the server when the network is back. */
  queued?: boolean
  /** The replayed sale holds other items than the cart that was just sent. */
  differs?: boolean
  /** What the replayed sale holds, when it differs. */
  items?: PaidItem[]
}

export type SubmitOutcome =
  | { kind: 'ok'; sale: SavedSale }
  /** A manager PIN is needed for this reason; resend the same body with it. */
  | { kind: 'approval'; reason: string | null }
  | { kind: 'invalidPin' }
  | { kind: 'rateLimited'; retryAfterSeconds: number }
  | { kind: 'stock'; variantIds: string[] }
  /** Prices changed on the server: the cart must be updated first. */
  | { kind: 'priceChanged'; prices: Record<string, number> }
  | { kind: 'codeTaken' }
  | { kind: 'sessionClosed' }
  /** 401: the sale is fine, the person has to sign in again. */
  | { kind: 'signedOut' }
  /** No answer: the sale may or may not exist. Retry with the same body. */
  | { kind: 'network' }
  | { kind: 'rejected'; code: string | null; problem: ApiProblem }

/** Maps a failed `POST /sales` to the one thing the screen must do next. */
export function classifySaleError(problem: ApiProblem): SubmitOutcome {
  // A gateway error or a timeout: the server is in trouble, not the sale.
  if (isUnreachable(problem.status)) return { kind: 'network' }
  if (problem.status === 401) return { kind: 'signedOut' }
  switch (problem.code) {
    case 'approval_required':
      return { kind: 'approval', reason: problem.reason }
    case 'approval_invalid_pin':
      return { kind: 'invalidPin' }
    case 'approval_rate_limited':
      return {
        kind: 'rateLimited',
        retryAfterSeconds: problem.retryAfterSeconds ?? 60,
      }
    case 'stock_insufficient':
      return {
        kind: 'stock',
        variantIds: problem.variants.map(item => item.variantId),
      }
    case 'sale_price_changed':
      return {
        kind: 'priceChanged',
        prices: Object.fromEntries(
          problem.variants.flatMap(item =>
            item.currentPriceCents === undefined
              ? []
              : [[item.variantId, item.currentPriceCents] as const],
          ),
        ),
      }
    case 'sale_code_taken':
      return { kind: 'codeTaken' }
    case 'cash_session_closed':
    case 'cash_session_none_open':
      return { kind: 'sessionClosed' }
    default:
      return { kind: 'rejected', code: problem.code, problem }
  }
}

export async function submitSale(body: SaleBody): Promise<SubmitOutcome> {
  try {
    const response = await createSale(body)
    const { data } = response
    return {
      kind: 'ok',
      sale: {
        id: data.id,
        code: data.code,
        totalCents: data.totalCents,
        changeCents: data.changeCents,
        hasStockConflict: data.hasStockConflict,
        replayed: response.status === 200,
        differs: response.status === 200 && replayDiffers(body, data),
        items: response.status === 200 ? data.items : undefined,
      },
    }
  } catch (error) {
    return classifySaleError(parseApiError(error))
  }
}
