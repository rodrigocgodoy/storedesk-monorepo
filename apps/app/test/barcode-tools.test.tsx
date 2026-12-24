import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ProductForm } from '@/components/catalog/product-form'
import type { ProductDetail } from '@/components/catalog/product-values'
import { fetchProduct } from '@/components/catalog/save-product'
import { useStoreRole } from '@/lib/use-store-role'
import { openConfirm } from '@/stores/modals/open-modals'
import { render } from './helpers/render'

const api = vi.hoisted(() => ({
  suggestBarcode: vi.fn(),
  generate: vi.fn(),
}))

vi.mock('@tanstack/react-router', async () =>
  (await import('./helpers/router')).routerMock(),
)
vi.mock('@repo/api-client/hooks', async importOriginal => ({
  ...(await importOriginal<object>()),
  suggestBarcode: api.suggestBarcode,
  useGenerateBarcode: () => ({ mutateAsync: api.generate, isPending: false }),
  useListCategories: () => ({ data: { data: { items: [] } } }),
  useListSuppliers: () => ({ data: { data: { items: [] } } }),
  useArchiveProduct: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRestoreProduct: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))
vi.mock('@/lib/use-store-role', () => ({ useStoreRole: vi.fn() }))
vi.mock('@/stores/modals/open-modals', () => ({
  openConfirm: vi.fn(),
  openCreateCategory: vi.fn(),
}))
vi.mock('@/components/catalog/save-product', () => ({
  fetchProduct: vi.fn(),
  saveProduct: vi.fn(),
}))
const toast = vi.hoisted(() => ({
  error: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
}))
vi.mock('sonner', () => ({ toast }))

const role = (name: 'owner' | 'manager' | 'cashier') =>
  vi.mocked(useStoreRole).mockReturnValue({
    role: name,
    isPending: false,
    canManage: name !== 'cashier',
    isOwner: name === 'owner',
  })

const problem = (status: number, detail = 'Mensagem do servidor') =>
  Object.assign(new Error('failed'), { response: { status, data: { detail } } })

const suggestion = {
  code: '3017620422003',
  name: 'Nutella',
  brand: 'Ferrero',
  imageUrl: 'https://images.example/nutella.jpg',
  source: 'openfoodfacts',
  cached: false,
  attribution: 'Data from Open Food Facts contributors (ODbL).',
}

const savedVariant = (barcodes: { id: string; code: string }[]) => ({
  id: 'v1',
  name: 'Única',
  sku: 'CAN-1',
  attributes: null,
  priceCents: 2500,
  costCents: 1000,
  minStockMilli: 0,
  quantityMilli: 0,
  barcodes,
  imageUrl: null,
  archivedAt: null,
})

const savedProduct = (barcodes: { id: string; code: string }[] = []) =>
  ({
    id: 'p1',
    name: 'Caneca',
    categoryId: null,
    supplierId: null,
    unit: 'UNIT',
    imageUrl: null,
    archivedAt: null,
    variants: [savedVariant(barcodes)],
  }) as unknown as ProductDetail

const codeField = () => screen.getByLabelText(/^Código de barras/)
const fill = () => userEvent.click(screen.getByText('Preencher pelo código'))

beforeEach(() => {
  vi.clearAllMocks()
  role('owner')
})

describe('barcode buttons by role', () => {
  it.each(['owner', 'manager'] as const)('are shown to the %s', async name => {
    role(name)
    await render(<ProductForm />)
    expect(screen.getByText('Preencher pelo código')).toBeEnabled()
    expect(screen.getByText('Gerar código interno')).toBeInTheDocument()
  })

  it('are never shown to a cashier', async () => {
    role('cashier')
    await render(<ProductForm />)
    expect(screen.queryByText('Preencher pelo código')).toBeNull()
    expect(screen.queryByText('Gerar código interno')).toBeNull()
  })
})

describe('fill from barcode', () => {
  it('fills the name and brand, shows the photo and the attribution', async () => {
    api.suggestBarcode.mockResolvedValue({ data: suggestion })
    await render(<ProductForm />)
    await userEvent.type(codeField(), '3017620422003')
    await fill()

    expect(api.suggestBarcode).toHaveBeenCalledWith('3017620422003')
    await waitFor(() =>
      expect(screen.getByLabelText('Nome')).toHaveValue('Nutella Ferrero'),
    )
    expect(screen.getByText('Marca: Ferrero')).toBeInTheDocument()
    // Translated through i18n; the licence names stay as they are.
    expect(
      screen.getByText(
        /Dados dos colaboradores do Open Food Facts.*ODbL.*CC BY-SA/,
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText(suggestion.attribution)).not.toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Foto sugerida/ })).toHaveAttribute(
      'src',
      suggestion.imageUrl,
    )
    expect(openConfirm).not.toHaveBeenCalled()
  })

  it('falls back to the API text for a source it has no translation for', async () => {
    api.suggestBarcode.mockResolvedValue({
      data: { ...suggestion, source: 'other-base' },
    })
    await render(<ProductForm />)
    await userEvent.type(codeField(), '3017620422003')
    await fill()

    expect(await screen.findByText(suggestion.attribution)).toBeInTheDocument()
  })

  it('asks before replacing a name the user typed, and keeps it on "no"', async () => {
    api.suggestBarcode.mockResolvedValue({ data: suggestion })
    vi.mocked(openConfirm).mockResolvedValue(false)
    await render(<ProductForm />)
    await userEvent.type(screen.getByLabelText('Nome'), 'Creme de avelã')
    await userEvent.type(codeField(), '3017620422003')
    await fill()

    await waitFor(() => expect(openConfirm).toHaveBeenCalledTimes(1))
    expect(screen.getByLabelText('Nome')).toHaveValue('Creme de avelã')
    // The suggestion and its credit are still on screen.
    expect(screen.getByText(/Open Food Facts.*ODbL/)).toBeInTheDocument()
  })

  it('replaces the typed name when the user agrees', async () => {
    api.suggestBarcode.mockResolvedValue({ data: suggestion })
    vi.mocked(openConfirm).mockResolvedValue(true)
    await render(<ProductForm />)
    await userEvent.type(screen.getByLabelText('Nome'), 'Creme de avelã')
    await userEvent.type(codeField(), '3017620422003')
    await fill()
    await waitFor(() =>
      expect(screen.getByLabelText('Nome')).toHaveValue('Nutella Ferrero'),
    )
  })

  it('looks the code up on its own when a new product opens with one', async () => {
    api.suggestBarcode.mockResolvedValue({ data: suggestion })
    await render(<ProductForm barcode="3017620422003" />)
    await waitFor(() =>
      expect(screen.getByLabelText('Nome')).toHaveValue('Nutella Ferrero'),
    )
    expect(api.suggestBarcode).toHaveBeenCalledTimes(1)
    expect(codeField()).toHaveValue('3017620422003')
  })

  it('asks for a code first when no variant has one', async () => {
    await render(<ProductForm />)
    await fill()
    expect(
      await screen.findByText(
        'Digite um código de barras em uma variação primeiro.',
      ),
    ).toBeInTheDocument()
    expect(api.suggestBarcode).not.toHaveBeenCalled()
  })

  it.each([
    [400, 'Esse código não é válido. Confira os números e tente de novo.'],
    [404, 'Não achamos esse código na base pública. Preencha o produto à mão.'],
    [429, 'Muitas consultas seguidas. Espere um minuto e tente de novo.'],
    [
      503,
      'A consulta por código está desligada ou fora do ar. Preencha à mão: o cadastro funciona normalmente.',
    ],
  ])('says what happened on %s and keeps the manual form', async (status, message) => {
    api.suggestBarcode.mockRejectedValue(problem(status))
    await render(<ProductForm barcode="7891234567895" />)
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    // The code stays and the form still takes input by hand.
    expect(codeField()).toHaveValue('7891234567895')
    await userEvent.type(screen.getByLabelText('Nome'), 'Caneca')
    expect(screen.getByLabelText('Nome')).toHaveValue('Caneca')
    expect(screen.getByText('Preencher pelo código')).toBeEnabled()
  })
})

describe('generate internal code', () => {
  it('is off for a new product, with the reason as a hint', async () => {
    await render(<ProductForm />)
    const button = screen.getByText('Gerar código interno')
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute(
      'title',
      expect.stringContaining('Salve o produto'),
    )
  })

  it('is off when the saved variant already has a code', async () => {
    await render(
      <ProductForm
        product={savedProduct([{ id: 'b1', code: '7891234567895' }])}
      />,
    )
    expect(screen.getByText('Gerar código interno')).toBeDisabled()
  })

  it('generates for a saved variant without a code and shows it in the grid', async () => {
    api.generate.mockResolvedValue({
      data: savedProduct([{ id: 'b9', code: '0401234567894' }]),
    })
    await render(<ProductForm product={savedProduct()} />)
    await userEvent.click(screen.getByText('Gerar código interno'))

    expect(api.generate).toHaveBeenCalledWith({ variantId: 'v1' })
    await waitFor(() => expect(codeField()).toHaveValue('0401234567894'))
    expect(toast.success).toHaveBeenCalledWith('Código interno gerado.')
    expect(screen.getByText('Gerar código interno')).toBeDisabled()
  })

  it('on 409 shows the message and the code that is stored', async () => {
    api.generate.mockRejectedValue(problem(409, 'Esta variação já tem código.'))
    vi.mocked(fetchProduct).mockResolvedValue(
      savedProduct([{ id: 'b2', code: '0409999999993' }]),
    )
    await render(<ProductForm product={savedProduct()} />)
    await userEvent.click(screen.getByText('Gerar código interno'))

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Esta variação já tem código.'),
    )
    await waitFor(() => expect(codeField()).toHaveValue('0409999999993'))
  })
})
