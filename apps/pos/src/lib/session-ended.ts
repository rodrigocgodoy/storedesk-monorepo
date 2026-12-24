import { axiosInstance } from '@repo/api-client/setup'

/** The server answered 401: the cashier has to sign in again. */
const listeners = new Set<() => void>()

export function onSessionEnded(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function reportSessionEnded() {
  for (const listener of listeners) listener()
}

/** The API answers 401 only for "no session", whichever call finds it out. */
export function watchUnauthorized() {
  axiosInstance.interceptors.response.use(
    response => response,
    (error: { response?: { status?: number } }) => {
      if (error.response?.status === 401) reportSessionEnded()
      return Promise.reject(error)
    },
  )
}
