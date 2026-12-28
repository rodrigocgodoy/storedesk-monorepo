import { env } from '@/utils/environment.js'

type IpRequest = {
  ip: string
  headers: Record<string, string | string[] | undefined>
}

/**
 * Address of the person calling the API: the one key for the per-minute rate
 * limit, the demo AI visitor and the demo upload cap.
 *
 * Behind a reverse proxy the socket address is the proxy's, so every visitor
 * would share one counter. When `TRUST_PROXY` is on, the last entry of
 * `X-Forwarded-For` is used: it is the address the nearest proxy saw, and the
 * entries before it can be made up by the client. When it is off (the default,
 * and the right value if the API is reachable directly) the header is ignored,
 * so nobody can pick their own key by sending it.
 *
 * A helper instead of Fastify's `trustProxy`: that option needs the exact
 * number of proxy hops (a wrong number lets the client forge its address) and
 * also changes `request.protocol` and `request.hostname`, which Better Auth
 * builds its URLs from. The helper touches only the address.
 */
export function clientIp(
  request: IpRequest,
  trustProxy: boolean = env.TRUST_PROXY,
): string {
  if (!trustProxy) return request.ip
  const header = request.headers['x-forwarded-for']
  const value = Array.isArray(header) ? header.join(',') : header
  return value?.split(',').at(-1)?.trim() || request.ip
}
