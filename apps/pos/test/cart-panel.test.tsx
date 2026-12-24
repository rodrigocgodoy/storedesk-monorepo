import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { CartPanel } from '@/components/sale/cart-panel'
import { render } from './helpers/render'

const handlers = () => ({
  onStep: vi.fn(),
  onRemove: vi.fn(),
  onHold: vi.fn(),
  onCharge: vi.fn(),
})

describe('CartPanel', () => {
  it('blocks charging an empty cart', async () => {
    await render(<CartPanel lines={[]} {...handlers()} />)

    expect(screen.getByText('Carrinho vazio')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Cobrar/ })).toBeDisabled()
  })

  it('shows totals in reais and forwards quantity changes', async () => {
    const actions = handlers()
    await render(
      <CartPanel
        lines={[
          {
            variantId: 'v1',
            name: 'Jaqueta',
            color: 'Azul',
            size: 'M',
            variantName: 'M / Azul',
            unit: 'UNIT',
            priceCents: 61728,
            stockMilli: 2000,
            quantityMilli: 2000,
            discountCents: 0,
            imageUrl: null,
          },
        ]}
        {...actions}
      />,
    )

    expect(
      screen.getByRole('button', { name: /Cobrar R\$\s1\.234,56/ }),
    ).toBeEnabled()
    expect(screen.getByText('2 itens')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Aumentar/ })).toBeDisabled()

    await userEvent.click(screen.getByRole('button', { name: /Diminuir/ }))
    expect(actions.onStep).toHaveBeenCalledWith('v1', -1)
    expect(screen.queryByRole('button', { name: /Remover/ })).toBeNull()
  })

  it('turns minus into remove on the last unit', async () => {
    const actions = handlers()
    await render(
      <CartPanel
        lines={[
          {
            variantId: 'v2',
            name: 'Boné',
            color: null,
            size: null,
            variantName: '',
            unit: 'UNIT',
            priceCents: 5990,
            stockMilli: 8000,
            quantityMilli: 1000,
            discountCents: 0,
            imageUrl: null,
          },
        ]}
        {...actions}
      />,
    )

    await userEvent.click(screen.getByRole('button', { name: /Remover/ }))
    expect(actions.onRemove).toHaveBeenCalledWith('v2')
    expect(actions.onStep).not.toHaveBeenCalled()
  })
})
