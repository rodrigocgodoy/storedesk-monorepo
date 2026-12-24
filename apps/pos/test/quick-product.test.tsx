import { renderHook, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QuickProductDialog } from '@/components/sale/quick-product-dialog'
import { useBarcode } from '@/hooks/use-barcode'
import { render } from './helpers/render'

const api = vi.hoisted(() => ({
  createQuickProduct: vi.fn(),
  findVariantByBarcode: vi.fn(),
}))
vi.mock('@repo/api-client/hooks', () => api)
vi.mock('sonner', () => ({ toast: { error: vi.fn(), warning: vi.fn() } }))

const notFound = Object.assign(new Error('x'), {
  response: { status: 404, data: {} },
})

describe('unknown barcode', () => {
  beforeEach(() => {
    api.createQuickProduct.mockReset()
    api.findVariantByBarcode.mockReset().mockRejectedValue(notFound)
  })

  it('reports the unknown code to the screen instead of a bare error', async () => {
    const onUnknown = vi.fn()
    const { result } = renderHook(() => useBarcode([], vi.fn(), onUnknown))
    await result.current('7890001')
    expect(onUnknown).toHaveBeenCalledWith('7890001')
  })

  it('registers with one request and hands the item to the cart', async () => {
    api.createQuickProduct.mockResolvedValue({
      data: {
        name: 'Meia',
        unit: 'UNIT',
        variants: [{ id: 'v9', name: 'Meia', priceCents: 1500 }],
      },
    })
    const onCreated = vi.fn()
    const onClose = vi.fn()
    await render(
      <QuickProductDialog
        code="7890001"
        onClose={onClose}
        onCreated={onCreated}
      />,
    )
    expect(screen.getByLabelText('Código de barras')).toHaveValue('7890001')
    await userEvent.type(screen.getByLabelText('Nome do produto'), 'Meia')
    await userEvent.type(screen.getByLabelText('Preço de venda'), '15,00')
    await userEvent.click(
      screen.getByRole('button', { name: 'Cadastrar e adicionar' }),
    )
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(api.createQuickProduct).toHaveBeenCalledTimes(1)
    expect(api.createQuickProduct).toHaveBeenCalledWith({
      name: 'Meia',
      priceCents: 1500,
      barcode: '7890001',
    })
    expect(onCreated.mock.calls[0][0]).toMatchObject({
      variantId: 'v9',
      priceCents: 1500,
      quantityMilli: 1000,
    })
    expect(onClose).toHaveBeenCalled()
  })

  it('says so when the code is already taken', async () => {
    api.createQuickProduct.mockRejectedValue(
      Object.assign(new Error('x'), { response: { status: 409, data: {} } }),
    )
    await render(
      <QuickProductDialog code="1" onClose={vi.fn()} onCreated={vi.fn()} />,
    )
    await userEvent.type(screen.getByLabelText('Nome do produto'), 'A')
    await userEvent.type(screen.getByLabelText('Preço de venda'), '1,00')
    await userEvent.click(
      screen.getByRole('button', { name: 'Cadastrar e adicionar' }),
    )
    expect(
      await screen.findByText('Este código já existe na loja.'),
    ).toBeInTheDocument()
  })
})

describe('quick register approval', () => {
  const problem = (status: number, data: Record<string, unknown>) =>
    Object.assign(new Error('x'), { response: { status, data } })
  const created = {
    data: {
      name: 'Meia',
      unit: 'UNIT',
      variants: [{ id: 'v9', name: 'Meia', priceCents: 1500 }],
    },
  }

  async function fill(onCreated = vi.fn()) {
    await render(
      <QuickProductDialog
        code="7890001"
        onClose={vi.fn()}
        onCreated={onCreated}
      />,
    )
    await userEvent.type(screen.getByLabelText('Nome do produto'), 'Meia')
    await userEvent.type(screen.getByLabelText('Preço de venda'), '15,00')
    await userEvent.click(
      screen.getByRole('button', { name: 'Cadastrar e adicionar' }),
    )
    return onCreated
  }

  beforeEach(() => api.createQuickProduct.mockReset())

  it('asks for the PIN and resends with it', async () => {
    api.createQuickProduct
      .mockRejectedValueOnce(
        problem(403, { code: 'approval_required', reason: 'quickProduct' }),
      )
      .mockResolvedValueOnce(created)
    const onCreated = await fill()
    const pin = await screen.findByLabelText(/PIN/i)
    await userEvent.type(pin, '1234')
    await userEvent.click(
      screen.getByRole('button', { name: /autorizar|confirmar/i }),
    )
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(api.createQuickProduct).toHaveBeenLastCalledWith(
      expect.objectContaining({ approval: { pin: '1234' } }),
    )
  })

  it('says the PIN is wrong and lets the manager retry', async () => {
    api.createQuickProduct
      .mockRejectedValueOnce(problem(403, { code: 'approval_required' }))
      .mockRejectedValueOnce(problem(403, { code: 'approval_invalid_pin' }))
    await fill()
    await userEvent.type(await screen.findByLabelText(/PIN/i), '0000')
    await userEvent.click(
      screen.getByRole('button', { name: /autorizar|confirmar/i }),
    )
    expect(
      await screen.findByText(/PIN (incorreto|inválido)|incorreto/i),
    ).toBeVisible()
  })

  it('shows the lockout time in minutes', async () => {
    api.createQuickProduct
      .mockRejectedValueOnce(problem(403, { code: 'approval_required' }))
      .mockRejectedValueOnce(
        problem(429, {
          code: 'approval_rate_limited',
          retryAfterSeconds: 1800,
        }),
      )
    await fill()
    await userEvent.type(await screen.findByLabelText(/PIN/i), '0000')
    await userEvent.click(
      screen.getByRole('button', { name: /autorizar|confirmar/i }),
    )
    expect(await screen.findByText(/30 min/)).toBeVisible()
  })

  it('shows the demo notice for a disabled action', async () => {
    api.createQuickProduct.mockRejectedValueOnce(
      problem(403, { code: 'demo_action_disabled' }),
    )
    await fill()
    expect(await screen.findByText('Desligado na demonstração')).toBeVisible()
  })
})
