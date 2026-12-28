import rateLimit from '@fastify/rate-limit'
import Fastify from 'fastify'
import { describe, expect, it } from 'vitest'
import { clientIp } from '@/utils/client-ip.js'
import { registerErrorHandler } from '@/utils/error-handler.js'
import { rateLimitOptions } from '@/utils/rate-limit.js'

const proxy = '10.0.0.1'

describe('clientIp', () => {
  it('reads the address the proxy wrote last when the proxy is trusted', () => {
    expect(
      clientIp(
        { ip: proxy, headers: { 'x-forwarded-for': '9.9.9.9, 8.8.8.8' } },
        true,
      ),
    ).toBe('8.8.8.8')
  })

  it('ignores the header when the proxy is not trusted', () => {
    expect(
      clientIp({ ip: proxy, headers: { 'x-forwarded-for': '8.8.8.8' } }, false),
    ).toBe(proxy)
  })

  it('does not trust the proxy by default', () => {
    expect(
      clientIp({ ip: proxy, headers: { 'x-forwarded-for': '8.8.8.8' } }),
    ).toBe(proxy)
  })

  it('falls back to the socket address without the header', () => {
    expect(clientIp({ ip: proxy, headers: {} }, true)).toBe(proxy)
  })
})

async function build(trustProxy: boolean) {
  const app = Fastify()
  registerErrorHandler(app)
  await app.register(
    rateLimit,
    rateLimitOptions({
      max: 3,
      sessionMax: 20,
      isLiveSession: async () => false,
      trustProxy,
    }),
  )
  app.get('/stores', async () => ({ ok: true }))
  await app.ready()
  return app
}

const get = (app: Awaited<ReturnType<typeof build>>, xff?: string) =>
  app.inject({
    method: 'GET',
    url: '/stores',
    remoteAddress: proxy,
    headers: xff ? { 'x-forwarded-for': xff } : {},
  })

describe('per-minute limit key behind a proxy', () => {
  it('keeps one counter per visitor address', async () => {
    const app = await build(true)
    for (let i = 0; i < 3; i++)
      expect((await get(app, '1.1.1.1')).statusCode).toBe(200)
    expect((await get(app, '1.1.1.1')).statusCode).toBe(429)
    expect((await get(app, '2.2.2.2')).statusCode).toBe(200)
  })

  it('a header forged by the client does not change the key', async () => {
    const app = await build(true)
    // The proxy appends the real address last; the client only controls the first entries.
    for (let i = 0; i < 3; i++)
      expect((await get(app, `${i}.${i}.${i}.${i}, 1.1.1.1`)).statusCode).toBe(
        200,
      )
    expect((await get(app, '7.7.7.7, 1.1.1.1')).statusCode).toBe(429)
  })

  it('without the setting every request shares the proxy counter', async () => {
    const app = await build(false)
    for (let i = 0; i < 3; i++)
      expect((await get(app, `${i}.1.1.1`)).statusCode).toBe(200)
    expect((await get(app, '9.9.9.9')).statusCode).toBe(429)
  })
})
