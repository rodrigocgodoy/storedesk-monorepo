import { lineAmount, roundHalfUp } from '@repo/money/money'
import { type PosProduct, type PosVariant, stockLimit } from './catalog'
import type { PaidItem } from './replay'

export interface CartLine {
  variantId: string
  name: string
  color: string | null
  size: string | null
  variantName: string
  unit: 'UNIT' | 'KG'
  priceCents: number
  stockMilli: number
  /** Never counted on the server: no stock limit. */
  stockPending?: boolean
  quantityMilli: number
  /** Absolute discount on this line, in cents (never above the line amount). */
  discountCents: number
  imageUrl: string | null
  /** Registered on the spot: born with zero stock, so the sale needs no approval. */
  quick?: boolean
}

/** Identifies one sale to the server, so sending it twice never charges twice. */
export interface SaleId {
  clientRequestId: string
  code: string
}

export interface HeldSale {
  draft?: SaleId
  number: number
  lines: CartLine[]
  orderDiscountCents: number
}

export interface CartState {
  lines: CartLine[]
  /** Discount on the whole sale, spread by the server (ADR 0003). */
  orderDiscountCents: number
  held: HeldSale[]
  nextNumber: number
  /** Set on the first payment attempt; kept until the sale is done or cleared. */
  draft?: SaleId
}

export type CartAction =
  | { type: 'add'; line: CartLine }
  | { type: 'step'; variantId: string; direction: 1 | -1 }
  | { type: 'remove'; variantId: string }
  | { type: 'setQuantity'; variantId: string; quantityMilli: number }
  | { type: 'lineDiscount'; variantId: string; cents: number }
  | { type: 'orderDiscount'; cents: number }
  /** New catalog prices after `sale_price_changed`. */
  | { type: 'reprice'; prices: Record<string, number> }
  | { type: 'clear' }
  /** Takes out what an earlier request already sold. */
  | { type: 'removePaid'; items: PaidItem[] }
  | { type: 'draft'; draft: SaleId | undefined }
  | { type: 'hold' }
  | { type: 'resume'; number: number }

export const emptyCart: CartState = {
  lines: [],
  orderDiscountCents: 0,
  held: [],
  nextNumber: 1,
}

/** One unit, or 100 g for products sold by weight. */
export const stepOf = (line: CartLine) => (line.unit === 'KG' ? 100 : 1000)

/**
 * What a cashier types in a quantity field, as thousandths. Whole units for
 * regular products, up to three decimals ("0,35") for weighed ones. Zero,
 * empty and anything else give null: the field reverts instead of guessing.
 */
export function parseQuantity(
  text: string,
  unit: CartLine['unit'],
): number | null {
  const clean = text.trim().replace('.', ',')
  const match = (
    unit === 'KG' ? /^(\d{1,5})(?:,(\d{1,3}))?$/ : /^(\d{1,5})$/
  ).exec(clean)
  if (!match) return null
  const quantityMilli =
    Number(match[1]) * 1000 + Number((match[2] ?? '').padEnd(3, '0') || '0')
  return quantityMilli > 0 ? quantityMilli : null
}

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
    stockPending: variant.stockPending,
    quantityMilli,
    discountCents: 0,
    imageUrl: variant.imageUrl ?? product.imageUrl,
  }
}

/** "Camiseta Preta · M": the product and which variant of it. */
export const lineLabel = (line: CartLine) =>
  [
    line.name,
    [line.color, line.size].filter(Boolean).join(' · ') || line.variantName,
  ]
    .filter(Boolean)
    .join(' ')

const grossCents = (line: CartLine) =>
  lineAmount(line.quantityMilli, line.priceCents)

/** A discount can never exceed what the line costs. */
function clampDiscount(line: CartLine): CartLine {
  const discountCents = Math.min(line.discountCents, grossCents(line))
  return discountCents === line.discountCents
    ? line
    : { ...line, discountCents }
}

function setQuantity(
  state: CartState,
  variantId: string,
  next: (line: CartLine) => number,
): CartState {
  let changed = false
  const lines = state.lines.flatMap(line => {
    if (line.variantId !== variantId) return [line]
    const quantityMilli = Math.min(next(line), stockLimit(line))
    if (quantityMilli === line.quantityMilli) return [line]
    changed = true
    if (quantityMilli <= 0) return []
    const resized = { ...line, quantityMilli }
    return [clampDiscount(resized)]
  })
  if (!changed) return state
  // An emptied cart is a cleared one: the next sale gets its own id.
  const draft = lines.length > 0 ? state.draft : undefined
  return { ...state, lines, draft }
}

/**
 * Discounts went with the paid sale, so what is left starts without the order
 * discount and without the discount of any line that was partly paid.
 */
function removePaid(state: CartState, items: PaidItem[]): CartState {
  const paid = new Map<string, number>()
  for (const item of items) {
    if (!item.variantId) continue
    paid.set(
      item.variantId,
      (paid.get(item.variantId) ?? 0) + item.quantityMilli,
    )
  }
  const lines = state.lines.flatMap(line => {
    const sold = paid.get(line.variantId)
    if (!sold) return [line]
    const quantityMilli = line.quantityMilli - sold
    return quantityMilli > 0
      ? [{ ...line, quantityMilli, discountCents: 0 }]
      : []
  })
  return { ...state, lines, orderDiscountCents: 0, draft: undefined }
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
      const quantityMilli = Math.min(line.quantityMilli, stockLimit(line))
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
    case 'setQuantity':
      return setQuantity(state, action.variantId, () => action.quantityMilli)
    case 'lineDiscount': {
      let changed = false
      const lines = state.lines.map(line => {
        if (line.variantId !== action.variantId) return line
        const next = clampDiscount({
          ...line,
          discountCents: Math.max(0, action.cents),
        })
        if (next.discountCents === line.discountCents) return line
        changed = true
        return next
      })
      return changed ? { ...state, lines } : state
    }
    case 'orderDiscount': {
      const cents = Math.min(Math.max(0, action.cents), totalCents(state.lines))
      return cents === state.orderDiscountCents
        ? state
        : { ...state, orderDiscountCents: cents }
    }
    case 'reprice': {
      let changed = false
      const lines = state.lines.map(line => {
        const price = action.prices[line.variantId]
        if (price === undefined || price === line.priceCents) return line
        changed = true
        return clampDiscount({ ...line, priceCents: price })
      })
      return changed ? { ...state, lines } : state
    }
    case 'clear':
      return state.lines.length === 0 &&
        state.orderDiscountCents === 0 &&
        !state.draft
        ? state
        : { ...state, lines: [], orderDiscountCents: 0, draft: undefined }
    case 'removePaid':
      return removePaid(state, action.items)
    case 'draft':
      return { ...state, draft: action.draft }
    case 'hold': {
      if (state.lines.length === 0) return state
      return {
        lines: [],
        orderDiscountCents: 0,
        held: [
          ...state.held,
          {
            number: state.nextNumber,
            lines: state.lines,
            orderDiscountCents: state.orderDiscountCents,
            draft: state.draft,
          },
        ],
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
        orderDiscountCents: sale.orderDiscountCents,
        draft: sale.draft,
        held: parked.held.filter(item => item.number !== action.number),
      }
    }
  }
}

/** Line amount after its own discount. */
export function lineTotalCents(line: CartLine): number {
  return Math.max(0, grossCents(line) - line.discountCents)
}

/** Sum of the lines after line discounts, before the sale discount. */
export function totalCents(lines: CartLine[]): number {
  return lines.reduce((total, line) => total + lineTotalCents(line), 0)
}

export interface SaleTotals {
  /** Quantity times price, before any discount. */
  grossCents: number
  itemDiscountCents: number
  orderDiscountCents: number
  /** What the customer pays. */
  totalCents: number
}

export function saleTotals(
  lines: CartLine[],
  orderDiscountCents: number,
): SaleTotals {
  const gross = lines.reduce((sum, line) => sum + grossCents(line), 0)
  const afterLines = totalCents(lines)
  const order = Math.min(orderDiscountCents, afterLines)
  return {
    grossCents: gross,
    itemDiscountCents: gross - afterLines,
    orderDiscountCents: order,
    totalCents: afterLines - order,
  }
}

/** A percentage of an amount, rounded half up to the cent. */
export function percentOf(cents: number, percent: number): number {
  return roundHalfUp(cents * Math.round(percent * 100), 10_000)
}

/** Units count one by one; a weighed line counts as one item. */
export function itemCount(lines: CartLine[]): number {
  return lines.reduce(
    (count, line) =>
      count + (line.unit === 'KG' ? 1 : line.quantityMilli / 1000),
    0,
  )
}
