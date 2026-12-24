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
