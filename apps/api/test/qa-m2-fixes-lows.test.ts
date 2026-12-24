import Fastify from 'fastify'
import { describe, expect, it } from 'vitest'
import { isRestrictedCirculation } from '@/modules/barcodes/gtin.js'
import { SlidingWindow } from '@/modules/barcodes/rate-window.js'
import { sniffImageType } from '@/modules/storage/service.js'
import { DomainError } from '@/utils/domain-error.js'
import { registerErrorHandler } from '@/utils/error-handler.js'

describe('QA M2 fixes (no database)', () => {
  it('L5: a UPC-A starting with 02 is looked up, number system 2 is not', () => {
    expect(isRestrictedCirculation('028400090896')).toBe(false)
    expect(isRestrictedCirculation('0028400090896')).toBe(false)
    expect(isRestrictedCirculation('212345678905')).toBe(true)
    expect(isRestrictedCirculation('0212345678905')).toBe(true)
  })

  it('L7: the window tells when to come back', () => {
    const w = new SlidingWindow(60_000)
    expect(w.take('k', 1, 1_000)).toBe(true)
    expect(w.take('k', 1, 21_000)).toBe(false)
    expect(w.retryAfterSeconds('k', 21_000)).toBe(40)
    expect(w.retryAfterSeconds('other', 21_000)).toBe(0)
  })

  it('L7: a domain refusal with retryAfterSeconds sets the Retry-After header', async () => {
    const app = Fastify()
    registerErrorHandler(app)
    app.get('/x', async () => {
      throw new DomainError(429, 'barcode:rateLimited', {
        retryAfterSeconds: 12,
      })
    })
    const res = await app.inject({ method: 'GET', url: '/x' })
    expect(res.statusCode).toBe(429)
    expect(res.headers['retry-after']).toBe('12')
  })

  it('M1: images are told by their first bytes, not by their name', () => {
    const png = Uint8Array.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0,
    ])
    const jpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0])
    const webp = new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ')
    const text = new TextEncoder().encode('not an image at all')
    expect(sniffImageType(png)).toBe('png')
    expect(sniffImageType(jpg)).toBe('jpg')
    expect(sniffImageType(webp)).toBe('webp')
    expect(sniffImageType(text)).toBeNull()
    expect(sniffImageType(new Uint8Array())).toBeNull()
  })
})
