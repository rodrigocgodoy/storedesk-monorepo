import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApprovalPinCard } from '@/components/approval-pin-card'
import { render } from './helpers/render'

const mocks = vi.hoisted(() => ({
  canManage: true,
  isSet: false,
  mutateAsync: vi.fn(),
  refetch: vi.fn(),
}))

vi.mock('@/lib/use-store-role', () => ({
  useStoreRole: () => ({ canManage: mocks.canManage }),
}))
vi.mock('@/hooks/use-demo-config', () => ({
  useDemoConfig: () => null,
  useDemoMode: () => false,
}))
vi.mock('@repo/api-client/hooks', () => ({
  useGetApprovalPinStatus: () => ({
    data: { data: { isSet: mocks.isSet } },
    refetch: mocks.refetch,
  }),
  useSetApprovalPin: () => ({
    mutateAsync: mocks.mutateAsync,
    isPending: false,
  }),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

beforeEach(() => {
  mocks.canManage = true
  mocks.isSet = false
  mocks.mutateAsync.mockReset().mockResolvedValue({})
  mocks.refetch.mockReset().mockResolvedValue({})
})

describe('ApprovalPinCard', () => {
  it('stays hidden for a cashier', async () => {
    mocks.canManage = false
    await render(<ApprovalPinCard />)
    expect(screen.queryByText('PIN de aprovação do caixa')).toBeNull()
  })

  it('refuses a short PIN and saves a valid one', async () => {
    await render(<ApprovalPinCard />)
    const button = screen.getByRole('button', { name: 'Salvar PIN' })
    await userEvent.type(screen.getByLabelText('Novo PIN'), '12')
    expect(button).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Novo PIN'), '34')
    await userEvent.click(button)
    await waitFor(() =>
      expect(mocks.mutateAsync).toHaveBeenCalledWith({ data: { pin: '1234' } }),
    )
  })

  it('offers to change an existing PIN', async () => {
    mocks.isSet = true
    await render(<ApprovalPinCard />)
    expect(screen.getByText('PIN definido.')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Trocar PIN' }),
    ).toBeInTheDocument()
  })

  it.each([
    ['PIN atual', '1111', { currentPin: '1111' }],
    ['Senha da conta', 'secret-pass', { password: 'secret-pass' }],
  ])('proves a change of PIN with %s', async (label, value, proof) => {
    mocks.isSet = true
    await render(<ApprovalPinCard />)
    const button = screen.getByRole('button', { name: 'Trocar PIN' })
    await userEvent.type(screen.getByLabelText('Novo PIN'), '2222')
    expect(button).toBeDisabled()
    if (label === 'Senha da conta') {
      await userEvent.click(
        screen.getByRole('button', { name: 'Usar a senha da conta' }),
      )
    }
    await userEvent.type(screen.getByLabelText(label), value)
    await userEvent.click(button)
    await waitFor(() =>
      expect(mocks.mutateAsync).toHaveBeenCalledWith({
        data: { pin: '2222', ...proof },
      }),
    )
  })

  it.each([
    [false, 'PIN atual incorreto.'],
    [true, 'Senha incorreta.'],
  ])('names the wrong proof (password: %s)', async (usePassword, text) => {
    mocks.isSet = true
    mocks.mutateAsync.mockRejectedValue({
      response: {
        status: 403,
        data: { code: 'approval_pin_confirmation_invalid' },
      },
    })
    await render(<ApprovalPinCard />)
    if (usePassword) {
      await userEvent.click(
        screen.getByRole('button', { name: 'Usar a senha da conta' }),
      )
    }
    await userEvent.type(
      screen.getByLabelText(usePassword ? 'Senha da conta' : 'PIN atual'),
      '9999',
    )
    await userEvent.type(screen.getByLabelText('Novo PIN'), '2222')
    await userEvent.click(screen.getByRole('button', { name: 'Trocar PIN' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
  })
})
