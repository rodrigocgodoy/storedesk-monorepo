import { screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OfflineReconnect } from '@/components/shared/offline-reconnect'
import { render } from './helpers/render'

const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  $store: { notify: vi.fn() },
}))
vi.mock('@repo/utils/auth-client', () => ({ authClient: auth }))
vi.mock('@tanstack/react-router', () => ({
  useRouter: () => ({ navigate: vi.fn() }),
}))
const toast = vi.hoisted(() => ({ warning: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

beforeEach(() => vi.resetAllMocks())

describe('back from an offline start', () => {
  it('lets the real session take over in place', async () => {
    auth.getSession.mockResolvedValue({ data: { user: {} }, error: null })
    await render(<OfflineReconnect />)
    await waitFor(() =>
      expect(auth.$store.notify).toHaveBeenCalledWith('$sessionSignal'),
    )
    expect(toast.warning).not.toHaveBeenCalled()
  })

  it('asks to sign in again, without leaving the screen', async () => {
    auth.getSession.mockResolvedValue({ data: null, error: null })
    await render(<OfflineReconnect />)
    await waitFor(() => expect(toast.warning).toHaveBeenCalled())
    expect(toast.warning.mock.calls[0]?.[0]).toContain('Entre de novo')
    expect(screen.queryByRole('heading')).toBeNull()
  })
})
