import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { i18n, render } from './helpers/render'

/**
 * Demo guard (back office): demo buttons on the login, the manager PIN, and
 * every closed action turned into "Desligado na demonstração". Three states of
 * `GET /demo/config`: on, off and a failed call (screens stay as they were).
 */

const mocks = vi.hoisted(() => ({
  demo: { state: 'on' as 'on' | 'off' | 'error' },
  signIn: vi.fn(),
  mutateAsync: vi.fn(),
  canManage: true,
}))

vi.mock('@tanstack/react-router', async () =>
  (await import('./helpers/router')).routerMock(),
)
vi.mock('@repo/utils/auth-client', () => ({
  authClient: {
    signIn: { email: mocks.signIn, social: vi.fn() },
    signUp: { email: vi.fn() },
    useSession: () => ({ data: { user: { name: 'Demo', image: null } } }),
    organization: {
      listTeams: async () => ({ data: [] }),
      listTeamMembers: async () => ({ data: [] }),
      createTeam: vi.fn(),
    },
  },
}))
vi.mock('@/lib/use-store-role', () => ({
  useStoreRole: () => ({ canManage: mocks.canManage }),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@repo/api-client/hooks', () => ({
  // The sign-in page also carries the demo AI widget; here it is off.
  useGetAiDemoQuestions: () => ({
    isPending: false,
    isError: false,
    data: { data: { enabled: false } },
  }),
  useAskAiDemo: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useGetDemoConfig: () => {
    if (mocks.demo.state === 'error') return { data: undefined, isError: true }
    if (mocks.demo.state === 'off')
      return {
        data: { data: { enabled: false, accounts: [], managerPin: null } },
      }
    return {
      data: {
        data: {
          enabled: true,
          managerPin: '2468',
          accounts: [
            { role: 'owner', email: 'owner@demo.test', password: 'pw-owner-1' },
            {
              role: 'manager',
              email: 'manager@demo.test',
              password: 'pw-manager-1',
            },
            {
              role: 'cashier',
              email: 'cashier@demo.test',
              password: 'pw-cashier-1',
            },
          ],
        },
      },
    }
  },
  useGetApprovalPinStatus: () => ({
    data: { data: { isSet: true } },
    refetch: vi.fn(),
  }),
  useSetApprovalPin: () => ({
    mutateAsync: mocks.mutateAsync,
    isPending: false,
  }),
  useCreateAvatarUpload: () => ({ mutateAsync: vi.fn() }),
}))

const { LoginForm } = await import('@/components/auth/login-form')
const { ApprovalPinCard } = await import('@/components/approval-pin-card')
const { AvatarUpload } = await import('@/components/avatar-upload')
const { TeamsSection } = await import('@/components/teams-section')

beforeEach(() => {
  mocks.demo.state = 'on'
  mocks.canManage = true
  mocks.signIn.mockReset().mockResolvedValue({ error: null })
  mocks.mutateAsync.mockReset()
})

describe('login in the demo', () => {
  it('offers the three demo accounts, the notice and the manager PIN', async () => {
    await render(<LoginForm />)
    const block = screen.getByTestId('demo-login')
    expect(block).toHaveTextContent(
      'Loja de demonstração: os dados voltam ao início todo dia.',
    )
    expect(block).toHaveTextContent('PIN do gerente na demonstração: 2468')
    expect(
      screen.getByRole('button', { name: 'Entrar como dono' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Entrar como gerente' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Entrar como caixa' }),
    ).toBeInTheDocument()
  })

  it('hides sign up and "forgot password"', async () => {
    await render(<LoginForm />)
    expect(screen.queryByRole('tab', { name: /Criar conta/ })).toBeNull()
    expect(screen.queryByText(/Esqueceu sua senha/i)).toBeNull()
  })

  it('hides Google sign-in, which the demo server refuses', async () => {
    await render(<LoginForm />)
    expect(screen.queryByRole('button', { name: /Google/ })).toBeNull()
    expect(screen.queryByText(/crie sua conta/i)).toBeNull()
  })

  it('signs in with the account of the button', async () => {
    await render(<LoginForm />)
    await userEvent.click(
      screen.getByRole('button', { name: 'Entrar como caixa' }),
    )
    await waitFor(() =>
      expect(mocks.signIn).toHaveBeenCalledWith({
        email: 'cashier@demo.test',
        password: 'pw-cashier-1',
      }),
    )
  })

  it('writes the notice in English and Spanish', async () => {
    await render(<LoginForm />)
    await i18n.changeLanguage('en')
    expect(await screen.findByText(/Demo store: the data resets/)).toBeVisible()
    expect(
      screen.getByRole('button', { name: 'Sign in as manager' }),
    ).toBeVisible()
    await i18n.changeLanguage('es')
    expect(await screen.findByText(/Tienda de demostración/)).toBeVisible()
    expect(
      screen.getByRole('button', { name: 'Entrar como cajero' }),
    ).toBeVisible()
  })

  it.each([
    'off',
    'error',
  ] as const)('changes nothing when the demo is %s', async state => {
    mocks.demo.state = state
    await render(<LoginForm />)
    expect(screen.queryByTestId('demo-login')).toBeNull()
    expect(screen.queryByRole('button', { name: /Entrar como/ })).toBeNull()
    expect(screen.getByRole('tab', { name: /Criar conta/ })).toBeInTheDocument()
    expect(screen.getByText(/Esqueceu sua senha/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Google/ })).toBeInTheDocument()
  })
})

describe('closed actions in the demo', () => {
  it('turns the PIN change off and shows the manager PIN', async () => {
    await render(<ApprovalPinCard />)
    expect(screen.getByTestId('demo-pin')).toHaveTextContent('2468')
    expect(screen.getByTestId('demo-off')).toHaveTextContent(
      'Desligado na demonstração',
    )
    await userEvent.type(screen.getByLabelText('PIN atual'), '2468')
    await userEvent.type(screen.getByLabelText('Novo PIN'), '1357')
    expect(screen.getByRole('button', { name: 'Trocar PIN' })).toBeDisabled()
    expect(mocks.mutateAsync).not.toHaveBeenCalled()
  })

  it('turns the photo upload off', async () => {
    await render(<AvatarUpload />)
    expect(screen.getByRole('button', { name: /foto/i })).toBeDisabled()
    expect(screen.getByTestId('demo-off')).toBeVisible()
  })

  it('turns team creation off', async () => {
    await render(<TeamsSection members={[]} />)
    await userEvent.type(screen.getByRole('textbox'), 'Vendas')
    expect(screen.getByRole('button', { name: 'Criar time' })).toBeDisabled()
    expect(screen.getByTestId('demo-off')).toBeVisible()
  })

  it.each([
    'off',
    'error',
  ] as const)('leaves everything on when the demo is %s', async state => {
    mocks.demo.state = state
    await render(<ApprovalPinCard />)
    expect(screen.queryByTestId('demo-off')).toBeNull()
    expect(screen.queryByTestId('demo-pin')).toBeNull()
    await userEvent.type(screen.getByLabelText('PIN atual'), '2468')
    await userEvent.type(screen.getByLabelText('Novo PIN'), '1357')
    expect(screen.getByRole('button', { name: 'Trocar PIN' })).toBeEnabled()
  })

  it('says "Turned off in the demo" in English', async () => {
    await render(<AvatarUpload />)
    await i18n.changeLanguage('en')
    expect(await screen.findByText('Turned off in the demo')).toBeVisible()
  })
})
