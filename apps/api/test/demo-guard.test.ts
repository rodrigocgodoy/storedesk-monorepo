import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  assertNotDemo,
  isDemoBlocked,
  isDemoMode,
} from '@/modules/demo/guard.js'
import {
  countDemoUpload,
  DEMO_UPLOAD_MAX_BYTES,
  DEMO_UPLOADS_PER_DAY,
  demoClientAddress,
  effectiveUploadMaxBytes,
  resetDemoUploadCounters,
} from '@/modules/demo/uploads.js'
import { env } from '@/utils/environment.js'

const original = env.DEMO_MODE
const setDemo = (on: boolean) => {
  ;(env as { DEMO_MODE: boolean }).DEMO_MODE = on
}
afterEach(() => setDemo(original))

describe('isDemoBlocked (which requests demo mode closes)', () => {
  const closed: [string, string][] = [
    ['POST', '/auth/change-password'],
    ['POST', '/auth/change-email'],
    ['POST', '/auth/update-user'],
    ['POST', '/auth/delete-user'],
    ['GET', '/auth/delete-user/callback?token=x'],
    ['POST', '/auth/revoke-other-sessions'],
    ['POST', '/auth/revoke-session'],
    ['POST', '/auth/revoke-sessions'],
    ['POST', '/auth/organization/invite-member'],
    ['POST', '/auth/organization/remove-member'],
    ['POST', '/auth/organization/update-member-role'],
    ['POST', '/auth/organization/update'],
    ['POST', '/auth/organization/delete'],
    ['POST', '/auth/organization/leave'],
    ['POST', '/auth/organization/cancel-invitation'],
    ['POST', '/auth/organization/create-team'],
    ['POST', '/auth/forget-password'],
    ['POST', '/auth/request-password-reset'],
    ['POST', '/auth/reset-password'],
    ['GET', '/auth/reset-password/some-token'],
    ['POST', '/auth/send-verification-email'],
    ['GET', '/auth/verify-email?token=x'],
    ['POST', '/auth/email-otp/send-verification-otp'],
    ['POST', '/auth/email-otp/reset-password'],
    ['POST', '/auth/admin/set-role'],
    ['PUT', '/approval-pin'],
    ['POST', '/uploads/avatar'],
    // tricks
    ['POST', '/auth/change-password/'],
    ['POST', '/AUTH/Change-Password'],
    ['POST', '//auth//change-password'],
    ['POST', '/auth/%63hange-password'],
    ['POST', '/auth/change-password?x=1'],
    ['post', '/auth/update-user'],
  ]
  it.each(closed)('closes %s %s', (method, url) => {
    expect(isDemoBlocked(method, url)).toBe(true)
  })

  const open: [string, string][] = [
    ['POST', '/auth/sign-in/email'],
    ['POST', '/auth/sign-out'],
    ['GET', '/auth/get-session'],
    ['GET', '/auth/list-sessions'],
    ['POST', '/auth/organization/set-active'],
    ['GET', '/auth/organization/list-members'],
    ['GET', '/approval-pin'],
    ['POST', '/approvals/check'],
    ['POST', '/sales'],
    ['POST', '/products/abc/image-upload'],
    ['GET', '/demo/config'],
  ]
  it.each(open)('keeps %s %s open', (method, url) => {
    expect(isDemoBlocked(method, url)).toBe(false)
  })
})

describe('isDemoMode / assertNotDemo', () => {
  it('follow DEMO_MODE at call time', () => {
    setDemo(false)
    expect(isDemoMode()).toBe(false)
    expect(() => assertNotDemo()).not.toThrow()
    setDemo(true)
    expect(isDemoMode()).toBe(true)
    expect(() => assertNotDemo()).toThrowError()
  })
})

describe('demo uploads', () => {
  beforeEach(() => resetDemoUploadCounters())

  it('lowers the size limit to 2 MB in demo mode only', () => {
    setDemo(false)
    expect(effectiveUploadMaxBytes(5_242_880)).toBe(5_242_880)
    setDemo(true)
    expect(effectiveUploadMaxBytes(5_242_880)).toBe(DEMO_UPLOAD_MAX_BYTES)
    expect(effectiveUploadMaxBytes(1_000)).toBe(1_000)
  })

  it('allows the daily number per address, then refuses with 429', () => {
    setDemo(true)
    const now = Date.UTC(2026, 0, 5, 12)
    for (let i = 0; i < DEMO_UPLOADS_PER_DAY; i++)
      countDemoUpload('1.1.1.1', now)
    expect(() => countDemoUpload('1.1.1.1', now)).toThrowError(
      expect.objectContaining({
        statusCode: 429,
        data: expect.objectContaining({ code: 'demo_upload_limit' }),
      }),
    )
    // another address and the next day start from zero
    expect(() => countDemoUpload('2.2.2.2', now)).not.toThrow()
    expect(() =>
      countDemoUpload('1.1.1.1', now + 24 * 3600 * 1000),
    ).not.toThrow()
  })

  it('does not count outside demo mode', () => {
    setDemo(false)
    for (let i = 0; i < DEMO_UPLOADS_PER_DAY + 5; i++) {
      expect(() => countDemoUpload('3.3.3.3')).not.toThrow()
    }
  })

  it('reads the address the proxy wrote last', () => {
    expect(
      demoClientAddress({
        ip: '10.0.0.1',
        headers: { 'x-forwarded-for': '9.9.9.9, 8.8.8.8' },
      }),
    ).toBe('8.8.8.8')
    expect(demoClientAddress({ ip: '10.0.0.1', headers: {} })).toBe('10.0.0.1')
  })
})
