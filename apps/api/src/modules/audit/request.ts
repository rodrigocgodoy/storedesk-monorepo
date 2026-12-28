import type { FastifyRequest } from 'fastify'
import { clientIp } from '@/utils/client-ip.js'

/**
 * IP and User-Agent of a Fastify request for the audit trail. The address comes
 * from `clientIp`, the same one the rate limit uses: behind a proxy it is the
 * last `X-Forwarded-For` entry (the one the proxy wrote), never the first one,
 * which the client can make up.
 */
export function requestMeta(request: FastifyRequest): {
  ip: string | null
  userAgent: string | null
} {
  return {
    ip: clientIp(request) || null,
    userAgent: (request.headers['user-agent'] as string | undefined) ?? null,
  }
}
