import { describe, expect, it } from 'vitest'
import { describeDb, resetDb } from './helpers/db.js'

// Proves the guard against a live connection. The suite always runs on a
// disposable database (`*_test`), so the refusal path is covered by the name test
// (reset-db-guard.test.ts) plus a manual check against a scratch database.
describeDb('resetDb on a disposable database', () => {
  it('runs on a *_test database', async () => {
    await expect(resetDb()).resolves.toBeUndefined()
  })
})
