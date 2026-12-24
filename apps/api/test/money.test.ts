import {
  allocateLargestRemainder,
  lineAmount,
  roundHalfUp,
} from '@repo/money/money'
import { describe, expect, it } from 'vitest'

describe('roundHalfUp', () => {
  it('rounds .5 up and below .5 down', () => {
    expect(roundHalfUp(1, 2)).toBe(1)
    expect(roundHalfUp(499, 1000)).toBe(0)
    expect(roundHalfUp(500, 1000)).toBe(1)
  })
  it('rounds half away from zero for negatives', () => {
    expect(roundHalfUp(-1, 2)).toBe(-1)
    expect(roundHalfUp(-499, 1000)).toBe(0)
  })
  it('rejects non-integers and zero denominator', () => {
    expect(() => roundHalfUp(1.5, 2)).toThrow()
    expect(() => roundHalfUp(1, 0)).toThrow()
  })
})

describe('lineAmount', () => {
  it('multiplies whole units exactly', () => {
    expect(lineAmount(3000, 1990)).toBe(5970)
  })
  it('prices weighed items by the gram', () => {
    // 0.355 kg at R$ 39,90/kg = 14.1645 -> 14.16
    expect(lineAmount(355, 3990)).toBe(1416)
    // 0.5 cent rounds up
    expect(lineAmount(1, 500)).toBe(1)
  })
})

describe('allocateLargestRemainder', () => {
  it('always sums to the total', () => {
    const parts = allocateLargestRemainder(100, [1, 1, 1])
    expect(parts).toEqual([34, 33, 33])
    expect(parts.reduce((a, b) => a + b, 0)).toBe(100)
  })
  it('follows the weights', () => {
    expect(allocateLargestRemainder(1000, [1, 3])).toEqual([250, 750])
  })
  it('handles negative totals symmetrically', () => {
    expect(allocateLargestRemainder(-100, [1, 1, 1])).toEqual([-34, -33, -33])
  })
  it('rejects empty-weight sums', () => {
    expect(() => allocateLargestRemainder(10, [0, 0])).toThrow()
    expect(allocateLargestRemainder(10, [])).toEqual([])
  })
})
