import { beforeEach, describe, expect, it, vi } from 'vitest'

const toast = vi.hoisted(() => ({ info: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

import { watchRegistration } from '@/lib/service-worker'

const container = Object.assign(new EventTarget(), {
  controller: null as object | null,
})

beforeEach(() => {
  vi.resetAllMocks()
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: container,
  })
})

const registration = (waiting: unknown) =>
  Object.assign(new EventTarget(), {
    waiting,
    installing: null,
  }) as unknown as ServiceWorkerRegistration

describe('new version of the register', () => {
  it('says nothing on the first install', () => {
    container.controller = null
    watchRegistration(registration({ postMessage: vi.fn() }))
    expect(toast.info).not.toHaveBeenCalled()
  })

  it('waits for the cashier before swapping', () => {
    container.controller = {}
    const postMessage = vi.fn()
    watchRegistration(registration({ postMessage }))
    expect(postMessage).not.toHaveBeenCalled()
    toast.info.mock.calls[0]?.[1].action.onClick()
    expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
  })
})
