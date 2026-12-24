import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  type Product,
  ProductsTable,
} from '@/components/catalog/products-table'
import { render } from './helpers/render'

vi.mock('@tanstack/react-router', async () =>
  (await import('./helpers/router')).routerMock(),
)

const variant = {
  id: 'v1',
  name: 'M',
  sku: 'CAM-M',
  attributes: { size: 'M' },
  priceCents: 10000,
  minStockMilli: 1000,
  quantityMilli: 4000,
  barcodes: [],
  imageUrl: null,
  archivedAt: null,
}

const product = (withCost: boolean) =>
  ({
    id: 'p1',
    name: 'Camiseta',
    categoryId: null,
    unit: 'UNIT',
    imageUrl: null,
    archivedAt: null,
    ...(withCost && { supplierId: null }),
    variants: [{ ...variant, ...(withCost && { costCents: 4000 }) }],
  }) as unknown as Product

const table = (canManage: boolean, withCost: boolean) => (
  <ProductsTable
    products={[product(withCost)]}
    categoryNames={new Map()}
    supplierNames={new Map()}
    canManage={canManage}
  />
)

const headers = () =>
  screen.getAllByRole('columnheader').map(cell => cell.textContent)

describe('ProductsTable', () => {
  it('shows supplier, cost and margin to owner and manager', async () => {
    await render(table(true, true))
    expect(headers()).toEqual(
      expect.arrayContaining(['Fornecedor', 'Custo', 'Margem']),
    )
    expect(screen.getByText('60%')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Camiseta' })).toBeInTheDocument()
  })

  it('hides them from a cashier, with no computed margin', async () => {
    await render(table(false, false))
    for (const hidden of ['Fornecedor', 'Custo', 'Margem']) {
      expect(headers()).not.toContain(hidden)
    }
    expect(screen.queryByText(/%/)).not.toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('computes no margin when the API sends no cost', async () => {
    await render(table(true, false))
    expect(screen.queryByText(/%/)).not.toBeInTheDocument()
  })
})
