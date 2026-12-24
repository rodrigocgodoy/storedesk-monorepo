import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CashDialog } from '@/components/cash/cash-dialog'
import { OpenSession } from '@/components/cash/open-session'
import { render } from './helpers/render'

const api = vi.hoisted(() => ({
  openCashSession: vi.fn(),
  addCashMovement: vi.fn(),
  closeCashSession: vi.fn(),
  getCurrentCashSession: vi.fn(),
}))
vi.mock('@repo/api-client/hooks', () => api)

const session = {
  id: 's1',
  registerCode: 'CX1',
  registerName: 'Caixa 1',
  openedAt: '2026-12-24T10:00:00Z',
  openingFloatCents: 10000,
  openedBy: 'Ana',
}

beforeEach(() => vi.resetAllMocks())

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
})

describe('CashDialog', () => {
  it('needs a reason for a withdrawal and sends cents', async () => {
    api.addCashMovement.mockResolvedValue({ data: {} })
    await render(
      <CashDialog storeId="st" session={session} open onOpenChange={vi.fn()} />,
    )
    await userEvent.click(screen.getByRole('tab', { name: 'Sangria' }))
    await userEvent.type(screen.getByLabelText('Valor'), '50')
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
      '900',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Fechar caixa' }))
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
