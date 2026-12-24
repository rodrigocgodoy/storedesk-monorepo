import { screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SalePage } from '@/components/sale/sale-page'
import { render } from './helpers/render'

const auth = vi.hoisted(() => ({
  useListOrganizations: vi.fn(),
  useActiveOrganization: vi.fn(),
  useActiveMember: vi.fn(),
  useSession: vi.fn(),
  organization: { setActive: vi.fn() },
  $store: { notify: vi.fn() },
}))
vi.mock('@repo/utils/auth-client', () => ({ authClient: auth }))
const api = vi.hoisted(() => ({ getCurrentCashSession: vi.fn() }))
vi.mock('@repo/api-client/hooks', () => api)
vi.mock('@/components/cash/open-session', () => ({
  OpenSession: () => <h1>Caixa fechado</h1>,
}))

const idle = { data: null, isPending: false, error: null }

beforeEach(() => {
  vi.resetAllMocks()
  auth.useListOrganizations.mockReturnValue(idle)
  auth.useActiveOrganization.mockReturnValue(idle)
  auth.useActiveMember.mockReturnValue(idle)
  auth.useSession.mockReturnValue(idle)
})

describe('finding the store', () => {
  it('does not say "no store" while the list was not read', async () => {
    await render(<SalePage />)
    expect(screen.getByText('Carregando a loja…')).toBeInTheDocument()
  })

  it('says "no store" only for an empty list', async () => {
    auth.useListOrganizations.mockReturnValue({ ...idle, data: [] })
    await render(<SalePage />)
    expect(screen.getByText(/não participa de nenhuma loja/)).toBeVisible()
  })
})

describe('the cash session read', () => {
  it('leaves "loading" and comes back by itself when the API recovers', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      auth.useActiveOrganization.mockReturnValue({
        ...idle,
        data: { id: 'st', name: 'Loja' },
      })
      // The read timed out; the next one is answered.
      api.getCurrentCashSession
        .mockRejectedValueOnce(Object.assign(new Error('timeout'), {}))
        .mockRejectedValue({
          response: {
            status: 404,
            data: { code: 'cash_session_none_open' },
          },
        })
      await render(<SalePage />)
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Não foi possível carregar o caixa',
      )
      await vi.advanceTimersByTimeAsync(9_000)
      expect(await screen.findByText('Caixa fechado')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })
})
