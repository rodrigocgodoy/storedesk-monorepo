import { describe, expect, it } from 'vitest'
import { SESSION_COOKIE_CACHE_SECONDS } from '../src/modules/better-auth/session-policy.js'

describe('session cookie cache', () => {
  it('a session ended on the server stays valid for at most a minute', () => {
    expect(SESSION_COOKIE_CACHE_SECONDS).toBeGreaterThan(0)
    expect(SESSION_COOKIE_CACHE_SECONDS).toBeLessThanOrEqual(60)
  })
})
