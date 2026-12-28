import type { FastifyRequest } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { requestMeta } from '@/modules/audit/request.js'
import { env } from '@/utils/environment.js'

const mutableEnv = env as unknown as Record<string, unknown>
const original = env.TRUST_PROXY
const fake = (headers: Record<string, string>) =>
  ({ ip: '10.0.0.1', headers }) as unknown as FastifyRequest

describe('requestMeta', () => {
  afterEach(() => {
    mutableEnv.TRUST_PROXY = original
  })

  it('behind a trusted proxy the IP is the last X-Forwarded-For entry, not a made-up first one', () => {
    mutableEnv.TRUST_PROXY = true
    const meta = requestMeta(
      fake({ 'x-forwarded-for': '1.1.1.1, 8.8.8.8', 'user-agent': 'ua' }),
    )
    expect(meta).toEqual({ ip: '8.8.8.8', userAgent: 'ua' })
  })

  it('without a trusted proxy the header is ignored', () => {
    mutableEnv.TRUST_PROXY = false
    const meta = requestMeta(fake({ 'x-forwarded-for': '1.1.1.1' }))
    expect(meta).toEqual({ ip: '10.0.0.1', userAgent: null })
  })
})
