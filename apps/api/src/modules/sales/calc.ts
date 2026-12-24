import {
  allocateLargestRemainder,
  lineAmount,
  roundHalfUp,
} from '@repo/money/money'
import { DomainError } from '@/utils/domain-error.js'

/** A discount above this share of the amount needs a manager (ADR 0010): 10 %. */
export const DISCOUNT_LIMIT_BPS = 1000

/** Largest sale total accepted: well inside int4 so every sum stays exact. */
export const MAX_SALE_CENTS = 2_000_000_000

export type CalcItem = {
  quantityMilli: number
  unitPriceCents: number
  /** Discount typed on the line, in cents. */
  discountCents: number
}

export type CalcPayment = {
  method: 'CASH' | 'PIX' | 'DEBIT_CARD' | 'CREDIT_CARD'
  amountCents: number
  tenderedCents?: number
}

export type CalcLine = {
  amountCents: number
  discountCents: number
  orderDiscountShareCents: number
  totalCents: number
}

export type CalcResult = {
  lines: CalcLine[]
  subtotalCents: number
  itemDiscountCents: number
  orderDiscountCents: number
  totalCents: number
  changeCents: number
  cashCents: number
  /** True when any discount is above the limit (needs approval for a cashier). */
  discountAboveLimit: boolean
}

const unprocessable = (key: string, code: string, data?: object) =>
  new DomainError(422, key, { code, ...data })

/**
 * The whole money maths of a sale in one pure function (ADR 0003), so the POS
 * can show the same numbers to the cent:
 *
 * - line amount = round-half-up(quantityMilli × unitPriceCents / 1000)
 * - the sale discount is spread over the lines by largest remainder, weighted
 *   by each line's amount after its own discount
 * - the payments must add up to the total exactly; change is `tendered − due`
 *   on cash, never rounded.
 */
export function calculateSale(
  items: readonly CalcItem[],
  orderDiscountCents: number,
  payments: readonly CalcPayment[],
): CalcResult {
  const amounts = items.map(i => lineAmount(i.quantityMilli, i.unitPriceCents))
  items.forEach((item, index) => {
    if (item.discountCents > (amounts[index] as number)) {
      throw unprocessable('sale:discountTooHigh', 'sale_discount_too_high')
    }
  })
  // Money columns are int4; refuse before the database does.
  if (sum(amounts) > MAX_SALE_CENTS) {
    throw unprocessable('sale:totalTooLarge', 'sale_total_too_large')
  }
  const nets = items.map(
    (item, index) => (amounts[index] as number) - item.discountCents,
  )
  const subtotalCents = sum(amounts)
  const itemDiscountCents = sum(items.map(i => i.discountCents))
  const netTotal = subtotalCents - itemDiscountCents
  if (orderDiscountCents > netTotal) {
    throw unprocessable('sale:discountTooHigh', 'sale_discount_too_high')
  }
  const shares =
    orderDiscountCents > 0 && netTotal > 0
      ? allocateLargestRemainder(orderDiscountCents, nets)
      : nets.map(() => 0)
  const lines = items.map((item, index) => ({
    amountCents: amounts[index] as number,
    discountCents: item.discountCents,
    orderDiscountShareCents: shares[index] as number,
    totalCents: (nets[index] as number) - (shares[index] as number),
  }))
  const totalCents = netTotal - orderDiscountCents

  let paid = 0
  let changeCents = 0
  let cashCents = 0
  for (const p of payments) {
    paid += p.amountCents
    if (p.method === 'CASH') {
      cashCents += p.amountCents
      const tendered = p.tenderedCents ?? p.amountCents
      if (tendered < p.amountCents) {
        throw unprocessable('sale:tenderedTooLow', 'sale_tendered_too_low')
      }
      changeCents += tendered - p.amountCents
    } else if (p.tenderedCents !== undefined) {
      throw unprocessable('sale:tenderedOnlyCash', 'sale_tendered_only_cash')
    }
  }
  if (paid !== totalCents) {
    throw unprocessable('sale:paymentMismatch', 'sale_payment_mismatch', {
      totalCents,
      paidCents: paid,
    })
  }

  const overLine = lines.some(
    l => l.discountCents * 10_000 > l.amountCents * DISCOUNT_LIMIT_BPS,
  )
  const overSale =
    (itemDiscountCents + orderDiscountCents) * 10_000 >
    subtotalCents * DISCOUNT_LIMIT_BPS
  return {
    lines,
    subtotalCents,
    itemDiscountCents,
    orderDiscountCents,
    totalCents,
    changeCents,
    cashCents,
    discountAboveLimit: overLine || overSale,
  }
}

/** Card fee on a payment, half-up: amount × basis points / 10 000 (ADR 0003). */
export function cardFeeCents(amountCents: number, feeBasisPoints: number) {
  return roundHalfUp(amountCents * feeBasisPoints, 10_000)
}

function sum(values: readonly number[]): number {
  return values.reduce((a, b) => a + b, 0)
}
