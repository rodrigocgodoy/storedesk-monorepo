import { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ getSession: vi.fn(), signOut: vi.fn() }))
vi.mock('@repo/utils/auth-client', () => ({ authClient: auth }))

import {
  cashSessionSnapshotKey,
  clearOperator,
  clearSignOutPending,
  isSignOutPending,
  loadOfflineOperator,
  markSignOutPending,
  type Operator,
  saveOperator,
} from '@/lib/offline-session'
import { saveSnapshot } from '@/lib/outbox'
import { ensureSession, readSession } from '@/lib/session'

const operator: Operator = {
  userId: 'u1',
  userName: 'Ana',
  storeId: 'st',
  storeName: 'Loja',
  role: 'cashier',
  expiresAt: '2999-01-01T00:00:00.000Z',
}

beforeEach(async () => {
  vi.resetAllMocks()
  clearSignOutPending()
  await clearOperator()
  await saveSnapshot(cashSessionSnapshotKey('st'), { id: 's1' })
})

describe('who may open the cashier with no connection', () => {
  it('a signed-in operator with an open cash session', async () => {
    await saveOperator(operator)
    expect(await loadOfflineOperator()).toEqual(operator)
  })

  it('nobody on a device that never had an operator', async () => {
    expect(await loadOfflineOperator()).toBeNull()
  })

  it('nobody once the cash session was closed', async () => {
    await saveOperator(operator)
    await saveSnapshot(cashSessionSnapshotKey('st'), null)
    expect(await loadOfflineOperator()).toBeNull()
  })

  it('nobody after the server session expired', async () => {
    await saveOperator({ ...operator, expiresAt: '2000-01-01T00:00:00.000Z' })
    expect(await loadOfflineOperator()).toBeNull()
  })

  it('nobody after a sign-out', async () => {
    await saveOperator(operator)
    markSignOutPending()
    expect(await loadOfflineOperator()).toBeNull()
  })
})

describe('session check', () => {
  const fast = { retries: 0, delayMs: 1 }

  it.each([
    [0, true],
    [502, true],
    [504, true],
    [429, false],
    [500, false],
  ])('status %i means unreachable: %s', async (status, unreachable) => {
    await expect(
      readSession(async () => ({ data: null, error: { status } }), fast),
    ).rejects.toMatchObject({ unreachable })
  })

  it('treats a request that hangs as no network', async () => {
    await expect(
      readSession(() => new Promise<never>(() => {}), {
        ...fast,
        timeoutMs: 5,
      }),
    ).rejects.toMatchObject({ unreachable: true })
  })

  it('a real "no session" forgets the saved operator', async () => {
    await saveOperator(operator)
    auth.getSession.mockResolvedValue({ data: null, error: null })
    await ensureSession(new QueryClient())
    expect(await loadOfflineOperator()).toBeNull()
  })

  it('finishes a sign-out made offline before trusting any session', async () => {
    markSignOutPending()
    auth.signOut.mockResolvedValue({ error: null })
    const session = await ensureSession(new QueryClient())
    expect(session.data).toBeNull()
    expect(auth.signOut).toHaveBeenCalled()
    expect(auth.getSession).not.toHaveBeenCalled()
    expect(isSignOutPending()).toBe(false)
  })

  it('stays signed out while that sign-out cannot reach the API', async () => {
    markSignOutPending()
    auth.signOut.mockRejectedValue(new TypeError('fetch failed'))
    const session = await ensureSession(new QueryClient())
    expect(session.data).toBeNull()
    expect(isSignOutPending()).toBe(true)
  })
})
