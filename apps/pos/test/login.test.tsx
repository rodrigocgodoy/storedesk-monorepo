import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LoginForm } from '@/components/auth/login-form'
import { render } from './helpers/render'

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
const toast = vi.hoisted(() => ({ error: vi.fn(), dismiss: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

async function signIn() {
  const user = userEvent.setup()
  await render(<LoginForm />)
  await user.type(screen.getByLabelText('E-mail'), 'ana@example.com')
  await user.type(screen.getByLabelText('Senha'), 'password123')
  await user.click(screen.getByRole('button', { name: 'Entrar' }))
}

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  auth.signIn.email.mockResolvedValue({ error: null })
  auth.signOut.mockResolvedValue({ error: null })
})

describe('signing in', () => {
  it('reads the session and stores again before leaving', async () => {
    await signIn()
    await waitFor(() => expect(push).toHaveBeenCalledWith('/'))
    for (const signal of ['$sessionSignal', '$listOrg', '$activeOrgSignal']) {
      expect(auth.$store.notify).toHaveBeenCalledWith(signal)
    }
  })

  it('ends the session signed out of offline before the new one', async () => {
    localStorage.setItem('storedesk-pos:sign-out-pending', '1')
    await signIn()
    await waitFor(() => expect(push).toHaveBeenCalled())
    expect(auth.signOut.mock.invocationCallOrder[0]).toBeLessThan(
      auth.signIn.email.mock.invocationCallOrder[0] ?? 0,
    )
  })

  it('does not sign in while the old session cannot be ended', async () => {
    localStorage.setItem('storedesk-pos:sign-out-pending', '1')
    auth.signOut.mockRejectedValue(new Error('offline'))
    await signIn()
    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(auth.signIn.email).not.toHaveBeenCalled()
  })
})
