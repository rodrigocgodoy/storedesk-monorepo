import { afterEach, describe, expect, it } from 'vitest'
import { formatCents, setMoneyLocale } from '../src/lib/money'

const plain = (text: string) => text.replace(/\u00a0/g, ' ')

afterEach(() => setMoneyLocale('pt-BR'))

describe('money follows the screen language', () => {
  it.each([
    ['pt-BR', 'R$ 1.234,56'],
    ['en', 'R$1,234.56'],
    ['es', '1.234,56 R$'],
  ])('%s', (language, expected) => {
    setMoneyLocale(language)
    expect(plain(formatCents(123456))).toBe(expected)
  })

  it('keeps the sign and refuses fractions of a cent', () => {
    expect(plain(formatCents(-100))).toBe('-R$ 1,00')
    expect(() => formatCents(1.5)).toThrow(RangeError)
  })
})
