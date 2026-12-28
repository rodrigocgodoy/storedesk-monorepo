import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CashDialog } from '@/components/cash/cash-dialog'
import { OpenSession } from '@/components/cash/open-session'
import { render } from './helpers/render'

const api = vi.hoisted(() => ({
  openCashSession: vi.fn(),
  addCashMovement: vi.fn(),
  closeCashSession: vi.fn(),
  getCurrentCashSession: vi.fn(),
  listRegisters: vi.fn(),
  createSale: vi.fn(),
}))
vi.mock('@repo/api-client/hooks', () => api)
const auth = vi.hoisted(() => ({
  useActiveMember: vi.fn(),
  useListOrganizations: vi.fn(),
  useActiveOrganization: vi.fn(),
  useSession: vi.fn(),
  organization: { setActive: vi.fn() },
  getSession: vi.fn(),
  signOut: vi.fn(),
  $store: { notify: vi.fn() },
}))
vi.mock('@repo/utils/auth-client', () => ({ authClient: auth }))
const navigate = vi.hoisted(() => vi.fn())
vi.mock('@tanstack/react-router', () => ({
  useRouter: () => ({ navigate }),
}))

const session = {
  id: 's1',
  registerCode: 'CX1',
  registerName: 'Caixa 1',
  openedAt: '2026-12-24T10:00:00Z',
  openingFloatCents: 10000,
  openedBy: 'Ana',
}

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  auth.useActiveMember.mockReturnValue({ data: { role: 'cashier' } })
  auth.signOut.mockResolvedValue({ error: null })
  auth.useListOrganizations.mockReturnValue({
    data: [
      { id: 'st', name: 'Own Store' },
      { id: 'st2', name: 'Trama Moda' },
    ],
  })
  auth.useActiveOrganization.mockReturnValue({
    data: { id: 'st', name: 'Own Store' },
  })
  auth.useSession.mockReturnValue({ data: { user: { name: 'Operator' } } })
  api.listRegisters.mockResolvedValue({ data: { items: [] } })
})

describe('opening the cash session', () => {
  it('sends the float in cents', async () => {
    api.openCashSession.mockResolvedValue({ data: {} })
    await render(<OpenSession storeId="st" />)
    const field = screen.getByLabelText('Troco inicial')
    await userEvent.clear(field)
    await userEvent.type(field, '150,50')
    await userEvent.click(screen.getByRole('button', { name: 'Abrir caixa' }))
    await waitFor(() =>
      expect(api.openCashSession).toHaveBeenCalledWith({
        openingFloatCents: 15050,
      }),
    )
  })

  it('shows the amount that will be saved while typing', async () => {
    await render(<OpenSession storeId="st" />)
    const field = screen.getByLabelText('Troco inicial')
    await userEvent.clear(field)
    await userEvent.type(field, '100')
    expect((field as HTMLInputElement).value).toBe('1,00')
    expect(screen.getByText(/Será gravado: R\$\s1,00/)).toBeTruthy()
    await userEvent.type(field, '00')
    expect(screen.getByText(/Será gravado: R\$\s100,00/)).toBeTruthy()
  })

  it('asks for an amount when the field is empty', async () => {
    await render(<OpenSession storeId="st" />)
    await userEvent.clear(screen.getByLabelText('Troco inicial'))
    expect(screen.getByText('Informe o valor para continuar.')).toBeTruthy()
  })

  it('explains a register that is busy', async () => {
    api.openCashSession.mockRejectedValue({
      response: { status: 409, data: { code: 'cash_register_busy' } },
    })
    await render(<OpenSession storeId="st" />)
    await userEvent.click(screen.getByRole('button', { name: 'Abrir caixa' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'aberto por outra pessoa',
    )
  })

  it('lets the operator open another register when theirs is busy', async () => {
    api.listRegisters.mockResolvedValue({
      data: {
        items: [
          { id: 'r1', code: 'CX1', name: 'Caixa 1', isActive: true },
          { id: 'r2', code: 'CX2', name: 'Caixa 2', isActive: true },
          { id: 'r3', code: 'CX3', name: 'Caixa velho', isActive: false },
        ],
      },
    })
    api.openCashSession
      .mockRejectedValueOnce({
        response: { status: 409, data: { code: 'cash_register_busy' } },
      })
      .mockResolvedValue({ data: {} })
    await render(<OpenSession storeId="st" />)
    // No picker while nothing is busy.
    expect(screen.queryByLabelText('Abrir em outro caixa')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Abrir caixa' }))
    const picker = await screen.findByLabelText('Abrir em outro caixa')
    // Inactive registers are not offered.
    expect(screen.queryByRole('option', { name: /CX3/ })).toBeNull()
    await userEvent.selectOptions(picker, 'r2')
    await userEvent.click(screen.getByRole('button', { name: 'Abrir caixa' }))
    await waitFor(() =>
      expect(api.openCashSession).toHaveBeenLastCalledWith({
        openingFloatCents: 0,
        registerId: 'r2',
      }),
    )
  })

  it('names the active store and lets an operator switch before opening', async () => {
    await render(<OpenSession storeId="st" />)
    const menu = within(screen.getByTestId('open-session-store'))
    expect(menu.getByText('Own Store')).toBeInTheDocument()
    await userEvent.click(menu.getByRole('button'))
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Trama Moda' }),
    )
    expect(auth.organization.setActive).toHaveBeenCalledWith({
      organizationId: 'st2',
    })
  })

  it('warns about the highest opening float and does not send it', async () => {
    await render(<OpenSession storeId="st" />)
    const field = screen.getByLabelText('Troco inicial')
    await userEvent.clear(field)
    await userEvent.type(field, '1000000,01')
    expect(screen.getByRole('alert')).toHaveTextContent(
      'O valor máximo é R$ 1.000.000,00',
    )
    expect(screen.getByRole('button', { name: 'Abrir caixa' })).toBeDisabled()
    await userEvent.clear(field)
    await userEvent.type(field, '1000000,00')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('button', { name: 'Abrir caixa' })).toBeEnabled()
  })

  it.each([
    502, 503, 504,
  ])('asks for internet when a gateway answers %s', async status => {
    api.openCashSession.mockRejectedValue({ response: { status } })
    await render(<OpenSession storeId="st" />)
    await userEvent.click(screen.getByRole('button', { name: 'Abrir caixa' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/internet/i)
  })

  const busy = (holder?: object) => ({
    response: { status: 409, data: { code: 'cash_register_busy', holder } },
  })
  const openedAt = '2026-12-24T11:00:00.000Z'

  it.each([
    ['Bia', /Caixa CX1 está aberto por Bia desde 24\/12/],
    ['', /Caixa CX1 está aberto por outra pessoa desde 24\/12/],
  ])('says who has the register and since when (%s)', async (name, text) => {
    api.openCashSession.mockRejectedValue(
      busy({ name, openedAt, registerCode: 'CX1' }),
    )
    await render(<OpenSession storeId="st" />)
    await userEvent.click(screen.getByRole('button', { name: 'Abrir caixa' }))
    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Peça ao gerente')
  })

  it('tells a manager where to close it', async () => {
    auth.useActiveMember.mockReturnValue({ data: { role: 'manager' } })
    api.openCashSession.mockRejectedValue(busy())
    await render(<OpenSession storeId="st" />)
    await userEvent.click(screen.getByRole('button', { name: 'Abrir caixa' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'na retaguarda, em Caixas',
    )
  })

  it('lets the person sign out without opening the register', async () => {
    await render(<OpenSession storeId="st" />)
    await userEvent.click(screen.getByRole('button', { name: 'Sair' }))
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/login' }))
    expect(auth.signOut).toHaveBeenCalled()
  })
})

describe('closing the register', () => {
  it('confirms the close on the opening screen the register falls back to', async () => {
    api.closeCashSession.mockResolvedValue({ data: {} })
    await render(
      <CashDialog storeId="st" session={session} open onOpenChange={vi.fn()} />,
    )
    await userEvent.click(screen.getByRole('tab', { name: 'Fechar caixa' }))
    await userEvent.type(
      screen.getByLabelText('Dinheiro contado na gaveta'),
      '10000',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Fechar caixa' }))
    await userEvent.click(
      await screen.findByRole('button', { name: 'Confirmar fechamento' }),
    )
    await waitFor(() => expect(api.closeCashSession).toHaveBeenCalled())
    // The session is gone: the sale screen (and this dialog) is replaced.
    await render(<OpenSession storeId="st" />)
    expect(await screen.findByTestId('register-closed')).toHaveTextContent(
      'Contagem registrada. Bom descanso!',
    )
  })

  it('forgets a half-done close when the dialog is dismissed with Esc', async () => {
    function Host() {
      const [open, setOpen] = useState(true)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            reopen
          </button>
          <CashDialog
            storeId="st"
            session={session}
            open={open}
            onOpenChange={setOpen}
          />
        </>
      )
    }
    await render(<Host />)
    await userEvent.click(screen.getByRole('tab', { name: 'Fechar caixa' }))
    await userEvent.type(
      screen.getByLabelText('Dinheiro contado na gaveta'),
      '10000',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Fechar caixa' }))
    expect(screen.getByText(/Fechar com R\$/)).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('tab')).toBeNull())
    await userEvent.click(screen.getByRole('button', { name: 'reopen' }))
    expect(screen.queryByText(/Fechar com R\$/)).toBeNull()
    expect(screen.getByRole('tab', { name: 'Suprimento' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
  })
})

describe('CashDialog', () => {
  it('needs a reason for a withdrawal and sends cents', async () => {
    api.addCashMovement.mockResolvedValue({ data: {} })
    await render(
      <CashDialog storeId="st" session={session} open onOpenChange={vi.fn()} />,
    )
    await userEvent.click(screen.getByRole('tab', { name: 'Sangria' }))
    await userEvent.type(screen.getByLabelText('Valor'), '5000')
    const submit = screen.getByRole('button', { name: 'Registrar' })
    expect(submit).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Motivo'), 'Pagar entrega')
    await userEvent.click(submit)
    await waitFor(() =>
      expect(api.addCashMovement).toHaveBeenCalledWith('s1', {
        type: 'WITHDRAWAL',
        amountCents: 5000,
        reason: 'Pagar entrega',
      }),
    )
  })

  it('asks for a manager PIN when the server requires it for a withdrawal', async () => {
    api.addCashMovement
      .mockRejectedValueOnce({
        response: { status: 403, data: { code: 'approval_required' } },
      })
      .mockResolvedValueOnce({ data: {} })
    await render(
      <CashDialog storeId="st" session={session} open onOpenChange={vi.fn()} />,
    )
    await userEvent.click(screen.getByRole('tab', { name: 'Sangria' }))
    await userEvent.type(screen.getByLabelText('Valor'), '5000')
    await userEvent.type(screen.getByLabelText('Motivo'), 'Cofre')
    await userEvent.click(screen.getByRole('button', { name: 'Registrar' }))
    expect(await screen.findByText(/retiradas recusadas/)).toBeInTheDocument()

    await userEvent.keyboard('1234{Enter}')

    await waitFor(() =>
      expect(api.addCashMovement).toHaveBeenLastCalledWith('s1', {
        type: 'WITHDRAWAL',
        amountCents: 5000,
        reason: 'Cofre',
        approval: { pin: '1234' },
      }),
    )
  })

  it('says why a withdrawal above the drawer was refused', async () => {
    api.addCashMovement.mockRejectedValue({
      response: {
        status: 422,
        data: { code: 'cash_withdrawal_above_drawer' },
      },
    })
    await render(
      <CashDialog storeId="st" session={session} open onOpenChange={vi.fn()} />,
    )
    await userEvent.click(screen.getByRole('tab', { name: 'Sangria' }))
    await userEvent.type(screen.getByLabelText('Valor'), '50000')
    await userEvent.type(screen.getByLabelText('Motivo'), 'Cofre')
    await userEvent.click(screen.getByRole('button', { name: 'Registrar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'maior que o dinheiro que há no caixa',
    )
  })

  it('does not send an amount above the API limit', async () => {
    await render(
      <CashDialog storeId="st" session={session} open onOpenChange={vi.fn()} />,
    )
    await userEvent.type(screen.getByLabelText('Valor'), '1000000,01')
    await userEvent.type(screen.getByLabelText('Motivo'), 'Cofre')
    expect(screen.getByRole('alert')).toHaveTextContent('valor máximo')
    expect(screen.getByRole('button', { name: 'Registrar' })).toBeDisabled()
  })

  it('closes blind: sends only the count and never shows expected or difference', async () => {
    api.closeCashSession.mockResolvedValue({
      data: { expectedCents: 123456, differenceCents: -700 },
    })
    await render(
      <CashDialog storeId="st" session={session} open onOpenChange={vi.fn()} />,
    )
    await userEvent.click(screen.getByRole('tab', { name: 'Fechar caixa' }))
    await userEvent.type(
      screen.getByLabelText('Dinheiro contado na gaveta'),
      '90000',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Fechar caixa' }))
    // Nothing is sent before the counted total is confirmed.
    expect(api.closeCashSession).not.toHaveBeenCalled()
    expect(screen.getByRole('status').textContent).toContain('900,00')
    await userEvent.click(
      screen.getByRole('button', { name: 'Confirmar fechamento' }),
    )
    await waitFor(() =>
      expect(api.closeCashSession).toHaveBeenCalledWith('s1', {
        countedCents: 90000,
        notes: undefined,
      }),
    )
    expect(
      await screen.findByText('Contagem registrada. Bom descanso!'),
    ).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(
      /1\.234,56|7,00|diferença|esperado/i,
    )
  })

  it('refuses to close while sales are still waiting to be sent', async () => {
    await render(
      <CashDialog
        storeId="st"
        session={session}
        open
        closeBlocked
        onOpenChange={vi.fn()}
      />,
    )
    await userEvent.click(screen.getByRole('tab', { name: 'Fechar caixa' }))
    await userEvent.type(
      screen.getByLabelText('Dinheiro contado na gaveta'),
      '10',
    )
    expect(screen.getByRole('button', { name: 'Fechar caixa' })).toBeDisabled()
    expect(screen.getByRole('alert')).toHaveTextContent(
      'esperando para serem enviadas',
    )
  })
})
