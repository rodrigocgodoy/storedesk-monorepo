import { describe, expect, it } from 'vitest'
import { calendarDaySchema } from '../src/utils/calendar-day.js'

const ok = (day: string) => calendarDaySchema.safeParse(day).success

describe('calendarDaySchema', () => {
  it('accepts days that exist', () => {
    expect(ok('2027-02-28')).toBe(true)
    expect(ok('2028-02-29')).toBe(true) // leap year
    expect(ok('2027-04-30')).toBe(true)
    expect(ok('2027-12-31')).toBe(true)
  })

  it('refuses days that do not exist', () => {
    expect(ok('2027-02-30')).toBe(false)
    expect(ok('2027-04-31')).toBe(false)
    expect(ok('2027-02-29')).toBe(false) // not a leap year
    expect(ok('2100-02-29')).toBe(false) // century, not leap
    expect(ok('2027-13-01')).toBe(false)
    expect(ok('2027-00-10')).toBe(false)
  })

  it('refuses other shapes', () => {
    expect(ok('2027-2-3')).toBe(false)
    expect(ok('2027-02-03T00:00:00Z')).toBe(false)
    expect(ok('')).toBe(false)
  })

  it('reports the i18n key as the message', () => {
    const result = calendarDaySchema.safeParse('2027-02-30')
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.message).toBe('validation:invalidDay')
  })
})
