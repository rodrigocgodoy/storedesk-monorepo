import { axiosInstance } from '@repo/api-client/setup'

/** After this a sale goes to the queue instead of keeping the cashier waiting. */
export const SALE_TIMEOUT_MS = 10_000
/** No read may hang: the screen falls back to the saved copy or says it failed. */
export const READ_TIMEOUT_MS = 8_000

/**
 * axios waits forever by default. Reads and sales are safe to give up on (a
 * sale is idempotent by `clientRequestId`); other writes are not, because
 * sending them again would repeat them.
 */
export function timeoutFor(method = 'get', url = ''): number {
  const verb = method.toLowerCase()
  if (verb === 'get') return READ_TIMEOUT_MS
  if (verb === 'post' && url.endsWith('/sales')) return SALE_TIMEOUT_MS
  return 0
}

export function applyTimeouts() {
  axiosInstance.interceptors.request.use(config => {
    config.timeout ||= timeoutFor(config.method, config.url)
    return config
  })
}
