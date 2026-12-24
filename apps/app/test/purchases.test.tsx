import NiceModal from '@ebay/nice-modal-react'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentType } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { formatCents } from '@/lib/money'
import { useStoreRole } from '@/lib/use-store-role'
import { render } from './helpers/render'

const api = vi.hoisted(() => ({
  receive: vi.fn(),
  update: vi.fn(),
  create: vi.fn(),
  purchases: vi.fn(),
  suppliers: vi.fn(),
  levels: vi.fn(),
  search: {} as Record<string, unknown>,
}))

vi.mock('@tanstack/react-router', async () => {
  const base = (await import('./helpers/router')).routerMock()
  return {
    ...base,
    Navigate: ({ to }: { to: string }) => <p>redirected to {to}</p>,
    createFileRoute: () => (options: object) => ({
      options,
      useSearch: () => api.search,
    }),
  }
})
vi.mock('@repo/api-client/hooks', async importOriginal => ({
  ...(await importOriginal<object>()),
  useReceivePurchase: () => ({ mutateAsync: api.receive, isPending: false }),
  useCreateSupplier: () => ({ mutateAsync: api.create, isPending: false }),
  useUpdateSupplier: () => ({ mutateAsync: api.update, isPending: false }),
  useListSuppliers: () => api.suppliers(),
  useListPurchases: (...args: unknown[]) => api.purchases(...args),
  useListCategories: () => ({ data: { data: { items: [] } } }),
  useListStockMovements: () => ({ data: undefined, isError: false }),
  useListStockLevels: () => ({
    data: api.levels(),
    isError: false,
    refetch: vi.fn(),
  }),
}))
vi.mock('@/lib/use-store-role', () => ({ useStoreRole: vi.fn() }))
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

/** Text matchers normalise the no-break space `formatCents` prints. */
const plain = (cents: number) => formatCents(cents).replace(/\s/g, ' ')

const level = {
  variantId: '11111111-1111-4111-8111-111111111111',
  productId: 'p1',
  productName: 'Calça jeans reta',
  variantName: 'Azul · 40',
  sku: 'CAL-AZU-40',
  unit: 'UN',
  quantityMilli: 6000,
  minStockMilli: 2000,
  isLow: false,
  attributes: null,
  imageUrl: null,
  costCents: 5000,
}

const supplier = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Jeans do Vale',
  document: '12345678000190',
  phone: null,
  email: 'pedidos@jeans.test',
  notes: null,
  contactName: 'Rafael Lima',
  whatsapp: '5519900000202',
  leadTimeDays: 20,
  productsCount: 3,
  lastPurchaseAt: '2026-12-05T12:00:00.000Z',
  archivedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const role = (name: 'owner' | 'manager' | 'cashier') =>
  vi.mocked(useStoreRole).mockReturnValue({
    role: name,
    isPending: false,
    canManage: name !== 'cashier',
    isOwner: name === 'owner',
  })

const { StockEntryModal, MODAL_ID } = await import(
  '@/components/modals/stock-entry-modal'
)
const confirmModule = await import('@/components/modals/confirm-modal')
const { SupplierModal, MODAL_ID: SUPPLIER_ID } = await import(
  '@/components/modals/supplier-modal'
)

beforeEach(() => {
  vi.clearAllMocks()
  api.levels.mockReturnValue({ data: { items: [level], total: 1 } })
  api.search = {}
  api.suppliers.mockReturnValue({
    data: { data: { items: [supplier], total: 1 } },
    isError: false,
    refetch: vi.fn(),
  })
  api.purchases.mockReturnValue({
    data: { data: { items: [], total: 0 } },
    isError: false,
    refetch: vi.fn(),
  })
  role('owner')
})

async function openEntry(props: object = {}) {
  NiceModal.register(MODAL_ID, StockEntryModal)
  await render(
    <NiceModal.Provider>
      <div />
    </NiceModal.Provider>,
  )
  NiceModal.show(MODAL_ID, props)
  await screen.findByText(
    'Mercadoria que chegou. O custo de cada item atualiza o custo médio.',
  )
}

async function addLine() {
  await userEvent.type(
    screen.getByLabelText('Buscar produto, SKU ou variação'),
    'Calça',
  )
  await userEvent.click(
    await screen.findByRole('button', { name: /Calça jeans reta/ }),
  )
}

describe('stock entry: payable', () => {
  const costChanges = [
    { variantId: level.variantId, fromCents: 5000, toCents: 5000 },
  ]

  async function fillAndSave() {
    await addLine()
    await userEvent.type(screen.getByLabelText('Quantidade CAL-AZU-40'), '4')
    await userEvent.click(screen.getByRole('button', { name: 'Dar entrada' }))
  }

  it('sends no payable unless asked', async () => {
    api.receive.mockResolvedValue({ data: { costChanges, payable: null } })
    await openEntry()
    expect(screen.queryByLabelText('Vencimento')).not.toBeInTheDocument()
    await fillAndSave()
    await waitFor(() => expect(api.receive).toHaveBeenCalledTimes(1))
    expect(api.receive.mock.calls[0][0].data.payable).toBeUndefined()
    expect(screen.queryByTestId('created-payable')).not.toBeInTheDocument()
  })

  it('requires the due date and sends nothing without it', async () => {
    await openEntry()
    await userEvent.click(screen.getByLabelText('Gerar conta a pagar'))
    await fillAndSave()
    expect(
      await screen.findByText('Informe o vencimento da conta a pagar.'),
    ).toBeInTheDocument()
    expect(api.receive).not.toHaveBeenCalled()
  })

  it('sends the due date, defaults the amount and shows the created payable', async () => {
    api.receive.mockResolvedValue({
      data: {
        costChanges,
        payable: { id: 'p1', dueDate: '2027-01-15', amountCents: 25000 },
      },
    })
    await openEntry()
    await userEvent.click(screen.getByLabelText('Gerar conta a pagar'))
    await userEvent.type(screen.getByLabelText('Vencimento'), '2027-01-15')
    await fillAndSave()

    await waitFor(() => expect(api.receive).toHaveBeenCalledTimes(1))
    const { data } = api.receive.mock.calls[0][0]
    expect(data.payable).toEqual({ dueDate: '2027-01-15' })
    expect(typeof data.clientRequestId).toBe('string')

    const created = await screen.findByTestId('created-payable')
    expect(within(created).getByText('Conta a pagar criada')).toBeVisible()
    expect(created).toHaveTextContent('15/01/2027')
    expect(created).toHaveTextContent(plain(25000))
    expect(
      within(created).getByRole('link', { name: 'Ver contas a pagar' }),
    ).toHaveAttribute('href', '/finance?tab=entries&direction=PAYABLE')
  })

  it('sends a custom amount and keeps the same request key on retry', async () => {
    api.receive
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce({ data: { costChanges, payable: null } })
    await openEntry()
    await userEvent.click(screen.getByLabelText('Gerar conta a pagar'))
    await userEvent.type(screen.getByLabelText('Vencimento'), '2027-01-15')
    await userEvent.type(screen.getByLabelText('Valor da conta'), '300')
    await fillAndSave()
    await screen.findByRole('alert')
    await userEvent.click(screen.getByRole('button', { name: 'Dar entrada' }))
    await waitFor(() => expect(api.receive).toHaveBeenCalledTimes(2))
    const [first, second] = api.receive.mock.calls.map(c => c[0].data)
    expect(first.payable).toEqual({ dueDate: '2027-01-15', amountCents: 30000 })
    expect(second.clientRequestId).toBe(first.clientRequestId)
  })
})

describe('stock entry (receivePurchase)', () => {
  it('sends one purchase with supplier, invoice, note and cost per line', async () => {
    api.receive.mockResolvedValue({
      data: {
        costCents: 0,
        costChanges: [
          { variantId: level.variantId, fromCents: 5000, toCents: 6000 },
        ],
      },
    })
    await openEntry()
    await userEvent.selectOptions(
      screen.getByLabelText('Fornecedor'),
      supplier.id,
    )
    await userEvent.type(screen.getByLabelText('Nota fiscal'), 'NF 902')
    await userEvent.type(screen.getByLabelText('Observação'), 'Chegou cedo')
    await addLine()

    // The cost starts at the variant's current cost and can be edited.
    const cost = screen.getByLabelText('Custo unitário CAL-AZU-40')
    expect(cost).toHaveValue(formatCents(5000))
    await userEvent.clear(cost)
    await userEvent.type(cost, '70')
    await userEvent.type(screen.getByLabelText('Quantidade CAL-AZU-40'), '4')
    expect(
      screen.getByText(plain(28000), {
        selector: 'span.text-xl span, span.text-xl',
      }),
    ).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Dar entrada' }))

    await waitFor(() => expect(api.receive).toHaveBeenCalledTimes(1))
    const { data } = api.receive.mock.calls[0][0]
    expect(data).toEqual({
      clientRequestId: expect.any(String),
      supplierId: supplier.id,
      invoiceNumber: 'NF 902',
      // Today: the server stamps "now".
      receivedAt: undefined,
      notes: 'Chegou cedo',
      items: [
        {
          variantId: level.variantId,
          quantityMilli: 4000,
          unitCostCents: 7000,
        },
      ],
    })
  })

  it('shows the cost change per variant after saving', async () => {
    api.receive.mockResolvedValue({
      data: {
        costChanges: [
          { variantId: level.variantId, fromCents: 5000, toCents: 6000 },
        ],
      },
    })
    await openEntry()
    await addLine()
    await userEvent.type(screen.getByLabelText('Quantidade CAL-AZU-40'), '4')
    await userEvent.click(screen.getByRole('button', { name: 'Dar entrada' }))

    expect(await screen.findByText('Custo atualizado')).toBeInTheDocument()
    expect(screen.getByText('Calça jeans reta · Azul · 40')).toBeInTheDocument()
    expect(
      screen.getByText(`${plain(5000)} → ${plain(6000)}`),
    ).toBeInTheDocument()
    expect(toast.success).toHaveBeenCalledWith('Entrada registrada.')
  })

  it('says when the cost did not change', async () => {
    api.receive.mockResolvedValue({
      data: {
        costChanges: [
          { variantId: level.variantId, fromCents: 5000, toCents: 5000 },
        ],
      },
    })
    await openEntry()
    await addLine()
    await userEvent.type(screen.getByLabelText('Quantidade CAL-AZU-40'), '1')
    await userEvent.click(screen.getByRole('button', { name: 'Dar entrada' }))

    expect(await screen.findByText('O custo não mudou.')).toBeInTheDocument()
  })

  it('preselects the supplier when opened from the suppliers screen', async () => {
    await openEntry({ supplierId: supplier.id })
    expect(screen.getByLabelText('Fornecedor')).toHaveValue(supplier.id)
  })

  it('asks for a line and a quantity before calling the API', async () => {
    await openEntry()
    await userEvent.click(screen.getByRole('button', { name: 'Dar entrada' }))
    expect(
      await screen.findByText('Adicione pelo menos um item.'),
    ).toBeInTheDocument()

    await addLine()
    await userEvent.click(screen.getByRole('button', { name: 'Dar entrada' }))
    expect(
      await screen.findByText('Informe a quantidade de cada item.'),
    ).toBeInTheDocument()
    expect(api.receive).not.toHaveBeenCalled()
  })

  it('keeps the form as typed when the API refuses', async () => {
    api.receive.mockRejectedValue(
      Object.assign(new Error('failed'), {
        response: { status: 400, data: { detail: 'Fornecedor inválido.' } },
      }),
    )
    await openEntry()
    await addLine()
    await userEvent.type(screen.getByLabelText('Quantidade CAL-AZU-40'), '2')
    await userEvent.click(screen.getByRole('button', { name: 'Dar entrada' }))

    expect(await screen.findByText('Fornecedor inválido.')).toBeInTheDocument()
    expect(screen.getByLabelText('Quantidade CAL-AZU-40')).toHaveValue('2')
    expect(screen.queryByText('Custo atualizado')).not.toBeInTheDocument()
  })
})

describe('stock entry form guards', () => {
  const { MODAL_ID: CONFIRM_ID, ConfirmModal } = confirmModule

  it('refuses an emptied date instead of saving it as today', async () => {
    await openEntry()
    await addLine()
    await userEvent.type(screen.getByLabelText('Quantidade CAL-AZU-40'), '4')
    await userEvent.clear(screen.getByLabelText('Data de chegada'))
    await userEvent.click(screen.getByRole('button', { name: 'Dar entrada' }))

    expect(
      await screen.findByText('Informe a data de chegada.'),
    ).toBeInTheDocument()
    expect(api.receive).not.toHaveBeenCalled()
  })

  it('explains why a minus sign is not accepted in the quantity', async () => {
    await openEntry()
    await addLine()
    const quantity = screen.getByLabelText('Quantidade CAL-AZU-40')
    await userEvent.type(quantity, '-2')

    expect(quantity).toHaveValue('2')
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Só números positivos. Para tirar estoque, use Ajuste de estoque.',
    )
  })

  it('asks before closing with typed lines and keeps them on cancel', async () => {
    NiceModal.register(CONFIRM_ID, ConfirmModal)
    await openEntry()
    await addLine()
    await userEvent.keyboard('{Escape}')

    expect(await screen.findByText('Descartar esta entrada?')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    await waitFor(() =>
      expect(screen.queryByText('Descartar esta entrada?')).toBeNull(),
    )
    expect(screen.getByLabelText('Quantidade CAL-AZU-40')).toBeInTheDocument()

    await userEvent.keyboard('{Escape}')
    await userEvent.click(
      await screen.findByRole('button', { name: 'Descartar entrada' }),
    )
    await waitFor(() =>
      expect(screen.queryByLabelText('Quantidade CAL-AZU-40')).toBeNull(),
    )
  })

  it('asks before closing when only a header field was typed', async () => {
    NiceModal.register(CONFIRM_ID, ConfirmModal)
    await openEntry()
    await userEvent.type(screen.getByLabelText('Nota fiscal'), 'NF 1')
    await userEvent.keyboard('{Escape}')

    expect(await screen.findByText('Descartar esta entrada?')).toBeVisible()
    expect(screen.getByLabelText('Nota fiscal')).toBeInTheDocument()
  })

  it('closes an untouched form without asking', async () => {
    NiceModal.register(CONFIRM_ID, ConfirmModal)
    await openEntry()
    await userEvent.keyboard('{Escape}')
    await waitFor(() =>
      expect(screen.queryByLabelText('Nota fiscal')).toBeNull(),
    )
    expect(screen.queryByText('Descartar esta entrada?')).toBeNull()
  })

  it('names the variant like the stock table and shows the SKU in the search', async () => {
    api.levels.mockReturnValue({
      data: {
        items: [
          {
            ...level,
            variantName: 'M / Azul',
            attributes: { color: 'Azul', size: 'M' },
          },
        ],
        total: 1,
      },
    })
    await openEntry()
    await userEvent.type(
      screen.getByLabelText('Buscar produto, SKU ou variação'),
      'Calça',
    )
    expect(await screen.findByText('Azul · M · CAL-AZU-40')).toBeInTheDocument()
    expect(screen.queryByText(/M \/ Azul/)).toBeNull()
  })
})

describe('stock page tabs', () => {
  const stockPage = async () => {
    const { Route } = await import('@/routes/_app/stock')
    return Route.options.component as ComponentType
  }

  it('lists purchases for owner and manager', async () => {
    api.search = { tab: 'purchases' }
    api.purchases.mockReturnValue({
      data: {
        data: {
          total: 1,
          items: [
            {
              id: 'p1',
              status: 'RECEIVED',
              supplierId: supplier.id,
              supplierName: 'Jeans do Vale',
              invoiceNumber: 'NF 902',
              notes: null,
              receivedAt: '2026-12-05T12:00:00.000Z',
              totalCents: 110500,
              itemsCount: 3,
              createdAt: '2026-12-05T12:00:00.000Z',
            },
          ],
        },
      },
      isError: false,
      refetch: vi.fn(),
    })
    for (const name of ['owner', 'manager'] as const) {
      role(name)
      const Page = await stockPage()
      const { unmount } = await render(<Page />)
      const row = screen.getByText('Jeans do Vale').closest('tr') as HTMLElement
      expect(within(row).getByText('NF 902')).toBeInTheDocument()
      // Date and time, and no author column while the API does not send one.
      expect(
        within(row).getByText(/\d{2}\/\d{2}\/\d{2,4}.*\d{2}:\d{2}/),
      ).toBeInTheDocument()
      expect(screen.queryByText('Registrada por')).toBeNull()
      expect(within(row).getByText('3 itens')).toBeInTheDocument()
      expect(within(row).getByText(plain(110500))).toBeInTheDocument()
      expect(
        screen.getByRole('button', { name: 'Compras' }),
      ).toBeInTheDocument()
      unmount()
    }
  })

  it('shows who registered the purchase once the API sends it', async () => {
    api.search = { tab: 'purchases' }
    api.purchases.mockReturnValue({
      data: {
        data: {
          total: 1,
          items: [
            {
              id: 'p1',
              status: 'RECEIVED',
              supplierName: 'Jeans do Vale',
              invoiceNumber: null,
              receivedAt: '2026-12-05T12:00:00.000Z',
              receivedByName: 'Ana Souza',
              totalCents: 1000,
              itemsCount: 1,
              createdAt: '2026-12-05T12:00:00.000Z',
            },
          ],
        },
      },
      isError: false,
      refetch: vi.fn(),
    })
    const Page = await stockPage()
    await render(<Page />)
    expect(screen.getByText('Registrada por')).toBeInTheDocument()
    expect(screen.getByText('Ana Souza')).toBeInTheDocument()
  })

  it('never shows the purchases tab or any cost to a cashier', async () => {
    api.search = { tab: 'purchases' }
    role('cashier')
    const Page = await stockPage()
    await render(<Page />)

    expect(
      screen.queryByRole('button', { name: 'Compras' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Entrada' }),
    ).not.toBeInTheDocument()
    // The purchases query is not even enabled for a cashier.
    for (const call of api.purchases.mock.calls) {
      expect(call[1]).toEqual({ query: { enabled: false } })
    }
  })
})

describe('suppliers', () => {
  const suppliersPage = async () => {
    const { Route } = await import('@/routes/_app/suppliers')
    return Route.options.component as ComponentType
  }

  it('shows contact, WhatsApp, lead time, product count and last purchase', async () => {
    const Page = await suppliersPage()
    await render(<Page />)

    const row = screen
      .getByRole('button', { name: 'Jeans do Vale' })
      .closest('tr') as HTMLElement
    expect(within(row).getByText('Rafael Lima')).toBeInTheDocument()
    expect(within(row).getByText('+55 (19) 90000-0202')).toBeInTheDocument()
    expect(within(row).getByText('3')).toBeInTheDocument()
    expect(within(row).getByText('20 dias')).toBeInTheDocument()
    expect(within(row).getByText(/05\/12\/2026/)).toBeInTheDocument()
    // No payable column: the finance module does not exist yet.
    expect(screen.queryByText(/em aberto|a pagar/i)).not.toBeInTheDocument()
  })

  it('sends contact, WhatsApp (digits) and lead time when editing', async () => {
    api.update.mockResolvedValue({ data: supplier })
    NiceModal.register(SUPPLIER_ID, SupplierModal)
    await render(
      <NiceModal.Provider>
        <div />
      </NiceModal.Provider>,
    )
    NiceModal.show(SUPPLIER_ID, { supplier })
    const contact = await screen.findByLabelText('Contato')
    expect(contact).toHaveValue('Rafael Lima')
    await userEvent.clear(contact)
    await userEvent.type(contact, 'Paula Nunes')
    const whatsapp = screen.getByLabelText('WhatsApp')
    await userEvent.clear(whatsapp)
    await userEvent.type(whatsapp, '(11) 90000-0101')
    const lead = screen.getByLabelText('Prazo de entrega (dias)')
    await userEvent.clear(lead)
    await userEvent.type(lead, '12')
    await userEvent.click(
      screen.getByRole('button', { name: 'Salvar fornecedor' }),
    )

    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1))
    expect(api.update.mock.calls[0][0].data).toMatchObject({
      contactName: 'Paula Nunes',
      whatsapp: '11900000101',
      leadTimeDays: 12,
    })
  })

  it('rejects a bad WhatsApp or lead time before calling the API', async () => {
    NiceModal.register(SUPPLIER_ID, SupplierModal)
    await render(
      <NiceModal.Provider>
        <div />
      </NiceModal.Provider>,
    )
    NiceModal.show(SUPPLIER_ID, { supplier })
    const whatsapp = await screen.findByLabelText('WhatsApp')
    await userEvent.clear(whatsapp)
    await userEvent.type(whatsapp, '123')
    const lead = screen.getByLabelText('Prazo de entrega (dias)')
    await userEvent.clear(lead)
    await userEvent.type(lead, '400')
    await userEvent.click(
      screen.getByRole('button', { name: 'Salvar fornecedor' }),
    )

    expect(
      await screen.findByText('WhatsApp com DDD, de 10 a 15 dígitos.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Prazo entre 0 e 365 dias.')).toBeInTheDocument()
    expect(api.update).not.toHaveBeenCalled()
  })

  it('keeps cashiers out of the suppliers page and says why', async () => {
    role('cashier')
    const Page = await suppliersPage()
    await render(<Page />)
    expect(screen.queryByText(/redirected to/)).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Sem permissão')
    expect(screen.getByRole('alert')).toHaveTextContent('Só o dono e o gerente')
  })
})

describe('purchases list', () => {
  it('shows who registered each purchase', async () => {
    const { PurchasesTable } = await import(
      '@/components/stock/purchases-table'
    )
    await render(
      <PurchasesTable
        purchases={[
          {
            id: 'p1',
            status: 'RECEIVED',
            supplierId: null,
            supplierName: null,
            receivedByName: 'Mara Gerente',
            invoiceNumber: null,
            notes: null,
            receivedAt: '2026-12-01T12:00:00.000Z',
            totalCents: 1000,
            itemsCount: 1,
            createdAt: '2026-12-01T12:00:00.000Z',
          },
        ]}
      />,
    )
    expect(
      screen.getByRole('columnheader', { name: 'Registrada por' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Mara Gerente')).toBeInTheDocument()
  })
})
