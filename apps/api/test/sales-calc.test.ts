import { describe, expect, it } from 'vitest'
import { calculateSale, cardFeeCents } from '../src/modules/sales/calc.js'

const item = (
  quantityMilli: number,
  unitPriceCents: number,
  discountCents = 0,
) => ({
  quantityMilli,
  unitPriceCents,
  discountCents,
})

describe('calculateSale (ADR 0003)', () => {
  it('rounds a kg line half-up to the cent', () => {
    // 0.347 kg x R$ 39,90 = 1384.53 cents -> 1385
    const r = calculateSale([item(347, 3990)], 0, [
      { method: 'PIX', amountCents: 1385 },
    ])
    expect(r.lines[0]?.amountCents).toBe(1385)
    expect(r.totalCents).toBe(1385)
  })

  it('spreads the sale discount by largest remainder: shares add up exactly', () => {
    // three lines of 333; discount 100 -> 33.33 each -> 34, 33, 33 (first gets the extra cent)
    const r = calculateSale(
      [item(1000, 333), item(1000, 333), item(1000, 333)],
      100,
      [{ method: 'CASH', amountCents: 899 }],
    )
    const shares = r.lines.map(l => l.orderDiscountShareCents)
    expect(shares).toEqual([34, 33, 33])
    expect(shares.reduce((a, b) => a + b, 0)).toBe(100)
    expect(r.totalCents).toBe(999 - 100)
    expect(r.lines.reduce((a, l) => a + l.totalCents, 0)).toBe(r.totalCents)
  })

  it('split payment with change on the cash part only', () => {
    const r = calculateSale([item(2000, 1990)], 0, [
      { method: 'PIX', amountCents: 1000 },
      { method: 'CASH', amountCents: 2980, tenderedCents: 3000 },
    ])
    expect(r.totalCents).toBe(3980)
    expect(r.changeCents).toBe(20)
    expect(r.cashCents).toBe(2980)
  })

  it('refuses payments that miss the total by one cent, either way', () => {
    for (const paid of [3979, 3981]) {
      expect(() =>
        calculateSale([item(2000, 1990)], 0, [
          { method: 'PIX', amountCents: paid },
        ]),
      ).toThrowError(expect.objectContaining({ statusCode: 422 }))
    }
  })

  it('refuses cash tendered below the cash due and tendered on non-cash', () => {
    expect(() =>
      calculateSale([item(1000, 500)], 0, [
        { method: 'CASH', amountCents: 500, tenderedCents: 499 },
      ]),
    ).toThrow()
    expect(() =>
      calculateSale([item(1000, 500)], 0, [
        { method: 'PIX', amountCents: 500, tenderedCents: 600 },
      ]),
    ).toThrow()
  })

  it('flags a discount above 10 % per line or on the whole sale, 10 % itself is fine', () => {
    const pay = (cents: number) => [
      { method: 'PIX' as const, amountCents: cents },
    ]
    expect(
      calculateSale([item(1000, 1000, 100)], 0, pay(900)).discountAboveLimit,
    ).toBe(false)
    expect(
      calculateSale([item(1000, 1000, 101)], 0, pay(899)).discountAboveLimit,
    ).toBe(true)
    expect(
      calculateSale([item(1000, 1000)], 101, pay(899)).discountAboveLimit,
    ).toBe(true)
    // 10 % of the sale in total, but 50 % of one cheap line: still above the limit
    expect(
      calculateSale([item(1000, 100, 50), item(1000, 9900)], 0, pay(9950))
        .discountAboveLimit,
    ).toBe(true)
  })

  it('refuses a discount larger than what it applies to', () => {
    expect(() => calculateSale([item(1000, 100, 101)], 0, [])).toThrow()
    expect(() =>
      calculateSale([item(1000, 100)], 101, [
        { method: 'PIX', amountCents: 1 },
      ]),
    ).toThrow()
  })

  it('a zero total needs no payments', () => {
    expect(calculateSale([item(1000, 100)], 100, []).totalCents).toBe(0)
  })

  it('card fee is half-up on amount x bp / 10000', () => {
    expect(cardFeeCents(10_000, 299)).toBe(299)
    expect(cardFeeCents(1050, 100)).toBe(11) // 10.5 -> 11
    expect(cardFeeCents(1049, 100)).toBe(10)
  })
})
