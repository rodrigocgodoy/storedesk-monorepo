import { authClient } from '@repo/utils/auth-client'
import type { QueryClient } from '@tanstack/react-query'
import { isUnreachable } from './api-error'
import {
  clearOperator,
  clearSignOutPending,
  isSignOutPending,
} from './offline-session'
import { reportSessionEnded } from './session-ended'

/** The session could not be read now (busy API, network): not the same as "signed out". */
export class SessionUnavailableError extends Error {
  /** No API at all (not merely busy): the device may work from its copies. */
  readonly unreachable: boolean

  constructor(unreachable = false) {
    super('session unavailable')
    this.name = 'SessionUnavailableError'
    this.unreachable = unreachable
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

const isUnreachableStatus = (error: { status?: number } | null) =>
  !error?.status || isUnreachable(error.status)

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** A request that hangs is as good as no network. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms)
    promise.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}

/**
 * Reads the session. Only a real answer of "no session" (200 with no data, 401)
 * returns `null`, which sends the user to the login. A 429, a server error or a
 * dead network is retried a couple of times and then thrown as
 * `SessionUnavailableError`, so a busy API never signs anyone out.
 */
export async function readSession<T extends SessionResult>(
  getSession: () => Promise<T>,
  options: { retries?: number; delayMs?: number; timeoutMs?: number } = {},
): Promise<T> {
  const { retries = 2, delayMs = 800, timeoutMs = 6000 } = options
  for (let attempt = 0; ; attempt++) {
    let result: T
    try {
      result = await withTimeout(getSession(), timeoutMs)
    } catch {
      result = { data: null, error: {} } as T
    }
    if (!isTransientSessionError(result.error)) return result
    if (attempt >= retries) {
      throw new SessionUnavailableError(isUnreachableStatus(result.error))
    }
    await wait(delayMs * (attempt + 1))
  }
}

/**
 * A sign-out made with the API away is finished before any session is trusted;
 * until then the device reads as signed out.
 */
async function currentSession() {
  if (isSignOutPending()) {
    try {
      const { error } = await authClient.signOut()
      if (!error) clearSignOutPending()
    } catch {
      // Still no API: try again next time.
    }
    return { data: null, error: null }
  }
  const session = await readSession(() => authClient.getSession())
  // A real "no session" answer: nothing may open offline for this person.
  if (!session.data) await clearOperator()
  return session
}

/** Asks for a new sign-in when the server says it knows of nobody. */
export async function checkSignedIn() {
  try {
    const session = await readSession(() => authClient.getSession(), {
      retries: 0,
    })
    if (!session.data) reportSessionEnded()
  } catch {
    // No answer: nothing is known, the next reconnection asks again.
  }
}

/** Makes Better Auth read the session, stores and role again. */
export function refreshAuthState() {
  for (const signal of [
    '$sessionSignal',
    '$listOrg',
    '$activeOrgSignal',
    '$activeMemberSignal',
  ]) {
    authClient.$store.notify(signal)
  }
}

/** Shared by the `_app` and `_auth` guards so both read the same cache entry. */
export function ensureSession(queryClient: QueryClient) {
  return queryClient.ensureQueryData({
    queryKey: ['session'],
    queryFn: currentSession,
    staleTime: 5 * 60 * 1000,
  })
}

/** Only same-origin paths are accepted as a post-login destination. */
export function safeRedirect(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  return /^\/(?![/\\])/.test(value) ? value : undefined
}
