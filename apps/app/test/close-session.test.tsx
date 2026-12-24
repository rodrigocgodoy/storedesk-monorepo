import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { CloseSession } from '@/components/registers/close-session'
import { render } from './helpers/render'

const close = vi.fn()
vi.mock('@repo/api-client/hooks', () => ({
  useCloseCashSession: () => ({ mutateAsync: close, isPending: false }),
}))

describe('CloseSession', () => {
  it('asks for the count and a confirmation before closing', async () => {
    close.mockResolvedValue({})
    const user = userEvent.setup()
    await render(
      <CloseSession
        session={{
          id: 's1',
          registerName: 'Balcão',
          openedBy: { name: 'Caio' },
        }}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Fechar este caixa' }))
    expect(screen.getByRole('button', { name: 'Continuar' })).toBeDisabled()
    await user.type(
      screen.getByLabelText('Dinheiro contado na gaveta'),
      '150,50',
    )
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(close).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Caio')

    await user.click(
      screen.getByRole('button', { name: 'Confirmar fechamento' }),
    )

    await waitFor(() =>
      expect(close).toHaveBeenCalledWith({
        sessionId: 's1',
        data: { countedCents: 15050, notes: undefined },
      }),
    )
  })
})
