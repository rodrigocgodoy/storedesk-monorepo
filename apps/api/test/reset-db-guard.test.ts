import { describe, expect, it } from 'vitest'
import { isDisposableDbName } from './helpers/db.js'

describe('resetDb safety guard', () => {
  it('only accepts *_test and *_e2e database names', () => {
    for (const ok of ['storedesk_test', 'storedesk_e2e', 'x_test'])
      expect(isDisposableDbName(ok)).toBe(true)
    for (const bad of [
      'storedesk',
      'storedesk_prod',
      'test',
      'testing',
      'storedesk_test_backup',
      '',
    ])
      expect(isDisposableDbName(bad)).toBe(false)
  })
})
