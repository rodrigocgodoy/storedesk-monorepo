import { createHmac } from 'node:crypto'
import rateLimit from '@fastify/rate-limit'
import Fastify from 'fastify'
import { describe, expect, it } from 'vitest'
import { registerErrorHandler } from '@/utils/error-handler.js'
import { rateLimitOptions } from '@/utils/rate-limit.js'
import { createSessionCheck } from '@/utils/session-check.js'

const SECRET = 'test-secret'
const signed = (token: string, secret = SECRET) =>
  `better-auth.session_token=${encodeURIComponent(
    `${token}.${createHmac('sha256', secret).update(token).digest('base64')}`,
  )}`

async function build() {
  const app = Fastify()
  registerErrorHandler(app)
  const isLiveSession = createSessionCheck({
    secret: SECRET,
    findExpiry: async token =>
      token === 'live' ? new Date(Date.now() + 60_000) : null,
  })
  await app.register(
    rateLimit,
    rateLimitOptions({ max: 3, sessionMax: 20, isLiveSession }),
  )
  app.get('/auth/get-session', async () => ({ ok: true }))
  app.post('/auth/sign-in/email', async () => ({ ok: true }))
  app.get('/stores', async () => ({ ok: true }))
  await app.ready()
  return app
}

const cookie = { cookie: signed('live') }

describe('H3 rate limit scheme', () => {
  it('H3: signed-in traffic keeps working past the strict per-address budget', async () => {
    const app = await build()
    for (let i = 0; i < 15; i++) {
      const res = await app.inject({
        method: 'GET',
        url: '/auth/get-session',
        headers: cookie,
      })
      expect(res.statusCode).toBe(200)
    }
    for (let i = 0; i < 5; i++) {
      const res = await app.inject({
        method: 'GET',
        url: '/stores',
        headers: cookie,
      })
      expect(res.statusCode).toBe(200)
    }
  })

  it('H3: anonymous traffic is still limited, with Retry-After', async () => {
    const app = await build()
    const codes: number[] = []
    let last:
      | { statusCode: number; headers: Record<string, unknown> }
      | undefined
    for (let i = 0; i < 5; i++) {
      last = await app.inject({ method: 'GET', url: '/stores' })
      codes.push(last.statusCode)
    }
    expect(codes).toEqual([200, 200, 200, 429, 429])
    expect(Number(last?.headers['retry-after'])).toBeGreaterThan(0)
  })

  it('H3: sign-in stays strict even with a session cookie attached', async () => {
    const app = await build()
    const codes: number[] = []
    for (let i = 0; i < 5; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/auth/sign-in/email',
        headers: cookie,
      })
      codes.push(res.statusCode)
    }
    expect(codes).toEqual([200, 200, 200, 429, 429])
  })

  it('H3: an anonymous flood does not starve signed-in users of the same address', async () => {
    const app = await build()
    for (let i = 0; i < 6; i++)
      await app.inject({ method: 'GET', url: '/stores' })
    const res = await app.inject({
      method: 'GET',
      url: '/stores',
      headers: cookie,
    })
    expect(res.statusCode).toBe(200)
  })

  it('M2-2: a cookie that is not a real session stays in the strict budget', async () => {
    for (const forged of [
      'better-auth.session_token=abc.def',
      signed('live', 'another-secret'),
      signed('revoked'),
    ]) {
      const app = await build()
      const codes: number[] = []
      for (let i = 0; i < 5; i++) {
        const res = await app.inject({
          method: 'GET',
          url: '/stores',
          headers: { cookie: forged },
        })
        codes.push(res.statusCode)
      }
      expect(codes).toEqual([200, 200, 200, 429, 429])
    }
  })
})
