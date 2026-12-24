import { describe, expect, it, vi } from 'vitest'

vi.mock('@repo/utils/auth-client', () => ({
  authClient: { getSession: vi.fn() },
}))

import { readSession, SessionUnavailableError } from '@/lib/session'

const fast = { retries: 2, delayMs: 1 }

describe('H3 session guard', () => {
  it('H3: a 429 never reads as "no session"; it throws after retries', async () => {
    const getSession = vi.fn(async () => ({
      data: null,
      error: { status: 429 },
    }))
    await expect(readSession(getSession, fast)).rejects.toBeInstanceOf(
      SessionUnavailableError,
    )
    expect(getSession).toHaveBeenCalledTimes(3)
  })

  it('H3: a network failure is treated as unavailable, not signed out', async () => {
    const getSession = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    await expect(readSession(getSession, fast)).rejects.toBeInstanceOf(
      SessionUnavailableError,
    )
  })

  it('H3: recovers when a retry succeeds', async () => {
    const getSession = vi
      .fn()
      .mockResolvedValueOnce({ data: null, error: { status: 429 } })
      .mockResolvedValueOnce({ data: { user: { id: 'u1' } }, error: null })
    const result = await readSession(getSession, fast)
    expect(result.data).toEqual({ user: { id: 'u1' } })
  })

  it('H3: a real "no session" answer is returned so the login redirect still works', async () => {
    const empty = vi.fn(async () => ({ data: null, error: null }))
    expect((await readSession(empty, fast)).data).toBeNull()
    const unauthorized = vi.fn(async () => ({
      data: null,
      error: { status: 401 },
    }))
    expect((await readSession(unauthorized, fast)).data).toBeNull()
    expect(unauthorized).toHaveBeenCalledTimes(1)
  })
})
