/**
 * GTIN helpers (EAN-8, UPC-A, EAN-13, GTIN-14) and the in-house EAN-13 range.
 */

const LENGTHS = new Set([8, 12, 13, 14])

/** GS1 mod-10 check digit for the digits WITHOUT the check digit. */
export function checkDigit(body: string): number {
  let sum = 0
  // Weights 3,1,3,1... starting from the digit next to the check digit.
  for (let i = body.length - 1, weight = 3; i >= 0; i--) {
    sum += Number(body[i]) * weight
    weight = weight === 3 ? 1 : 3
  }
  return (10 - (sum % 10)) % 10
}

/** True for 8, 12, 13 or 14 digits with a matching check digit. */
export function isValidGtin(code: string): boolean {
  if (!/^\d+$/.test(code) || !LENGTHS.has(code.length)) return false
  return checkDigit(code.slice(0, -1)) === Number(code.slice(-1))
}

/** Canonical cache key: any valid GTIN left-padded to 14 digits. */
export function toGtin14(code: string): string {
  return code.padStart(14, '0')
}

/**
 * Code to send to a public base: Open Food Facts keys products by the EAN-13
 * form (UPC-A gets a leading 0; GTIN-14 loses its zero padding when it has one).
 */
export function toProviderCode(code: string): string {
  if (code.length === 12) return `0${code}`
  if (code.length === 14 && code.startsWith('0')) return code.slice(1)
  return code
}

/**
 * Restricted-circulation numbers (GS1 prefixes 02, 04 and 20-29) are never
 * product identifiers in a public base: scale labels, store-internal codes.
 * We skip the network call for them.
 */
export function isRestrictedCirculation(code: string): boolean {
  const ean = code.length === 14 ? code.slice(1) : code
  // UPC-A: only number system 2 (variable weight) is restricted. `02...` is
  // number system 0, manufacturer 2xxxx: a real product (e.g. 028400090896).
  if (ean.length === 12) return ean.startsWith('2')
  if (ean.length === 13) {
    return /^(02|04|2)/.test(ean)
  }
  if (ean.length === 8) return ean.startsWith('0') || ean.startsWith('2')
  return false
}

/** In-house codes: GS1 prefix 040 (restricted circulation within a company). */
export const INTERNAL_PREFIX = '040'
export const INTERNAL_SERIAL_DIGITS = 9
export const INTERNAL_MAX_SERIAL = 10 ** INTERNAL_SERIAL_DIGITS - 1

export function buildInternalEan13(serial: number | bigint): string {
  const body = `${INTERNAL_PREFIX}${String(serial).padStart(INTERNAL_SERIAL_DIGITS, '0')}`
  return `${body}${checkDigit(body)}`
}
