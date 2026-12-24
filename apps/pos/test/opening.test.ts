import { axiosInstance } from '@repo/api-client/setup'
import { QueryClient } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OPENING_DEADLINE_MS } from '@/lib/deadline'
import { saveSnapshot } from '@/lib/outbox'
import { savedFirst } from '@/lib/saved-first'
import { onSessionEnded, watchUnauthorized } from '@/lib/session-ended'

afterEach(() => vi.useRealTimers())

describe('a server that accepts and does not answer', () => {
  it('shows the saved copy after the deadline and takes the late answer', async () => {
    await saveSnapshot('k1', 'saved')
    const client = new QueryClient()
    let answer: (value: string) => void = () => {}
    const fetch = () =>
      new Promise<string>(resolve => {
        answer = resolve
      })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const read = savedFirst({ client, queryKey: ['a'], snapshot: 'k1', fetch })
    await vi.advanceTimersByTimeAsync(OPENING_DEADLINE_MS + 100)
    await expect(read).resolves.toBe('saved')
    answer('fresh')
    await vi.waitFor(() => expect(client.getQueryData(['a'])).toBe('fresh'))
  })

  it('waits for the server when nothing was saved', async () => {
    const client = new QueryClient()
    await expect(
      savedFirst({
        client,
        queryKey: ['b'],
        snapshot: 'nothing',
        fetch: async () => 'fresh',
      }),
    ).resolves.toBe('fresh')
  })
})

describe('a 401 from any request', () => {
  it('says the session ended, and a 403 does not', async () => {
    const ended = vi.fn()
    const stop = onSessionEnded(ended)
    watchUnauthorized()
    const answering = (status: number) =>
      axiosInstance.get('/x', {
        adapter: async config => {
          throw Object.assign(new Error('no'), { config, response: { status } })
        },
      })
    await expect(answering(403)).rejects.toThrow()
    expect(ended).not.toHaveBeenCalled()
    await expect(answering(401)).rejects.toThrow()
    expect(ended).toHaveBeenCalled()
    stop()
  })
})
