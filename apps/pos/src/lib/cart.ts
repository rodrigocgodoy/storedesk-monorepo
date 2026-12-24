import { lineAmount } from '@repo/money/money'
import type { PosProduct, PosVariant } from './catalog'

export interface CartLine {
  variantId: string
  name: string
  color: string | null
  size: string | null
  variantName: string
  unit: 'UNIT' | 'KG'
  priceCents: number
  stockMilli: number
  quantityMilli: number
  imageUrl: string | null
}

export interface HeldSale {
  number: number
  lines: CartLine[]
}

export interface CartState {
  lines: CartLine[]
  held: HeldSale[]
  nextNumber: number
}

export type CartAction =
  | { type: 'add'; line: CartLine }
  | { type: 'step'; variantId: string; direction: 1 | -1 }
  | { type: 'remove'; variantId: string }
  | { type: 'hold' }
  | { type: 'resume'; number: number }

export const emptyCart: CartState = { lines: [], held: [], nextNumber: 1 }

/** One unit, or 100 g for products sold by weight. */
export const stepOf = (line: CartLine) => (line.unit === 'KG' ? 100 : 1000)

export function toCartLine(
  product: PosProduct,
  variant: PosVariant,
  quantityMilli = 1000,
): CartLine {
  return {
    variantId: variant.id,
    name: product.name,
    color: variant.color,
    size: variant.size,
    variantName: variant.name,
    unit: product.unit,
    priceCents: variant.priceCents,
    stockMilli: variant.stockMilli,
    quantityMilli,
    imageUrl: variant.imageUrl ?? product.imageUrl,
  }
}

function setQuantity(
  state: CartState,
  variantId: string,
  next: (line: CartLine) => number,
): CartState {
  let changed = false
  const lines = state.lines.flatMap(line => {
    if (line.variantId !== variantId) return [line]
    const quantityMilli = Math.min(next(line), line.stockMilli)
    if (quantityMilli === line.quantityMilli) return [line]
    changed = true
    return quantityMilli > 0 ? [{ ...line, quantityMilli }] : []
  })
  return changed ? { ...state, lines } : state
}

/** Returns the same state object when an action has no effect. */
export function cartReducer(state: CartState, action: CartAction): CartState {
  switch (action.type) {
    case 'add': {
      const { line } = action
      if (state.lines.some(item => item.variantId === line.variantId)) {
        return setQuantity(
          state,
          line.variantId,
          item => item.quantityMilli + line.quantityMilli,
        )
      }
      const quantityMilli = Math.min(line.quantityMilli, line.stockMilli)
      if (quantityMilli <= 0) return state
      return { ...state, lines: [...state.lines, { ...line, quantityMilli }] }
    }
    case 'step':
      return setQuantity(
        state,
        action.variantId,
        line => line.quantityMilli + action.direction * stepOf(line),
      )
    case 'remove':
      return setQuantity(state, action.variantId, () => 0)
    case 'hold': {
      if (state.lines.length === 0) return state
      return {
        lines: [],
        held: [...state.held, { number: state.nextNumber, lines: state.lines }],
        nextNumber: state.nextNumber + 1,
      }
    }
    case 'resume': {
      const sale = state.held.find(item => item.number === action.number)
      if (!sale) return state
      const parked = cartReducer(state, { type: 'hold' })
      return {
        ...parked,
        lines: sale.lines,
        held: parked.held.filter(item => item.number !== action.number),
      }
    }
  }
}

export function lineTotalCents(line: CartLine): number {
  return lineAmount(line.quantityMilli, line.priceCents)
}

export function totalCents(lines: CartLine[]): number {
  return lines.reduce((total, line) => total + lineTotalCents(line), 0)
}

/** Units count one by one; a weighed line counts as one item. */
export function itemCount(lines: CartLine[]): number {
  return lines.reduce(
    (count, line) =>
      count + (line.unit === 'KG' ? 1 : line.quantityMilli / 1000),
    0,
  )
}
