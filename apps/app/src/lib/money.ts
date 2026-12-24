import { roundHalfUp } from '@repo/money/money'
import { formatCents } from '@repo/ui/lib/money'

export { formatQuantity, lineAmount } from '@repo/money/money'
export { formatCents }

/** Profit per unit. Undefined when the role never received the cost. */
export function margin(priceCents: number, costCents: number | undefined) {
  if (costCents === undefined) return undefined
  const profitCents = priceCents - costCents
  return {
    profitCents,
    percent: priceCents > 0 ? roundHalfUp(profitCents * 100, priceCents) : null,
  }
}

/** "R$ 10,00" or "R$ 10,00 – R$ 12,00" when variants differ. */
export function formatCentsRange(values: number[]): string {
  if (values.length === 0) return '—'
  const min = Math.min(...values)
  const max = Math.max(...values)
  return min === max
    ? formatCents(min)
    : `${formatCents(min)} – ${formatCents(max)}`
}

/** The cost when the API sent one: cashiers get the shape without it. */
export function costOf(entity: object): number | undefined {
  return 'costCents' in entity && typeof entity.costCents === 'number'
    ? entity.costCents
    : undefined
}
