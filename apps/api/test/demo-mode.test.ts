import { describe, expect, it } from 'vitest'
import { DEMO_LIMITS, effectiveLimits } from '@/modules/demo/limits.js'
import { DemoModeOff, resetDemoData } from '@/modules/demo/service.js'

describe('demo mode', () => {
  it('leaves the limits alone when demo mode is off', () => {
    const limits = { max: 300, sessionMax: 3000 }
    expect(effectiveLimits(limits, false)).toEqual(limits)
  })

  it('lowers the limits in demo mode', () => {
    expect(effectiveLimits({ max: 300, sessionMax: 3000 }, true)).toEqual({
      max: DEMO_LIMITS.max,
      sessionMax: DEMO_LIMITS.sessionMax,
    })
  })

  it('never raises limits that are already lower', () => {
    expect(effectiveLimits({ max: 10, sessionMax: 50 }, true)).toEqual({
      max: 10,
      sessionMax: 50,
    })
  })

  it('refuses to wipe the database when demo mode is off', async () => {
    await expect(resetDemoData({ demoMode: false })).rejects.toBeInstanceOf(
      DemoModeOff,
    )
  })
})
