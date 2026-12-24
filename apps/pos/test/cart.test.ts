import { formatCents, formatQuantity } from '@repo/money/money'
import { describe, expect, it } from 'vitest'
import {
  type CartAction,
  type CartLine,
  cartReducer,
  emptyCart,
  itemCount,
  totalCents,
} from '@/lib/cart'

const line = (overrides: Partial<CartLine> = {}): CartLine => ({
  variantId: 'shirt-m',
  name: 'Camiseta',
  color: 'Preta',
  size: 'M',
  variantName: 'M / Preta',
  unit: 'UNIT',
  priceCents: 5990,
  stockMilli: 3000,
  quantityMilli: 1000,
  imageUrl: null,
  ...overrides,
})

const run = (...actions: CartAction[]) => actions.reduce(cartReducer, emptyCart)

describe('cart math', () => {
  it('merges the same variant and totals in integer cents', () => {
    const state = run(
      { type: 'add', line: line() },
      { type: 'add', line: line() },
      { type: 'add', line: line({ variantId: 'jeans', priceCents: 18990 }) },
    )

    expect(state.lines).toHaveLength(2)
    expect(totalCents(state.lines)).toBe(30970)
    expect(itemCount(state.lines)).toBe(3)
  })

  it('never goes above the stock and reports no change at the limit', () => {
    const add: CartAction = { type: 'add', line: line({ stockMilli: 1000 }) }
    const state = run(add)

    expect(cartReducer(state, add)).toBe(state)
  })

  it('does not add a sold out variant', () => {
    expect(run({ type: 'add', line: line({ stockMilli: 0 }) })).toBe(emptyCart)
  })

  it('removes the line when the quantity reaches zero', () => {
    const state = run(
      { type: 'add', line: line() },
      { type: 'step', variantId: 'shirt-m', direction: -1 },
    )

    expect(state.lines).toEqual([])
  })

  it('rounds weighed lines half up and counts them as one item', () => {
    const fabric = line({
      unit: 'KG',
      priceCents: 3990,
      stockMilli: 12500,
      quantityMilli: 350,
    })
    const state = run({ type: 'add', line: fabric })

    // 0.350 kg × R$ 39,90 = 1396.5 cents
    expect(totalCents(state.lines)).toBe(1397)
    expect(itemCount(state.lines)).toBe(1)
  })

  it('holds a sale and swaps it back with the current one', () => {
    const held = run({ type: 'add', line: line() }, { type: 'hold' })
    expect(held.lines).toEqual([])
    expect(held.held).toHaveLength(1)

    const other = cartReducer(held, {
      type: 'add',
      line: line({ variantId: 'jeans' }),
    })
    const resumed = cartReducer(other, { type: 'resume', number: 1 })

    expect(resumed.lines.map(item => item.variantId)).toEqual(['shirt-m'])
    expect(resumed.held.map(sale => sale.number)).toEqual([2])
  })
})

describe('formatting', () => {
  it('formats cents without floats', () => {
    expect(formatCents(123456)).toBe('R$\u00a01.234,56')
    expect(formatCents(5)).toBe('R$\u00a00,05')
    expect(formatCents(-100000000)).toBe('-R$\u00a01.000.000,00')
  })

  it('formats thousandths', () => {
    expect(formatQuantity(3000)).toBe('3')
    expect(formatQuantity(12500)).toBe('12,5')
    expect(formatQuantity(350)).toBe('0,35')
  })
})
