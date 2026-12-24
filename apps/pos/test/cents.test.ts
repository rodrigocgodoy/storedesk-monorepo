import { describe, expect, it } from 'vitest'
import { parseApiError } from '@/lib/api-error'
import { parseMoney, popDigit, pushDigits } from '@/lib/cents'

describe('money typing', () => {
  it('parses what a person types into integer cents', () => {
    expect(parseMoney('12,50')).toBe(1250)
    expect(parseMoney('12')).toBe(1200)
    expect(parseMoney('1.234,5')).toBe(123450)
    expect(parseMoney('0,05')).toBe(5)
    expect(parseMoney('R$ 99.90')).toBe(9990)
    expect(parseMoney('')).toBeNull()
    expect(parseMoney('abc')).toBeNull()
  })

  it('builds keypad amounts from the right', () => {
    expect(pushDigits(pushDigits(pushDigits(0, '1'), '5'), '0')).toBe(150)
    expect(pushDigits(5, '00')).toBe(500)
    expect(popDigit(150)).toBe(15)
    expect(popDigit(0)).toBe(0)
    expect(pushDigits(99_999_999, '1')).toBe(99_999_999)
  })
})

describe('parseApiError', () => {
  it('reads Problem JSON and flags a missing answer as network', () => {
    const problem = parseApiError({
      response: {
        status: 409,
        data: {
          code: 'sale_price_changed',
          variants: [{ variantId: 'v1', currentPriceCents: 1990 }, { nope: 1 }],
        },
      },
    })
    expect(problem).toMatchObject({
      status: 409,
      code: 'sale_price_changed',
      network: false,
      variants: [{ variantId: 'v1', currentPriceCents: 1990 }],
    })
    expect(parseApiError(new Error('Network Error'))).toMatchObject({
      network: true,
      status: 0,
      code: null,
    })
  })
})
