/**
 * Expected business failure thrown by a service. The global error handler turns
 * it into Problem Details, translating `key` (an `ns:key` i18n key) for the
 * request language. `data` is merged into the body as extension members
 * (RFC 9457), e.g. the list of variants that ran out of stock.
 *
 * Services stay free of Fastify: they throw this, routes never need try/catch.
 */
export class DomainError extends Error {
  readonly statusCode: number
  readonly key: string
  readonly data?: Record<string, unknown>

  constructor(statusCode: number, key: string, data?: Record<string, unknown>) {
    super(key)
    this.name = 'DomainError'
    this.statusCode = statusCode
    this.key = key
    this.data = data
  }
}

/** Another store's record or a missing one: always 404, never 403 (ADR 0005). */
export function notFound(key: string): DomainError {
  return new DomainError(404, key)
}
