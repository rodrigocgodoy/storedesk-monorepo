import { axiosInstance } from '@repo/api-client/setup'
import { useSyncExternalStore } from 'react'

const PROBE_MS = 8_000

let reachable = true
let probe: ReturnType<typeof setInterval> | null = null
const listeners = new Set<() => void>()

function set(next: boolean) {
  if (next === reachable) return
  reachable = next
  for (const listener of listeners) listener()
  if (!next && !probe) {
    // Nothing else may call the API soon: ask it ourselves until it answers.
    probe = setInterval(() => {
      axiosInstance.get('/health').catch(() => undefined)
    }, PROBE_MS)
  } else if (next && probe) {
    clearInterval(probe)
    probe = null
  }
}

/**
 * Whether the API answered its last request. Any answer, even an error status,
 * proves it is reachable; only a request with no answer at all does not.
 */
export function watchReachability() {
  axiosInstance.interceptors.response.use(
    response => {
      set(true)
      return response
    },
    (error: { response?: unknown; code?: string }) => {
      if (error.code !== 'ERR_CANCELED') set(Boolean(error.response))
      return Promise.reject(error)
    },
  )
}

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
}
