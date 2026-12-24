import { axiosInstance } from '@repo/api-client/setup'
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { useConnected } from '@/hooks/use-online-status'
import { resetReachability, watchReachability } from '@/lib/reachability'

type Adapter = NonNullable<typeof axiosInstance.defaults.adapter>

function answer(status: number | null) {
  axiosInstance.defaults.adapter = (async config => {
    if (status === null) throw { code: 'ERR_NETWORK', message: 'Network Error' }
    const response = { data: {}, status, statusText: '', headers: {}, config }
    if (status >= 400) throw { code: 'ERR_BAD_RESPONSE', response }
    return response
  }) as Adapter
}

const ask = () => act(() => axiosInstance.get('/x').catch(() => undefined))

beforeAll(() => watchReachability())
afterEach(() => act(() => resetReachability()))

describe('API reachability', () => {
  it('goes offline when a request gets no answer and back on any answer', async () => {
    const { result } = renderHook(() => useConnected())
    expect(result.current).toBe(true)

    answer(null)
    await ask()
    expect(result.current).toBe(false)

    answer(500)
    await ask()
    expect(result.current).toBe(true)
  })

  it('counts gateway errors as offline', async () => {
    const { result } = renderHook(() => useConnected())
    for (const status of [502, 503, 504]) {
      answer(200)
      await ask()
      answer(status)
      await ask()
      expect(result.current).toBe(false)
    }
  })

  it('stays online when the API refuses with an error status', async () => {
    const { result } = renderHook(() => useConnected())
    answer(403)
    await ask()
    expect(result.current).toBe(true)
  })
})
