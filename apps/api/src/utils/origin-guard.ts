import type { FastifyInstance } from 'fastify'
import { buildProblem, PROBLEM_CONTENT_TYPE } from '@/utils/problem.js'

const CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/** `https://Host:443/path` -> `https://host`; anything that is not a URL stays as is. */
function normalizeOrigin(value: string): string {
  try {
    return new URL(value).origin.toLowerCase()
  } catch {
    return value.trim().toLowerCase()
  }
}

/**
 * True when a request may go through. Only requests that change data are
 * checked, and only when the browser said where they came from: no `Origin`
 * header (server-to-server calls, webhooks, curl, health checks) always passes.
 * An origin passes when it is on the CORS list, or when it is the API's own
 * host (the dev API reference page is served from the API itself).
 */
export function isOriginAllowed(input: {
  method: string
  origin: string | undefined
  host?: string | undefined
  allowed: readonly string[]
}): boolean {
  if (!CHANGING_METHODS.has(input.method.toUpperCase())) return true
  if (input.origin === undefined) return true
  const origin = normalizeOrigin(input.origin)
  if (input.allowed.some(item => normalizeOrigin(item) === origin)) return true
  if (input.host) {
    try {
      return new URL(origin).host === input.host.toLowerCase()
    } catch {
      return false
    }
  }
  return false
}

/**
 * Server-side half of the CORS rule: the browser already hides the response of
 * a call from another site, but the call itself still reaches the API (and a
 * cookie-authenticated POST would run). This refuses it with 403 before any
 * route runs. It uses the same list as the CORS plugin.
 */
export function registerOriginGuard(
  app: FastifyInstance,
  allowed: readonly string[],
) {
  app.addHook('onRequest', async (request, reply) => {
    if (
      isOriginAllowed({
        method: request.method,
        origin: request.headers.origin,
        host: request.headers.host,
        allowed,
      })
    ) {
      return
    }
    return reply
      .status(403)
      .type(PROBLEM_CONTENT_TYPE)
      .send(
        buildProblem({
          status: 403,
          detail: 'Origin not allowed',
          instance: request.url,
          requestId: String(request.id),
        }),
      )
  })
}
