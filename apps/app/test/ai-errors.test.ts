import { describe, expect, it } from 'vitest'
import { aiErrorKey } from '@/lib/ai'
import { i18n } from './helpers/render'

const problem = (status: number, data: Record<string, unknown> = {}) => ({
  response: { status, data },
})

describe('aiErrorKey', () => {
  it.each([
    [problem(429, { code: 'quotaExceeded' }), 'quotaExceeded'],
    [problem(429, { code: 'ai:budgetExceeded' }), 'budgetExceeded'],
    [problem(429, { code: 'demoVisitorLimit' }), 'demoVisitorLimit'],
    [problem(429, { code: 'demoBudgetReached' }), 'demoBudgetReached'],
    [problem(429, { resource: 'aiDemoSpendMicroUsd' }), 'demoBudgetReached'],
    [problem(429, { resource: 'aiDemoQuestion' }), 'demoVisitorLimit'],
    [problem(429), 'quotaExceeded'],
    [problem(422), 'refused'],
    [problem(422, { code: 'notRecognized' }), 'notRecognized'],
    [problem(415), 'notAnImage'],
    [problem(413), 'tooLarge'],
    [problem(409), 'draftNotPending'],
    [problem(409, { code: 'ai:cashSessionOpen' }), 'sessionOpen'],
    [problem(502), 'invalidAnswer'],
    [problem(503), 'off'],
    [problem(503, { code: 'ai:demoDisabled' }), 'demoDisabled'],
    [problem(404, { code: 'ai:demoNotCached' }), 'demoNotCached'],
    [problem(403, { code: 'demo_action_disabled' }), 'demoActionDisabled'],
    [problem(403), 'forbidden'],
    [problem(404), 'notFound'],
    [new Error('network'), 'generic'],
  ])('maps %# to %s', (error, key) => {
    expect(aiErrorKey(error)).toBe(key)
  })

  it('has a message in every language for every key', async () => {
    const keys = [
      'quotaExceeded',
      'budgetExceeded',
      'demoVisitorLimit',
      'demoBudgetReached',
      'refused',
      'notRecognized',
      'notAnImage',
      'tooLarge',
      'draftNotPending',
      'sessionOpen',
      'invalidAnswer',
      'off',
      'demoDisabled',
      'demoNotCached',
      'demoActionDisabled',
      'priceRequired',
      'forbidden',
      'notFound',
      'generic',
    ]
    for (const lng of ['pt-BR', 'en', 'es']) {
      await i18n.changeLanguage(lng)
      for (const key of keys) {
        const text = String(i18n.t(`assistant:errors.${key}` as never))
        expect(text, `${lng}:${key}`).not.toBe(`errors.${key}`)
        expect(text.length).toBeGreaterThan(5)
      }
    }
    await i18n.changeLanguage('pt-BR')
  })
})
