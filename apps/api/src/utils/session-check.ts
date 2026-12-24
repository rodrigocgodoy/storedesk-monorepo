import { createHmac, timingSafeEqual } from 'node:crypto'

/** How long a looked-up answer is reused. */
const TTL_MS = 60_000
/** Cap on remembered tokens, so the cache cannot grow without bound. */
const MAX_ENTRIES = 10_000

const COOKIE = /(?:^|;\s*)(?:__Secure-)?[\w.-]*session_token=([^;]+)/

/**
 * The token inside a Better Auth session cookie (`token.signature`), only when
 * the signature was made with our secret. No database access: forged cookies
 * stop here.
 */
export function signedSessionToken(
  cookieHeader: string,
  secret: string,
): string | null {
  const raw = COOKIE.exec(cookieHeader)?.[1]
  if (!raw) return null
  let value: string
  try {
    value = decodeURIComponent(raw)
  } catch {
    return null
  }
  const dot = value.lastIndexOf('.')
  if (dot < 1) return null
  const token = value.slice(0, dot)
  const expected = Buffer.from(
    createHmac('sha256', secret).update(token).digest('base64'),
  )
  const given = Buffer.from(value.slice(dot + 1))
  return expected.length === given.length && timingSafeEqual(expected, given)
    ? token
    : null
}

/**
 * "Does this request carry a live session?", for the rate limiter. A valid
 * signature is required first, then the session row is looked up and the answer
 * cached for a minute.
 */
export function createSessionCheck(options: {
  secret: string
  /** Expiry of the stored session, or null when it does not exist. */
  findExpiry: (token: string) => Promise<Date | null>
}) {
  const cache = new Map<string, { live: boolean; until: number }>()

  return async (cookieHeader: string): Promise<boolean> => {
    const token = signedSessionToken(cookieHeader, options.secret)
    if (!token) return false
    const now = Date.now()
    const known = cache.get(token)
    if (known && known.until > now) return known.live
    let expiresAt: Date | null
    try {
      expiresAt = await options.findExpiry(token)
    } catch {
      // Database trouble must not throttle real users; the signature is ours.
      return true
    }
    const live = !!expiresAt && expiresAt.getTime() > now
    if (cache.size >= MAX_ENTRIES) cache.clear()
    cache.set(token, { live, until: now + TTL_MS })
    return live
  }
}
