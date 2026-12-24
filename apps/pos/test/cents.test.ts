import { describe, expect, it } from 'vitest'
import { parseApiError } from '@/lib/api-error'
import { parseMoney, popDigit, pushDigits } from '@/lib/cents'
import { resolveEntry } from '@/lib/search'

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

describe('resolveEntry', () => {
  const variant = (
    id: string,
    sku: string | null,
    barcodes: string[] = [],
  ) => ({
    id,
    name: id,
    sku,
    color: null,
    size: null,
    priceCents: 1000,
    stockMilli: 5000,
    imageUrl: null,
    barcodes,
  })
  const shirt = {
    id: 'p1',
    name: 'Camiseta',
    categoryId: null,
    unit: 'UNIT' as const,
    imageUrl: null,
    variants: [
      variant('v1', 'CAM-P', ['7891000100103']),
      variant('v2', 'CAM-M'),
    ],
  }
  const pants = {
    ...shirt,
    id: 'p2',
    name: 'Calça',
    variants: [variant('v3', 'CAL-1')],
  }

  it('sends barcodes, SKUs and names to the right place', () => {
    const all = [shirt, pants]
    expect(resolveEntry(all, '7891000100103', all)).toEqual({
      kind: 'barcode',
      code: '7891000100103',
    })
    expect(resolveEntry(all, '123456789', all)).toEqual({
      kind: 'barcode',
      code: '123456789',
    })
    expect(resolveEntry(all, 'cam-m', all)).toMatchObject({
      kind: 'variant',
      variant: { id: 'v2' },
    })
    expect(resolveEntry(all, 'calça', [pants])).toMatchObject({
      kind: 'product',
      product: { id: 'p2' },
    })
    expect(resolveEntry(all, 'ca', all)).toEqual({ kind: 'none' })
    expect(resolveEntry(all, '  ', all)).toEqual({ kind: 'none' })
  })
})
