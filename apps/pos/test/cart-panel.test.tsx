import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { CartPanel } from '@/components/sale/cart-panel'
import { render } from './helpers/render'

const handlers = () => ({
  orderDiscountCents: 0,
  onLineDiscount: vi.fn(),
  onOrderDiscount: vi.fn(),
  onStep: vi.fn(),
  onQuantity: vi.fn(),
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

  it('shows discounts and opens the discount dialogs', async () => {
    const actions = handlers()
    await render(
      <CartPanel
        {...actions}
        orderDiscountCents={500}
        lines={[
          {
            variantId: 'v1',
            name: 'Camiseta',
            color: null,
            size: null,
            variantName: 'Única',
            unit: 'UNIT',
            priceCents: 5000,
            stockMilli: 5000,
            quantityMilli: 2000,
            discountCents: 1000,
            imageUrl: null,
          },
        ]}
      />,
    )
    expect(screen.getByText(withText(/^−R\$\s15,00$/))).toBeInTheDocument()
    expect(screen.getByText(withText(/^−R\$\s10,00$/))).toBeInTheDocument()
    await userEvent.click(
      screen.getByRole('button', { name: /Desconto em Camiseta/ }),
    )
    expect(actions.onLineDiscount).toHaveBeenCalledWith('v1')
    await userEvent.click(screen.getByRole('button', { name: /^DescontoF6/ }))
    expect(actions.onOrderDiscount).toHaveBeenCalled()
  })

  const unitLine = {
    variantId: 'v1',
    name: 'Camiseta',
    color: null,
    size: null,
    variantName: 'Única',
    unit: 'UNIT' as const,
    priceCents: 5000,
    stockMilli: 5000,
    quantityMilli: 1000,
    discountCents: 0,
    imageUrl: null,
  }

  it('applies a quantity typed on the line when Enter is pressed', async () => {
    const actions = handlers()
    await render(<CartPanel {...actions} lines={[unitLine]} />)
    const field = screen.getByRole('textbox', {
      name: /Quantidade de Camiseta/,
    })
    await userEvent.click(field)
    await userEvent.keyboard('{Control>}a{/Control}3{Enter}')
    expect(actions.onQuantity).toHaveBeenCalledWith('v1', 3000)
  })

  it('drops the typed quantity when Esc is pressed', async () => {
    const actions = handlers()
    await render(<CartPanel {...actions} lines={[unitLine]} />)
    const field = screen.getByRole('textbox', {
      name: /Quantidade de Camiseta/,
    })
    await userEvent.click(field)
    await userEvent.keyboard('{Control>}a{/Control}7{Escape}')
    expect(actions.onQuantity).not.toHaveBeenCalled()
    expect(field).toHaveValue('1')
    // The next edit still applies normally.
    await userEvent.click(field)
    await userEvent.keyboard('{Control>}a{/Control}4{Enter}')
    expect(actions.onQuantity).toHaveBeenCalledWith('v1', 4000)
  })

  it('refuses letters, decimals and zero on a regular product', async () => {
    const actions = handlers()
    await render(<CartPanel {...actions} lines={[unitLine]} />)
    const field = screen.getByRole('textbox', {
      name: /Quantidade de Camiseta/,
    })
    await userEvent.click(field)
    await userEvent.keyboard('{Control>}a{/Control}2,5abc')
    // "2,5" stays as typed, then is refused: it must not become 25.
    expect(field).toHaveValue('2,5')
    await userEvent.keyboard('{Enter}')
    expect(actions.onQuantity).not.toHaveBeenCalled()
    await userEvent.click(field)
    await userEvent.keyboard('{Control>}a{/Control}0{Enter}')
    expect(actions.onQuantity).not.toHaveBeenCalled()
    expect(field).toHaveValue('1')
  })

  it('accepts decimals on a weighed product', async () => {
    const actions = handlers()
    await render(
      <CartPanel
        {...actions}
        lines={[
          {
            ...unitLine,
            variantId: 'v9',
            name: 'Queijo',
            unit: 'KG',
            stockMilli: 5000,
            quantityMilli: 500,
          },
        ]}
      />,
    )
    const field = screen.getByRole('textbox', { name: /Quantidade de Queijo/ })
    await userEvent.click(field)
    await userEvent.keyboard('{Control>}a{/Control}0,35{Tab}')
    expect(actions.onQuantity).toHaveBeenCalledWith('v9', 350)
  })

  it('does nothing when the typed quantity is the one already there', async () => {
    const actions = handlers()
    await render(<CartPanel {...actions} lines={[unitLine]} />)
    const field = screen.getByRole('textbox', {
      name: /Quantidade de Camiseta/,
    })
    await userEvent.click(field)
    await userEvent.keyboard('{Control>}a{/Control}1{Enter}')
    expect(actions.onQuantity).not.toHaveBeenCalled()
  })
})

// The sign and the no-break amount live in sibling nodes; match the element's full text.
function withText(re: RegExp) {
  return (_: string, el: Element | null) =>
    re.test(el?.textContent ?? '') && el?.children.length === 1
}
