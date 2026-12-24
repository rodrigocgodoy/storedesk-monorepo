import { describe, expect, it } from 'vitest'
import {
  detectImageType,
  parseMoneyToCents,
  parseQuantityMilli,
} from '@/modules/ai/extraction'
import { suggestedMilli } from '@/modules/ai/restock'
import {
  chartFromResult,
  numbersGrounded,
  visitorUuid,
} from '@/modules/ai/service'

describe('AI: money and quantity parsing is done in code', () => {
  it.each([
    ['R$ 1.234,56', 123_456],
    ['1,234.56', 123_456],
    ['12,50', 1250],
    ['12.5', 1250],
    ['9', 900],
    ['1.234', 123_400],
  ])('money %s -> %i cents', (text, cents) => {
    expect(parseMoneyToCents(text)).toBe(cents)
  })

  it('rejects text that is not a price', () => {
    expect(parseMoneyToCents(null)).toBeNull()
    expect(parseMoneyToCents('abc')).toBeNull()
    expect(parseMoneyToCents('-5,00')).toBeNull()
    expect(parseMoneyToCents('1,23456')).toBeNull()
  })

  it('quantity: whole pieces for UNIT, thousandths for KG', () => {
    expect(parseQuantityMilli('3', 'UNIT')).toBe(3000)
    expect(parseQuantityMilli('1.000', 'UNIT')).toBe(1_000_000)
    expect(parseQuantityMilli('2,5', 'UNIT')).toBeNull()
    expect(parseQuantityMilli('2,5', 'KG')).toBe(2500)
    expect(parseQuantityMilli('0,125', 'KG')).toBe(125)
    expect(parseQuantityMilli('-1', 'KG')).toBeNull()
  })
})

describe('AI: image type comes from the bytes', () => {
  it('detects jpeg, png and webp and refuses the rest', () => {
    expect(detectImageType(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe(
      'image/jpeg',
    )
    expect(
      detectImageType(
        Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      ),
    ).toBe('image/png')
    const webp = new TextEncoder().encode('RIFF....WEBP')
    expect(detectImageType(webp)).toBe('image/webp')
    expect(detectImageType(new TextEncoder().encode('%PDF-1.7'))).toBeNull()
    expect(detectImageType(new Uint8Array())).toBeNull()
  })
})

describe('AI: restock math', () => {
  it('suggests what covers the target days, never negative', () => {
    // sells 2/day (2000 milli), 14 days target, 10 in stock -> 18
    expect(suggestedMilli(2000, 14, 10_000, 'UNIT')).toBe(18_000)
    expect(suggestedMilli(2000, 14, 40_000, 'UNIT')).toBe(0)
  })

  it('rounds pieces up and keeps weight exact', () => {
    expect(suggestedMilli(1500, 3, 0, 'UNIT')).toBe(5000)
    expect(suggestedMilli(1500, 3, 0, 'KG')).toBe(4500)
  })
})

describe('AI: numbers in the model text must exist in the facts', () => {
  it('accepts quoted numbers and rejects invented ones', () => {
    const facts = '{"item":"Shirt","stock":3,"suggested":18}'
    expect(numbersGrounded('Buy 18, you have 3.', facts)).toBe(true)
    expect(numbersGrounded('Buy 20, you have 3.', facts)).toBe(false)
    expect(numbersGrounded('No numbers here.', facts)).toBe(true)
  })
})

describe('AI: demo visitor key', () => {
  it('is a stable UUID that does not leak the input', () => {
    const a = visitorUuid('1.2.3.4|agent')
    expect(a).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    )
    expect(visitorUuid('1.2.3.4|agent')).toBe(a)
    expect(visitorUuid('1.2.3.5|agent')).not.toBe(a)
    expect(a).not.toContain('1.2.3.4')
  })
})

describe('AI: chart rows come from the tool result, not from the model', () => {
  const chart = {
    type: 'bar' as const,
    toolCallId: 't',
    xField: 'name',
    yField: 'total',
  }

  it('builds the chart and turns money cells into numbers', () => {
    const raw = JSON.stringify({
      rows: [
        { name: 'A', total: { cents: 1500 } },
        { name: 'B', total: 20 },
      ],
    })
    expect(chartFromResult(raw, chart)?.data).toEqual([
      { name: 'A', total: 15 },
      { name: 'B', total: 20 },
    ])
  })

  it('returns null for missing fields or bad JSON', () => {
    expect(chartFromResult(undefined, chart)).toBeNull()
    expect(chartFromResult('nope', chart)).toBeNull()
    expect(chartFromResult('{"rows":[{"x":1}]}', chart)).toBeNull()
  })
})
