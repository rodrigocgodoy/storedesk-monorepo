/**
 * Money and quantity math shared by the API and the POS (ADR 0003).
 *
 * - Money is an integer number of cents (`*Cents`).
 * - Quantity is an integer number of thousandths (`*Milli`): 1 unit = 1000,
 *   1 kg = 1000 (so 1 milli = 1 g).
 * All helpers work on integers and never use floating point for money.
 */

/** Divides `numerator / denominator` rounding half away from zero (half-up for positives). */
export function roundHalfUp(numerator: number, denominator: number): number {
  if (!Number.isInteger(numerator) || !Number.isInteger(denominator)) {
    throw new RangeError('roundHalfUp expects integers')
  }
  if (denominator === 0) throw new RangeError('roundHalfUp: division by zero')
  const sign = numerator < 0 !== denominator < 0 ? -1 : 1
  const n = Math.abs(numerator)
  const d = Math.abs(denominator)
  const quotient = Math.floor(n / d)
  const remainder = n - quotient * d
  const rounded = remainder * 2 >= d ? quotient + 1 : quotient
  return rounded === 0 ? 0 : sign * rounded
}

/** Line amount in cents: round(quantityMilli × unitPriceCents / 1000), half-up. */
export function lineAmount(
  quantityMilli: number,
  unitPriceCents: number,
): number {
  return roundHalfUp(quantityMilli * unitPriceCents, 1000)
}

/**
 * Splits `totalCents` across `weights` proportionally using the largest
 * remainder method, so the parts always add up to the total exactly.
 * Ties go to the earliest index. Weights must be non-negative integers.
 */
export function allocateLargestRemainder(
  totalCents: number,
  weights: readonly number[],
): number[] {
  if (!Number.isInteger(totalCents)) {
    throw new RangeError('allocateLargestRemainder expects an integer total')
  }
  if (weights.length === 0) return []
  if (weights.some(w => !Number.isInteger(w) || w < 0)) {
    throw new RangeError('weights must be non-negative integers')
  }
  const weightSum = weights.reduce((a, b) => a + b, 0)
  if (weightSum === 0) throw new RangeError('weights must not all be zero')

  const sign = totalCents < 0 ? -1 : 1
  const abs = Math.abs(totalCents)
  const parts = weights.map(w => Math.floor((abs * w) / weightSum))
  const remainders = weights.map((w, i) => ({
    index: i,
    rest: abs * w - (parts[i] as number) * weightSum,
  }))
  let left = abs - parts.reduce((a, b) => a + b, 0)
  remainders.sort((a, b) => b.rest - a.rest || a.index - b.index)
  for (const r of remainders) {
    if (left === 0) break
    parts[r.index] = (parts[r.index] as number) + 1
    left -= 1
  }
  return parts.map(p => (p === 0 ? 0 : sign * p))
}

/** Formats integer cents as Brazilian reais, e.g. 123456 → "R$ 1.234,56". */
export function formatCents(cents: number): string {
  if (!Number.isInteger(cents)) {
    throw new RangeError('formatCents expects an integer')
  }
  const abs = Math.abs(cents)
  const fraction = abs % 100
  const reais = groupThousands((abs - fraction) / 100)
  const sign = cents < 0 ? '-' : ''
  return `${sign}R$\u00a0${reais},${String(fraction).padStart(2, '0')}`
}

/** Formats thousandths with a decimal comma and no trailing zeros: 12500 → "12,5". */
export function formatQuantity(quantityMilli: number): string {
  if (!Number.isInteger(quantityMilli)) {
    throw new RangeError('formatQuantity expects an integer')
  }
  const abs = Math.abs(quantityMilli)
  const rest = abs % 1000
  const whole = groupThousands((abs - rest) / 1000)
  const decimals = String(rest).padStart(3, '0').replace(/0+$/, '')
  const sign = quantityMilli < 0 ? '-' : ''
  return `${sign}${whole}${decimals ? `,${decimals}` : ''}`
}

function groupThousands(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}
