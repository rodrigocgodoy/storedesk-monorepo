import { Redis } from 'ioredis'
import { env } from '@/utils/environment.js'

/**
 * Perfis de rate limit por rota.
 *
 * O teto global (`RATE_LIMIT_MAX`, 100/min por IP) serve para a maioria. Estes
 * perfis existem para os dois extremos, onde o número único erra feio:
 *
 * - **`webhook`** — precisa ser folgado. O emissor não é um usuário, é o
 *   gateway de pagamento: um pico de reentregas legítimas levando 429 faz
 *   eventos de cobrança serem descartados. A autenticidade aqui é garantida
 *   pelo HMAC, não pelo rate limit.
 * - **`expensive`** — precisa ser apertado. `GET /me/export` varre meia dúzia
 *   de tabelas por chamada; 100/min por IP é um DoS barato contra o banco.
 *
 * Rotas de autenticação **não** aparecem aqui: o Better Auth já aplica limites
 * próprios e mais restritos (3 tentativas de login por 10s, 3 pedidos de reset
 * por 60s) — e eles só ligam com `NODE_ENV=production`, o que o boot verifica.
 */
export const rateLimitProfiles = {
  webhook: { max: 600, timeWindow: '1 minute' },
  expensive: { max: 5, timeWindow: '1 minute' },
} as const

/**
 * Conexão dedicada para o storage do rate limit, quando há Redis.
 *
 * Sem ela, o contador é por processo: com N réplicas o limite efetivo vira N×,
 * e cada deploy zera tudo. Em dev (sem `REDIS_URL`) o modo em memória continua
 * valendo — é o suficiente e não exige infra.
 *
 * `connectTimeout` curto e `enableOfflineQueue: false` de propósito: se o Redis
 * cair, o `@fastify/rate-limit` degrada para "deixa passar" em vez de pendurar
 * a requisição numa fila offline. Perder o limite por alguns segundos é melhor
 * que derrubar a API inteira junto com o Redis.
 */
export const rateLimitRedis = env.REDIS_URL
  ? new Redis(env.REDIS_URL, {
      connectTimeout: 500,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      keyPrefix: 'rl:',
    })
  : undefined

/**
 * Sign-in style routes under `/auth/*`. They always get the strict budget, even
 * when the request carries a (possibly forged) session cookie: these are the
 * routes where guessing is the attack.
 */
const STRICT_AUTH_PATHS =
  /^\/auth\/(sign-in|sign-up|forget-password|reset-password|send-verification|request-password-reset|verify|two-factor)/

/** Better Auth session cookie, with or without the `__Secure-` prefix. */
const SESSION_COOKIE = /(?:^|;\s*)(?:__Secure-)?[\w.-]*session_token=/

type RateLimitRequest = {
  url: string
  headers: { cookie?: string }
  ip: string
}

/** True when the request looks like it belongs to a signed-in browser. */
export function hasSessionCookie(request: RateLimitRequest) {
  return SESSION_COOKIE.test(request.headers.cookie ?? '')
}

/** Authenticated traffic is budgeted apart from anonymous traffic. */
function isSessionTraffic(request: RateLimitRequest) {
  const path = request.url.split('?')[0] ?? ''
  if (STRICT_AUTH_PATHS.test(path)) return false
  return hasSessionCookie(request)
}

/**
 * Options for the global limiter.
 *
 * One page load of the back office makes 7 to 13 requests, and a whole shop
 * usually shares one public address, so a flat 100/min per address blocked
 * normal use (and a 429 on the session check used to sign people out).
 *
 * - Anonymous requests and sign-in routes: `max` per minute per address.
 * - Requests carrying a session cookie (any other route): their own bucket
 *   with the larger `sessionMax`. The bucket is keyed by address, not by
 *   cookie, so inventing cookies does not open fresh budgets; a forged cookie
 *   only reaches the large budget, never the sign-in routes, and the routes
 *   still reject it with 401.
 *
 * Every 429 carries `Retry-After` (seconds) and a Problem JSON body.
 */
export function rateLimitOptions(limits: { max: number; sessionMax: number }) {
  return {
    max: (request: RateLimitRequest) =>
      isSessionTraffic(request) ? limits.sessionMax : limits.max,
    keyGenerator: (request: RateLimitRequest) =>
      isSessionTraffic(request) ? `session:${request.ip}` : request.ip,
    timeWindow: '1 minute',
    addHeaders: {
      'x-ratelimit-limit': true,
      'x-ratelimit-remaining': true,
      'x-ratelimit-reset': true,
      'retry-after': true,
    },
  }
}
