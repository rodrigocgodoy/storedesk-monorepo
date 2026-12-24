import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LoginForm } from '@/components/auth/login-form'
import { ApprovalDialog } from '@/components/shared/approval-dialog'
import { render } from './helpers/render'

const api = vi.hoisted(() => ({ getDemoConfig: vi.fn() }))
vi.mock('@repo/api-client/hooks', () => api)
const online = vi.hoisted(() => ({ connected: true }))
vi.mock('@/hooks/use-online-status', () => ({
  useConnected: () => online.connected,
  useOnlineStatus: () => online.connected,
}))
const auth = vi.hoisted(() => ({
  signIn: { email: vi.fn() },
  signOut: vi.fn(),
  $store: { notify: vi.fn() },
}))
vi.mock('@repo/utils/auth-client', () => ({ authClient: auth }))
const push = vi.hoisted(() => vi.fn())
vi.mock('@tanstack/react-router', () => ({
  useRouter: () => ({ history: { push } }),
  useSearch: () => ({}),
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), dismiss: vi.fn() } }))

const on = {
  data: {
    enabled: true,
    managerPin: '2468',
    accounts: [
      { role: 'owner', email: 'dono@demo.test', password: 'owner-pass-1' },
      { role: 'cashier', email: 'caixa@demo.test', password: 'cash-pass-1' },
    ],
  },
}

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  online.connected = true
  auth.signIn.email.mockResolvedValue({ error: null })
  auth.signOut.mockResolvedValue({ error: null })
})

describe('demo login at the register', () => {
  it('shows the buttons, the notice and the manager PIN when the demo is on', async () => {
    api.getDemoConfig.mockResolvedValue(on)
    await render(<LoginForm />)
    expect(
      await screen.findByRole('button', { name: 'Entrar como dono' }),
    ).toBeVisible()
    expect(
      screen.getByRole('button', { name: 'Entrar como caixa' }),
    ).toBeVisible()
    expect(
      screen.getByText(
        'Loja de demonstração: os dados voltam ao início todo dia.',
      ),
    ).toBeVisible()
    expect(screen.getByText(/2468/)).toBeVisible()
  })

  it('signs in with the account the server gave for each button', async () => {
    api.getDemoConfig.mockResolvedValue(on)
    await render(<LoginForm />)
    await userEvent.click(
      await screen.findByRole('button', { name: 'Entrar como caixa' }),
    )
    await waitFor(() =>
      expect(auth.signIn.email).toHaveBeenCalledWith({
        email: 'caixa@demo.test',
        password: 'cash-pass-1',
      }),
    )
    await waitFor(() => expect(push).toHaveBeenCalledWith('/'))
  })

  it('shows nothing when the demo is off', async () => {
    api.getDemoConfig.mockResolvedValue({
      data: { enabled: false, accounts: [], managerPin: null },
    })
    await render(<LoginForm />)
    await waitFor(() => expect(api.getDemoConfig).toHaveBeenCalled())
    expect(screen.queryByTestId('demo-login')).toBeNull()
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeVisible()
  })

  it('shows nothing when the call fails and the normal login still works', async () => {
    api.getDemoConfig.mockRejectedValue(new Error('down'))
    await render(<LoginForm />)
    await waitFor(() => expect(api.getDemoConfig).toHaveBeenCalled())
    expect(screen.queryByTestId('demo-login')).toBeNull()
    await userEvent.type(screen.getByLabelText('E-mail'), 'ana@example.com')
    await userEvent.type(screen.getByLabelText('Senha'), 'password123')
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    await waitFor(() => expect(auth.signIn.email).toHaveBeenCalled())
  })

  it('does not even ask offline: the login needs the server', async () => {
    online.connected = false
    api.getDemoConfig.mockResolvedValue(on)
    await render(<LoginForm />)
    expect(screen.queryByTestId('demo-login')).toBeNull()
    expect(api.getDemoConfig).not.toHaveBeenCalled()
  })
})

describe('demo hint in the PIN dialog', () => {
  const dialog = () => (
    <ApprovalDialog
      open
      reason="return"
      onSubmit={vi.fn()}
      onCancel={vi.fn()}
    />
  )

  it('tells the visitor the manager PIN', async () => {
    api.getDemoConfig.mockResolvedValue(on)
    await render(dialog())
    expect(await screen.findByTestId('demo-pin-hint')).toHaveTextContent('2468')
  })

  it('has no hint outside the demo', async () => {
    api.getDemoConfig.mockResolvedValue({
      data: { enabled: false, accounts: [], managerPin: null },
    })
    await render(dialog())
    await waitFor(() => expect(api.getDemoConfig).toHaveBeenCalled())
    expect(screen.queryByTestId('demo-pin-hint')).toBeNull()
  })
})
