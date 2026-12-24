import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { VariantPicker } from '@/components/sale/variant-picker'
import { type PosProduct, type PosVariant, toPosProducts } from '@/lib/catalog'
import { render } from './helpers/render'

const variant = (
  id: string,
  color: string,
  size: string,
  stockMilli: number,
): PosVariant => ({
  id,
  name: `${size} / ${color}`,
  color,
  size,
  priceCents: 5990,
  stockMilli,
  imageUrl: null,
  barcodes: [],
  sku: null,
})

const product: PosProduct = {
  id: 'shirt',
  name: 'Camiseta',
  categoryId: null,
  unit: 'UNIT',
  imageUrl: null,
  variants: [
    variant('p-preta', 'Preta', 'P', 0),
    variant('m-preta', 'Preta', 'M', 4000),
    variant('p-branca', 'Branca', 'P', 9000),
  ],
}

const renderPicker = async (onAdd = vi.fn(), item = product) => {
  await render(
    <VariantPicker product={item} title={<h2>{item.name}</h2>} onAdd={onAdd} />,
  )
  return onAdd
}

describe('VariantPicker', () => {
  it('preselects the first size in stock and locks the sold out one', async () => {
    const onAdd = await renderPicker()

    expect(screen.getByRole('button', { name: /^P\s*esgotado/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /^M\s*4 un\./ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    await userEvent.click(screen.getByRole('button', { name: /Adicionar/ }))
    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'm-preta' }),
      1000,
    )
  })

  it('shows the sizes and stock of the chosen color', async () => {
    const onAdd = await renderPicker()

    await userEvent.click(screen.getByRole('button', { name: 'Branca' }))

    expect(screen.queryByRole('button', { name: /^M/ })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /Adicionar/ }))
    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'p-branca' }),
      1000,
    )
  })

  it('adds the focused size with Enter, without going to the add button', async () => {
    const onAdd = await renderPicker()

    screen.getByRole('button', { name: /^M\s*4 un\./ }).focus()
    await userEvent.keyboard('{Enter}')

    expect(onAdd).toHaveBeenCalledTimes(1)
    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'm-preta' }),
      1000,
    )
  })

  it('does not add a sold out size with Enter', async () => {
    const onAdd = await renderPicker()

    // Disabled buttons cannot take focus, so Enter on the stock-less size is a no-op.
    screen.getByRole('button', { name: /^P\s*esgotado/ }).focus()
    await userEvent.keyboard('{Enter}')
    expect(onAdd).not.toHaveBeenCalled()
  })

  it('asks the weight in grams and blocks more than the stock', async () => {
    const onAdd = await renderPicker(vi.fn(), {
      ...product,
      unit: 'KG',
      variants: [
        { ...variant('fabric', '', '', 500), color: null, size: null },
      ],
    })
    const weight = screen.getByLabelText('Peso em gramas')
    const add = screen.getByRole('button', { name: /Adicionar/ })

    await userEvent.type(weight, '600')
    expect(add).toBeDisabled()
    expect(weight).toHaveAccessibleDescription(
      'O peso passa do estoque: só há 0,5 kg.',
    )

    await userEvent.clear(weight)
    await userEvent.type(weight, '350')
    await userEvent.click(add)
    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'fabric' }),
      350,
    )
  })
})

describe('toPosProducts', () => {
  it('keeps only public fields', () => {
    const [mapped] = toPosProducts([
      {
        ...product,
        isActive: true,
        archivedAt: null,
        supplierId: 'secret-supplier',
        variants: [
          {
            id: 'v',
            name: 'Única',
            sku: null,
            attributes: null,
            priceCents: 100,
            costCents: 40,
            quantityMilli: 1000,
            imageUrl: null,
            isActive: true,
            archivedAt: null,
            barcodes: [],
          },
        ],
      } as unknown as Parameters<typeof toPosProducts>[0][number],
    ])

    expect(JSON.stringify(mapped)).not.toMatch(/cost|supplier/i)
  })
})
