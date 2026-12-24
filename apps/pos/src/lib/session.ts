import { authClient } from '@repo/utils/auth-client'
import type { QueryClient } from '@tanstack/react-query'

/** The session could not be read now (busy API, network): not the same as "signed out". */
export class SessionUnavailableError extends Error {
  constructor() {
    super('session unavailable')
    this.name = 'SessionUnavailableError'
  }
}

type SessionResult = {
  data: unknown
  error: { status?: number } | null
}

/** 429, 5xx and a request that never got an answer are transient. */
export function isTransientSessionError(error: { status?: number } | null) {
  if (!error) return false
  const status = error.status
  return !status || status === 429 || status >= 500
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Reads the session. Only a real answer of "no session" (200 with no data, 401)
 * returns `null`, which sends the user to the login. A 429, a server error or a
 * dead network is retried a couple of times and then thrown as
 * `SessionUnavailableError`, so a busy API never signs anyone out.
 */
export async function readSession<T extends SessionResult>(
  getSession: () => Promise<T>,
  options: { retries?: number; delayMs?: number } = {},
): Promise<T> {
  const { retries = 2, delayMs = 800 } = options
  for (let attempt = 0; ; attempt++) {
    let result: T
    try {
      result = await getSession()
    } catch {
      result = { data: null, error: {} } as T
    }
    if (!isTransientSessionError(result.error)) return result
    if (attempt >= retries) throw new SessionUnavailableError()
    await wait(delayMs * (attempt + 1))
  }
}

/** Shared by the `_app` and `_auth` guards so both read the same cache entry. */
export function ensureSession(queryClient: QueryClient) {
  return queryClient.ensureQueryData({
    queryKey: ['session'],
    queryFn: () => readSession(() => authClient.getSession()),
    staleTime: 5 * 60 * 1000,
  })
}

/** Only same-origin paths are accepted as a post-login destination. */
export function safeRedirect(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  return /^\/(?![/\\])/.test(value) ? value : undefined
}
