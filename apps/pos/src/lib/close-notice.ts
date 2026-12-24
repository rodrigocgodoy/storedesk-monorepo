import { useSyncExternalStore } from 'react'

/**
 * "Register closed" outlives the cash dialog: once the session is gone the
 * sale screen is replaced by the opening screen and the dialog unmounts, so
 * the confirmation is kept here and shown by the opening screen instead.
 */
let pending = false
const listeners = new Set<() => void>()

function emit(next: boolean) {
  pending = next
  for (const listener of listeners) listener()
}

export const closeNotice = {
  show: () => emit(true),
  dismiss: () => emit(false),
}

export function useCloseNotice() {
  return useSyncExternalStore(
    listener => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => pending,
    () => false,
  )
}
