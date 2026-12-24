/**
 * How long an opening screen waits for the server before it shows what this
 * device saved. Short: the cashier has a customer waiting.
 */
export const OPENING_DEADLINE_MS = 2_000

export const LATE = Symbol('late')

/** `LATE` when the promise did not settle in time; it keeps running. */
export function within<T>(promise: Promise<T>, ms: number) {
  return new Promise<T | typeof LATE>((resolve, reject) => {
    const timer = setTimeout(() => resolve(LATE), ms)
    promise.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}
