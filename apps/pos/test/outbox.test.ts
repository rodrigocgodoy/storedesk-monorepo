import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  enqueueSale,
  listOutbox,
  listWholeOutbox,
  type OutboxEntry,
  removeFromOutbox,
} from '@/lib/outbox'
import { buildSaleBody } from '@/lib/sale'
import {
  getSentSale,
  isSyncing,
  resetSyncBackoff,
  syncIsDue,
  syncOutbox,
} from '@/lib/sync-outbox'

const api = vi.hoisted(() => ({ createSale: vi.fn() }))
vi.mock('@repo/api-client/hooks', () => api)

const line = {
  variantId: 'v1',
  name: 'Camiseta',
  color: null,
  size: null,
  variantName: 'M',
  unit: 'UNIT' as const,
  priceCents: 5990,
  stockMilli: 5000,
  quantityMilli: 1000,
  discountCents: 0,
  imageUrl: null,
}

const entry = (id: string, at: string, storeId = 'st'): OutboxEntry => ({
  id,
  storeId,
  createdAt: at,
  state: 'pending',
  totalCents: 5990,
  changeCents: 0,
  body: buildSaleBody({
    clientRequestId: id,
    code: `CX1-00000${id}`,
    cashSessionId: 'sess-1',
    lines: [line],
    orderDiscountCents: 0,
    payments: [{ method: 'CASH', amountCents: 5990, tenderedCents: 5990 }],
    origin: 'OFFLINE_SYNC',
    occurredAt: at,
  }),
})

const problem = (status: number, data: Record<string, unknown> = {}) =>
  Object.assign(new Error('x'), { response: { status, data } })

beforeEach(async () => {
  api.createSale.mockReset()
  for (const item of await listWholeOutbox()) await removeFromOutbox(item.id)
})

describe('outbox', () => {
  it('survives and lists oldest first, per store', async () => {
    await enqueueSale(entry('2', '2026-12-24T10:02:00Z'))
    await enqueueSale(entry('1', '2026-12-24T10:01:00Z'))
    await enqueueSale(entry('9', '2026-12-24T10:00:00Z', 'other'))
    expect((await listOutbox('st')).map(item => item.id)).toEqual(['1', '2'])
  })

  it('replays in order with the original id, code, time, session and price', async () => {
    await enqueueSale(entry('2', '2026-12-24T10:02:00Z'))
    await enqueueSale(entry('1', '2026-12-24T10:01:00Z'))
    api.createSale.mockResolvedValue({
      status: 201,
      data: { hasStockConflict: false },
    })

    const result = await syncOutbox('st')

    expect(result).toMatchObject({ sent: 2, problems: 0, stopped: false })
    expect(
      api.createSale.mock.calls.map(call => call[0].clientRequestId),
    ).toEqual(['1', '2'])
    expect(api.createSale.mock.calls[0][0]).toMatchObject({
      origin: 'OFFLINE_SYNC',
      code: 'CX1-000001',
      occurredAt: '2026-12-24T10:01:00Z',
      cashSessionId: 'sess-1',
      items: [{ variantId: 'v1', unitPriceCents: 5990 }],
    })
    expect(await listOutbox('st')).toHaveLength(0)
  })

  it('counts a stock conflict but still removes the sale', async () => {
    await enqueueSale(entry('1', '2026-12-24T10:01:00Z'))
    api.createSale.mockResolvedValue({
      status: 201,
      data: { hasStockConflict: true },
    })
    expect(await syncOutbox('st')).toMatchObject({ sent: 1, conflicts: 1 })
    expect(await listOutbox('st')).toHaveLength(0)
  })

  it('stops on a network failure and keeps everything queued', async () => {
    await enqueueSale(entry('1', '2026-12-24T10:01:00Z'))
    await enqueueSale(entry('2', '2026-12-24T10:02:00Z'))
    api.createSale.mockRejectedValue(new Error('Network Error'))
    expect(await syncOutbox('st')).toMatchObject({ sent: 0, stopped: true })
    expect(api.createSale).toHaveBeenCalledTimes(1)
    expect(await listOutbox('st')).toHaveLength(2)
  })

  it('keeps the queue on a 503 and waits longer before each new try', async () => {
    await enqueueSale(entry('1', '2026-12-24T10:01:00Z'))
    api.createSale.mockRejectedValue(problem(503))
    resetSyncBackoff()
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      await syncOutbox('st')
      expect(await listOutbox('st')).toMatchObject([{ state: 'pending' }])
      expect(syncIsDue()).toBe(false)
      vi.advanceTimersByTime(10_000)
      expect(syncIsDue()).toBe(true)
      await syncOutbox('st')
      vi.advanceTimersByTime(10_000)
      expect(syncIsDue()).toBe(false)
      expect(isSyncing()).toBe(false)
    } finally {
      vi.useRealTimers()
      resetSyncBackoff()
    }
  })

  it('reports a result once when two callers ask at the same time', async () => {
    await enqueueSale(entry('1', '2026-12-24T10:01:00Z'))
    api.createSale.mockResolvedValue({
      status: 201,
      data: { hasStockConflict: false },
    })
    const [first, second] = await Promise.all([
      syncOutbox('st'),
      syncOutbox('st'),
    ])
    expect(first.sent + second.sent).toBe(1)
  })

  it('moves a 422 sale to problems and goes on with the next', async () => {
    await enqueueSale(entry('1', '2026-12-24T10:01:00Z'))
    await enqueueSale(entry('2', '2026-12-24T10:02:00Z'))
    api.createSale
      .mockRejectedValueOnce(problem(422, { code: 'cash_session_closed' }))
      .mockResolvedValueOnce({ status: 201, data: { hasStockConflict: false } })
    expect(await syncOutbox('st')).toMatchObject({ sent: 1, problems: 1 })
    const left = await listOutbox('st')
    expect(left).toHaveLength(1)
    expect(left[0]).toMatchObject({
      id: '1',
      state: 'problem',
      problem: { status: 422, code: 'cash_session_closed' },
    })
  })

  it('does not renumber a queued sale: the server picks the number', async () => {
    await enqueueSale(entry('1', '2026-12-24T10:01:00Z'))
    api.createSale.mockResolvedValueOnce({
      status: 201,
      data: { id: 's1', code: 'C1-000101', hasStockConflict: false },
    })
    await syncOutbox('st')
    expect(api.createSale).toHaveBeenCalledTimes(1)
    expect(getSentSale('1')).toMatchObject({ code: 'C1-000101' })
  })

  it('treats the demo daily cap as a final refusal, not a retry', async () => {
    await enqueueSale(entry('1', '2026-12-24T10:01:00Z'))
    api.createSale.mockRejectedValueOnce(
      problem(429, { code: 'demo_quota_reached' }),
    )
    expect(await syncOutbox('st')).toMatchObject({
      problems: 1,
      stopped: false,
    })
    const [left] = await listOutbox('st')
    expect(left).toMatchObject({
      state: 'problem',
      problem: { status: 429, code: 'demo_quota_reached' },
    })
  })

  it('does not send problem sales again by itself', async () => {
    const bad = {
      ...entry('1', '2026-12-24T10:01:00Z'),
      state: 'problem' as const,
    }
    await enqueueSale(bad)
    expect(await syncOutbox('st')).toMatchObject({ sent: 0, stopped: false })
    expect(api.createSale).not.toHaveBeenCalled()
  })
})
