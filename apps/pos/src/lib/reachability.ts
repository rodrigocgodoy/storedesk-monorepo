import { axiosInstance } from '@repo/api-client/setup'
import { useSyncExternalStore } from 'react'
import { isUnreachable } from './api-error'

const HEARTBEAT_MS = 20_000
const RETRY_MS = 8_000
const HEALTH_TIMEOUT_MS = 5_000

let reachable = true
let timer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<() => void>()

function set(next: boolean) {
  if (next === reachable) return
  reachable = next
  for (const listener of listeners) listener()
}

/** The session check, which does not go through axios, found no API. */
export function markUnreachable() {
  set(false)
}

/**
 * Asks the API's liveness route now and then, so a dead server shows on the
 * chip even when nothing else is calling it; faster while it is down.
 */
function schedule() {
  timer = setTimeout(
    async () => {
      if (document.visibilityState === 'visible') {
        await axiosInstance
          .get('/health', { timeout: HEALTH_TIMEOUT_MS })
          .catch(() => undefined)
      }
      schedule()
    },
    reachable ? HEARTBEAT_MS : RETRY_MS,
  )
}

/**
 * Whether the API answered its last request. Any answer of its own, even an
 * error status, proves it is reachable; no answer at all, or a gateway saying it
 * is down (502, 503, 504), does not.
 */
export function watchReachability() {
  if (!timer) schedule()
  axiosInstance.interceptors.response.use(
    response => {
      set(true)
      return response
    },
    (error: { response?: { status?: number }; code?: string }) => {
      if (error.code !== 'ERR_CANCELED')
        set(!isUnreachable(error.response?.status ?? 0))
      return Promise.reject(error)
    },
  )
}

export const isApiReachable = () => reachable

export function useApiReachable(): boolean {
  return useSyncExternalStore(
    onChange => {
      listeners.add(onChange)
      return () => listeners.delete(onChange)
    },
    () => reachable,
  )
}

/** For tests. */
export function resetReachability() {
  set(true)
  if (timer) clearTimeout(timer)
  timer = null
}
