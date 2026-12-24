export type StockState = 'ok' | 'low' | 'out'

/** Same rule as the API `stockState` filter. */
export function stockState(
  variants: { quantityMilli: number; minStockMilli: number }[],
): StockState {
  if (variants.some(v => v.quantityMilli <= 0)) return 'out'
  if (variants.some(v => v.quantityMilli <= v.minStockMilli)) return 'low'
  return 'ok'
}
