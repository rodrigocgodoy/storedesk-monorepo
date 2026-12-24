/** Keypad digits build an amount from the right: 1, 5, 0 → R$ 1,50. */
export function pushDigits(cents: number, digits: string): number {
  if (!/^\d+$/.test(digits)) return cents
  const next = Number(`${cents}${digits}`)
  // Stay inside what the server accepts (and what a double holds exactly).
  return Number.isSafeInteger(next) && next <= 99_999_999 ? next : cents
}

export function popDigit(cents: number): number {
  return Math.floor(cents / 10)
}

/** Parses what a person types into a money field ("12,50", "1.234,5", "12"). */
export function parseMoney(text: string): number | null {
  const clean = text.replace(/[^\d,.]/g, '')
  if (!clean) return null
  const comma = clean.lastIndexOf(',')
  const dot = clean.lastIndexOf('.')
  const split = Math.max(comma, dot)
  const hasDecimals = split >= 0 && clean.length - split - 1 <= 2
  const whole = (hasDecimals ? clean.slice(0, split) : clean).replace(/\D/g, '')
  const fraction = hasDecimals ? clean.slice(split + 1).padEnd(2, '0') : '00'
  const cents = Number(whole || '0') * 100 + Number(fraction || '0')
  return Number.isSafeInteger(cents) ? cents : null
}
