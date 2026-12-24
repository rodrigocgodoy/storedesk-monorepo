import { formatCents, formatQuantity } from '@repo/money/money'
import { describe, expect, it } from 'vitest'
import {
  type CartAction,
  type CartLine,
  cartReducer,
  emptyCart,
  itemCount,
  parseQuantity,
  percentOf,
  saleTotals,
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
  discountCents: 0,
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

  it('does not limit a variant that was never counted', () => {
    const state = run(
      { type: 'add', line: line({ stockMilli: 0, stockPending: true }) },
      { type: 'step', variantId: 'shirt-m', direction: 1 },
    )

    expect(state.lines[0]?.quantityMilli).toBe(2000)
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

describe('discounts and totals', () => {
  it('applies line and sale discounts in cents and never goes below zero', () => {
    let state = run({ type: 'add', line: line({ quantityMilli: 2000 }) })
    state = cartReducer(state, {
      type: 'lineDiscount',
      variantId: 'shirt-m',
      cents: 1000,
    })
    expect(saleTotals(state.lines, 0)).toEqual({
      grossCents: 11980,
      itemDiscountCents: 1000,
      orderDiscountCents: 0,
      totalCents: 10980,
    })
    state = cartReducer(state, { type: 'orderDiscount', cents: 99_999 })
    expect(state.orderDiscountCents).toBe(10980)
    expect(saleTotals(state.lines, state.orderDiscountCents).totalCents).toBe(0)
    state = cartReducer(state, {
      type: 'lineDiscount',
      variantId: 'shirt-m',
      cents: 999_999,
    })
    expect(state.lines[0].discountCents).toBe(11980)
  })

  it('rounds percentages half up to the cent', () => {
    expect(percentOf(1999, 10)).toBe(200)
    expect(percentOf(10, 12.5)).toBe(1)
    expect(percentOf(5990, 10)).toBe(599)
  })

  it('shrinks the discount when the quantity drops and reprices', () => {
    let state = run({ type: 'add', line: line({ quantityMilli: 2000 }) })
    state = cartReducer(state, {
      type: 'lineDiscount',
      variantId: 'shirt-m',
      cents: 10_000,
    })
    state = cartReducer(state, {
      type: 'setQuantity',
      variantId: 'shirt-m',
      quantityMilli: 1000,
    })
    expect(state.lines[0].discountCents).toBe(5990)
    state = cartReducer(state, { type: 'reprice', prices: { 'shirt-m': 3000 } })
    expect(state.lines[0]).toMatchObject({
      priceCents: 3000,
      discountCents: 3000,
    })
    expect(cartReducer(state, { type: 'clear' })).toMatchObject({
      lines: [],
      orderDiscountCents: 0,
    })
  })

  it('keeps the sale discount when a sale is held and resumed', () => {
    let state = run({ type: 'add', line: line() })
    state = cartReducer(state, { type: 'orderDiscount', cents: 500 })
    state = cartReducer(state, { type: 'hold' })
    expect(state.orderDiscountCents).toBe(0)
    state = cartReducer(state, { type: 'resume', number: 1 })
    expect(state.orderDiscountCents).toBe(500)
  })
})

describe('parseQuantity', () => {
  it('reads whole units for regular products', () => {
    expect(parseQuantity('3', 'UNIT')).toBe(3000)
    expect(parseQuantity(' 12 ', 'UNIT')).toBe(12000)
  })
  it('rejects decimals, zero and junk for regular products', () => {
    for (const text of ['2,5', '0', '', 'abc', '-1']) {
      expect(parseQuantity(text, 'UNIT')).toBeNull()
    }
  })
  it('reads up to three decimals for weighed products', () => {
    expect(parseQuantity('0,35', 'KG')).toBe(350)
    expect(parseQuantity('1.5', 'KG')).toBe(1500)
    expect(parseQuantity('2', 'KG')).toBe(2000)
    expect(parseQuantity('0,0005', 'KG')).toBeNull()
    expect(parseQuantity('0,000', 'KG')).toBeNull()
  })
})

describe('taking out what was already paid', () => {
  const line = {
    variantId: 'a',
    name: 'Camiseta',
    color: null,
    size: null,
    variantName: 'M',
    unit: 'UNIT' as const,
    priceCents: 1000,
    stockMilli: 9000,
    quantityMilli: 3000,
    discountCents: 100,
    imageUrl: null,
  }

  it('keeps only what is left, without the discounts already given', () => {
    const state = cartReducer(
      {
        ...emptyCart,
        lines: [line, { ...line, variantId: 'b' }],
        orderDiscountCents: 50,
      },
      {
        type: 'removePaid',
        items: [
          { variantId: 'a', quantityMilli: 1000 },
          { variantId: 'b', quantityMilli: 3000 },
        ],
      },
    )
    expect(state.lines).toEqual([
      { ...line, quantityMilli: 2000, discountCents: 0 },
    ])
    expect(state.orderDiscountCents).toBe(0)
  })
})
