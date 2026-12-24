/** The part of a sale line the return form needs. */
export interface ReturnableItem {
  id: string
  quantityMilli: number
  returnedQuantityMilli: number
  /** What the customer paid for the line, discounts included. */
  totalCents: number
}

export type RefundMethod = 'CASH' | 'PIX' | 'CARD_REVERSAL'

/** How much of a line can still come back. */
export function remainingMilli(item: ReturnableItem): number {
  return Math.max(0, item.quantityMilli - item.returnedQuantityMilli)
}

/**
 * Pro rata of the line total, as the server does it. The server also gives the
 * cents left over to the last unit, so the figure here is an estimate.
 */
export function estimateRefundCents(
  item: ReturnableItem,
  quantityMilli: number,
): number {
  if (quantityMilli <= 0 || item.quantityMilli <= 0) return 0
  return Math.round((item.totalCents * quantityMilli) / item.quantityMilli)
}

/**
 * Cash only leaves a drawer that is open; Pix and card are a manual refund and
 * the server only takes them when the sale was paid that way.
 */
export function refundMethodsFor(
  payments: readonly { method: string }[],
  drawerOpen: boolean,
): RefundMethod[] {
  const methods: RefundMethod[] = []
  if (drawerOpen) methods.push('CASH')
  if (payments.some(payment => payment.method === 'PIX')) methods.push('PIX')
  if (
    payments.some(
      payment =>
        payment.method === 'DEBIT_CARD' || payment.method === 'CREDIT_CARD',
    )
  ) {
    methods.push('CARD_REVERSAL')
  }
  return methods
}

export type ReturnFailure =
  | 'approvalRequired'
  | 'invalidPin'
  | 'rateLimited'
  | 'notFound'
  | 'notCompleted'
  | 'requestIdReused'
  | 'noSession'
  | 'exceedsSold'
  | 'methodNotUsed'
  | 'itemNotFound'
  | 'demoDisabled'
  | 'network'
  | 'generic'

const BY_CODE: Record<string, ReturnFailure> = {
  approval_required: 'approvalRequired',
  approval_invalid_pin: 'invalidPin',
  approval_rate_limited: 'rateLimited',
  return_sale_not_completed: 'notCompleted',
  return_request_id_reused: 'requestIdReused',
  sale_no_session_for_refund: 'noSession',
  return_exceeds_sold: 'exceedsSold',
  return_method_not_used: 'methodNotUsed',
  return_item_not_found: 'itemNotFound',
  demo_action_disabled: 'demoDisabled',
}

/** Sorts a failed return request into one of the cases the screens word. */
export function returnFailure(problem: {
  status: number
  code?: string | null
}): ReturnFailure {
  if ([0, 502, 503, 504].includes(problem.status)) return 'network'
  const known = problem.code ? BY_CODE[problem.code] : undefined
  if (known) return known
  return problem.status === 404 ? 'notFound' : 'generic'
}

/**
 * Reads what someone typed as the quantity to return, in units or kilos, into
 * thousandths. Empty means none; null means it is not a valid amount (a
 * fraction of a unit, a negative number, text).
 */
export function parseReturnQuantity(text: string, unit: string): number | null {
  const clean = text.trim().replace(',', '.')
  if (clean === '') return 0
  if (!/^\d+(\.\d{1,3})?$/.test(clean)) return null
  const milli = Math.round(Number(clean) * 1000)
  if (unit !== 'KG' && milli % 1000 !== 0) return null
  return milli
}
