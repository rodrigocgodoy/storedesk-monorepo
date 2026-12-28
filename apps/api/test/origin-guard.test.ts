import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { env } from '@/utils/environment.js'
import { isOriginAllowed } from '@/utils/origin-guard.js'
import { buildTestApp } from './helpers/build-app.js'

const allowed = ['https://painel.example.com', 'https://caixa.example.com/']

describe('isOriginAllowed', () => {
  it('lets a listed origin change data', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(
        isOriginAllowed({
          method,
          origin: 'https://painel.example.com',
          allowed,
        }),
      ).toBe(true)
    }
  })

  it('matches the list ignoring a trailing slash and letter case', () => {
    expect(
      isOriginAllowed({
        method: 'POST',
        origin: 'https://CAIXA.example.com',
        allowed,
      }),
    ).toBe(true)
  })

  it('refuses an unknown origin on a data-changing method', () => {
    for (const origin of ['https://evil.example', 'null']) {
      expect(isOriginAllowed({ method: 'POST', origin, allowed })).toBe(false)
    }
    // A look-alike host is not the listed one.
    expect(
      isOriginAllowed({
        method: 'DELETE',
        origin: 'https://painel.example.com.evil.example',
        allowed,
      }),
    ).toBe(false)
  })

  it('lets a request without Origin through', () => {
    expect(
      isOriginAllowed({ method: 'POST', origin: undefined, allowed }),
    ).toBe(true)
  })

  it('does not check reads', () => {
    expect(
      isOriginAllowed({
        method: 'GET',
        origin: 'https://evil.example',
        allowed,
      }),
    ).toBe(true)
  })

  it('lets the API call itself from its own host', () => {
    expect(
      isOriginAllowed({
        method: 'POST',
        origin: 'https://api.example.com',
        host: 'api.example.com',
        allowed,
      }),
    ).toBe(true)
  })
})

describe('origin guard on the app', () => {
  let app: FastifyInstance
  const listed = env.CORS_ORIGINS.length > 0 ? env.CORS_ORIGINS[0] : env.POS_URL

  beforeAll(async () => {
    app = await buildTestApp()
  })
  afterAll(async () => {
    await app.close()
  })

  it('answers 403 to a data-changing call from a foreign origin', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/sign-out',
      headers: { origin: 'https://evil.example' },
    })
    expect(res.statusCode).toBe(403)
    expect(res.headers['content-type']).toContain('application/problem+json')
  })

  it('lets an origin of the CORS list through', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/sign-out',
      headers: { origin: listed },
    })
    expect(res.statusCode).not.toBe(403)
  })

  it('lets a call without Origin through', async () => {
    const res = await app.inject({ method: 'POST', url: '/auth/sign-out' })
    expect(res.statusCode).not.toBe(403)
  })

  it('keeps health and readiness open to any origin', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { origin: 'https://evil.example' },
    })
    expect(res.statusCode).toBe(200)
  })
})
