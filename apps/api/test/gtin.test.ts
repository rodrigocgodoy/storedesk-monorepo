import { describe, expect, it } from 'vitest'
import {
  buildInternalEan13,
  checkDigit,
  isRestrictedCirculation,
  isValidGtin,
  toGtin14,
  toProviderCode,
} from '../src/modules/barcodes/gtin.js'

describe('GTIN', () => {
  it('accepts valid EAN-8, UPC-A, EAN-13 and GTIN-14', () => {
    expect(isValidGtin('96385074')).toBe(true) // EAN-8
    expect(isValidGtin('036000291452')).toBe(true) // UPC-A
    expect(isValidGtin('3017620422003')).toBe(true) // EAN-13 (Nutella)
    expect(isValidGtin('03017620422003')).toBe(true) // GTIN-14
    expect(isValidGtin('10012345678902')).toBe(true) // GTIN-14 with indicator
  })

  it('rejects a wrong check digit, wrong length and non-digits', () => {
    expect(isValidGtin('3017620422004')).toBe(false)
    expect(isValidGtin('96385075')).toBe(false)
    expect(isValidGtin('12345')).toBe(false)
    expect(isValidGtin('301762042200')).toBe(false)
    expect(isValidGtin('30176204220AB')).toBe(false)
    expect(isValidGtin('')).toBe(false)
  })

  it('normalises codes for the cache and for the provider', () => {
    expect(toGtin14('3017620422003')).toBe('03017620422003')
    expect(toGtin14('036000291452')).toBe('00036000291452')
    expect(toProviderCode('036000291452')).toBe('0036000291452')
    expect(toProviderCode('03017620422003')).toBe('3017620422003')
    expect(toProviderCode('96385074')).toBe('96385074')
  })

  it('flags restricted-circulation prefixes', () => {
    expect(isRestrictedCirculation(buildInternalEan13(1))).toBe(true)
    expect(isRestrictedCirculation('2000000000008')).toBe(true)
    expect(isRestrictedCirculation('0200000000004')).toBe(true)
    expect(isRestrictedCirculation('3017620422003')).toBe(false)
    expect(isRestrictedCirculation('7891000100103')).toBe(false)
  })

  it('builds valid internal EAN-13 codes', () => {
    expect(buildInternalEan13(1)).toHaveLength(13)
    expect(buildInternalEan13(1).startsWith('040000000001')).toBe(true)
    for (const n of [1, 2, 97, 123456789]) {
      const code = buildInternalEan13(n)
      expect(isValidGtin(code)).toBe(true)
      expect(checkDigit(code.slice(0, 12))).toBe(Number(code[12]))
    }
  })
})
