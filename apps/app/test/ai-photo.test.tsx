import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PhotoImport } from '@/components/ai/photo-import'
import { render } from './helpers/render'
import { navigation } from './helpers/router'

/**
 * Photo / invoice registration. The model is a fake and the draft is made up:
 * the screen must keep nothing saved before "Confirmar", flag what needs a
 * look, and send exactly what the person reviewed.
 */

const mocks = vi.hoisted(() => ({
  extract: vi.fn(),
  confirm: vi.fn(),
  discard: vi.fn(),
  draft: { current: {} as Record<string, unknown> },
}))

vi.mock('@tanstack/react-router', async () =>
  (await import('./helpers/router')).routerMock(),
)
vi.mock('@repo/api-client/hooks', () => ({
  useCreateAiExtraction: () => ({
    mutateAsync: mocks.extract,
    isPending: false,
  }),
  useGetAiDraft: () => mocks.draft.current,
  useConfirmAiDraft: () => ({ mutateAsync: mocks.confirm, isPending: false }),
  useDiscardAiDraft: () => ({ mutate: mocks.discard, isPending: false }),
}))

const problem = (status: number, data: Record<string, unknown> = {}) =>
  Object.assign(new Error(`HTTP ${status}`), { response: { status, data } })

const line = (over: Record<string, unknown> = {}) => ({
  lineId: 1,
  name: 'Camiseta Lisa',
  unit: 'UNIT',
  barcode: null,
  size: 'M',
  color: 'Preta',
  quantityMilli: 10000,
  unitCostCents: 2500,
  labelPriceCents: null,
  match: null,
  needsReview: [],
  ...over,
})

const draft = (
  over: Record<string, unknown> = {},
  lines: unknown[] = [line()],
  status = 'PENDING',
) => ({
  isPending: false,
  isError: false,
  data: {
    data: {
      id: 'd1',
      status,
      payload: {
        documentType: 'supplier_invoice',
        supplierMatch: { id: 'sup1', name: 'Malhas Sul' },
        supplierName: 'Malhas Sul',
        invoiceNumber: '123',
        invoiceTotalCents: 25000,
        itemsTotalCents: 25000,
        totalMatches: true,
        warnings: [],
        lines,
        ...over,
      },
    },
  },
})

const file = (type: string, size = 100) => {
  const f = new File(['x'], 'nota', { type })
  Object.defineProperty(f, 'size', { value: size })
  return f
}

const upload = (f: File) =>
  fireEvent.change(screen.getByLabelText('Foto ou nota do fornecedor'), {
    target: { files: [f] },
  })

beforeEach(() => {
  navigation.navigate.mockClear()
})

describe('PhotoImport upload', () => {
  it('warns about personal data in the image before sending', async () => {
    await render(<PhotoImport />)
    expect(screen.getByText(/CNPJ ou endereço/)).toBeInTheDocument()
  })

  it('refuses a file that is not an image without calling the API', async () => {
    await render(<PhotoImport />)
    upload(file('application/pdf'))
    expect(await screen.findByRole('alert')).toHaveAttribute(
      'data-error',
      'notAnImage',
    )
    expect(mocks.extract).not.toHaveBeenCalled()
  })

  it('refuses a file over 10 MB without calling the API', async () => {
    await render(<PhotoImport />)
    upload(file('image/jpeg', 10 * 1024 * 1024 + 1))
    expect(await screen.findByRole('alert')).toHaveAttribute(
      'data-error',
      'tooLarge',
    )
    expect(mocks.extract).not.toHaveBeenCalled()
  })

  it('sends the image as base64 and opens the draft', async () => {
    mocks.extract.mockResolvedValue({ data: { id: 'd9' } })
    await render(<PhotoImport />)
    upload(file('image/png'))
    await waitFor(() =>
      expect(mocks.extract).toHaveBeenCalledWith({
        data: { dataBase64: 'eA==' },
      }),
    )
    await waitFor(() =>
      expect(navigation.navigate).toHaveBeenCalledWith(
        expect.objectContaining({
          search: { tab: 'photo', draft: 'd9' },
        }),
      ),
    )
  })

  it.each([
    [422, {}, 'refused'],
    [413, {}, 'tooLarge'],
    [415, {}, 'notAnImage'],
    [429, { resource: 'aiExtraction' }, 'quotaExceeded'],
    [429, { resource: 'aiSpendMicroUsd' }, 'budgetExceeded'],
    [403, { code: 'demo_action_disabled' }, 'demoActionDisabled'],
    [503, {}, 'off'],
  ])('translates %i %j', async (status, data, key) => {
    mocks.extract.mockRejectedValue(problem(status, data))
    await render(<PhotoImport />)
    upload(file('image/webp'))
    expect(await screen.findByRole('alert')).toHaveAttribute('data-error', key)
  })
})

describe('PhotoImport review', () => {
  it('shows an unrecognised image as such and lets it go', async () => {
    mocks.draft.current = draft({ documentType: 'unrecognized' }, [])
    await render(<PhotoImport draftId="d1" />)
    expect(screen.getByRole('alert')).toHaveAttribute(
      'data-error',
      'notRecognized',
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Descartar rascunho' }),
    )
    expect(mocks.discard).toHaveBeenCalledWith(
      { draftId: 'd1' },
      expect.anything(),
    )
  })

  it('says a confirmed or expired draft is closed', async () => {
    mocks.draft.current = draft({}, [line()], 'CONFIRMED')
    await render(<PhotoImport draftId="d1" />)
    expect(screen.getByRole('status')).toHaveTextContent('já foi confirmado')
  })

  it('highlights a total that does not match and the fields to check', async () => {
    mocks.draft.current = draft(
      { totalMatches: false, itemsTotalCents: 24000 },
      [line({ needsReview: ['quantity'] })],
    )
    await render(<PhotoImport draftId="d1" />)
    expect(screen.getByTestId('total-mismatch')).toHaveTextContent(
      'não bate com o total',
    )
    expect(screen.getByTestId('draft-line')).toHaveAttribute(
      'data-review',
      'true',
    )
    expect(screen.getByTestId('draft-line')).toHaveTextContent(
      'Conferir: quantidade',
    )
    expect(screen.getByText(/Nada foi salvo ainda/)).toBeInTheDocument()
    expect(mocks.confirm).not.toHaveBeenCalled()
  })

  it('does not warn when the total matches', async () => {
    mocks.draft.current = draft()
    await render(<PhotoImport draftId="d1" />)
    expect(screen.queryByTestId('total-mismatch')).toBeNull()
  })

  it('asks for a sale price on a new product before confirming', async () => {
    mocks.draft.current = draft()
    const user = userEvent.setup()
    await render(<PhotoImport draftId="d1" />)
    expect(screen.getByTestId('line-kind')).toHaveTextContent('Produto novo')
    await user.click(screen.getByRole('button', { name: 'Confirmar e salvar' }))
    expect(
      within(screen.getByTestId('draft-line')).getByRole('alert'),
    ).toHaveTextContent('Informe o preço de venda')
    expect(mocks.confirm).not.toHaveBeenCalled()

    await user.type(screen.getByLabelText('Preço de venda (R$)'), '0')
    await user.click(screen.getByRole('button', { name: 'Confirmar e salvar' }))
    expect(mocks.confirm).not.toHaveBeenCalled()
  })

  it('sends exactly the reviewed lines and shows what was saved', async () => {
    mocks.draft.current = draft({}, [
      line(),
      line({
        lineId: 2,
        name: 'Meia',
        match: { variantId: 'v7', productName: 'Meia', variantName: 'Única' },
      }),
      line({ lineId: 3, name: 'Descartada' }),
    ])
    mocks.confirm.mockResolvedValue({
      data: {
        alreadyConfirmed: false,
        createdVariantIds: ['n1'],
        receivedVariantIds: ['v7'],
      },
    })
    const user = userEvent.setup()
    await render(<PhotoImport draftId="d1" />)
    const lines = screen.getAllByTestId('draft-line')
    expect(lines[1]).toHaveTextContent('Entrada em produto existente')

    await user.click(within(lines[2] as HTMLElement).getByRole('checkbox'))
    await user.type(
      within(lines[0] as HTMLElement).getByLabelText('Preço de venda (R$)'),
      '59,90',
    )
    await user.clear(
      within(lines[0] as HTMLElement).getByLabelText('Quantidade'),
    )
    await user.type(
      within(lines[0] as HTMLElement).getByLabelText('Quantidade'),
      '8',
    )
    await user.click(screen.getByRole('button', { name: 'Confirmar e salvar' }))

    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledTimes(1))
    const call = mocks.confirm.mock.calls[0]?.[0]
    expect(call.draftId).toBe('d1')
    expect(call.data.supplierId).toBe('sup1')
    expect(call.data.invoiceNumber).toBe('123')
    expect(call.data.lines).toEqual([
      expect.objectContaining({
        lineId: 1,
        include: true,
        variantId: null,
        name: 'Camiseta Lisa',
        quantityMilli: 8000,
        unitCostCents: 2500,
        priceCents: 5990,
      }),
      expect.objectContaining({
        lineId: 2,
        include: true,
        variantId: 'v7',
        quantityMilli: 10000,
      }),
      { lineId: 3, include: false, quantityMilli: 0, unitCostCents: 0 },
    ])
    // An existing product never gets a price from this screen.
    expect(call.data.lines[1]).not.toHaveProperty('priceCents')

    const done = await screen.findByTestId('photo-done')
    expect(done).toHaveTextContent('Salvo no estoque')
    expect(done).toHaveTextContent('1 produto(s) novo(s)')
    expect(screen.getByRole('link', { name: 'Ver compras' })).toBeVisible()
  })

  it('says when the draft had already been confirmed', async () => {
    mocks.draft.current = draft({}, [line({ labelPriceCents: 5990 })])
    mocks.confirm.mockResolvedValue({
      data: {
        alreadyConfirmed: true,
        createdVariantIds: [],
        receivedVariantIds: [],
      },
    })
    const user = userEvent.setup()
    await render(<PhotoImport draftId="d1" />)
    // A price printed on a label comes pre-filled.
    expect(screen.getByLabelText('Preço de venda (R$)')).toHaveValue('59,90')
    await user.click(screen.getByRole('button', { name: 'Confirmar e salvar' }))
    expect(await screen.findByTestId('photo-done')).toHaveTextContent(
      'nada foi gravado de novo',
    )
  })

  it.each([
    [409, {}, 'draftNotPending'],
    [422, {}, 'refused'],
    [502, {}, 'invalidAnswer'],
  ])('keeps what was typed when confirming fails with %i', async (status, data, key) => {
    mocks.draft.current = draft({}, [line({ labelPriceCents: 5990 })])
    mocks.confirm.mockRejectedValue(problem(status, data))
    const user = userEvent.setup()
    await render(<PhotoImport draftId="d1" />)
    await user.clear(screen.getByLabelText('Quantidade'))
    await user.type(screen.getByLabelText('Quantidade'), '3')
    await user.click(screen.getByRole('button', { name: 'Confirmar e salvar' }))
    expect(await screen.findByRole('alert')).toHaveAttribute('data-error', key)
    expect(screen.getByLabelText('Quantidade')).toHaveValue('3')
  })
})
