/**
 * Parsing for money and quantity fields. Everything is integer math on the
 * typed digits: no float ever touches a value (ADR 0003).
 */

/**
 * "1.234,56" with `decimals = 2` gives 123456. Returns null for an empty field
 * and undefined for text that is not a valid number (yet).
 */
export function parseDecimal(
  text: string,
  decimals: number,
): number | null | undefined {
  const clean = text.replace(/R\$|\s/g, '')
  if (clean === '') return null
  const fraction = decimals > 0 ? `(?:,(\\d{0,${decimals}}))?` : '()'
  const match = new RegExp(`^(\\d{1,3}(?:\\.\\d{3})+|\\d*)${fraction}$`).exec(
    clean,
  )
  if (!match) return undefined
  const whole = (match[1] ?? '').replaceAll('.', '')
  const rest = (match[2] ?? '').padEnd(decimals, '0')
  if (whole === '' && (match[2] ?? '') === '') return undefined
  return Number(`${whole}${rest}` || '0')
}

/** Editable text for a stored integer: 123456 → "1234,56", no grouping. */
export function toDraft(value: number | null, decimals: number): string {
  if (value === null) return ''
  if (decimals === 0) return String(value)
  const digits = String(Math.abs(value)).padStart(decimals + 1, '0')
  const sign = value < 0 ? '-' : ''
  return `${sign}${digits.slice(0, -decimals)},${digits.slice(-decimals)}`
}
