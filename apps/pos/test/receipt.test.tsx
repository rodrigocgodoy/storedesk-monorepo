import { screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Receipt } from '@/components/payment/receipt'
import { render } from './helpers/render'

const api = vi.hoisted(() => ({ getSaleReceipt: vi.fn() }))
vi.mock('@repo/api-client/hooks', () => api)

const base = {
  store: {
    name: 'Trama Moda',
    legalName: null,
    document: null,
    phone: null,
    address: null,
    footer: null,
  },
  code: 'CX1-000007',
  status: 'COMPLETED',
  occurredAt: '2026-12-24T12:00:00Z',
  registerCode: 'CX1',
  cashierName: 'Ana',
  items: [
    {
      description: 'Camiseta M / Preta',
      unit: 'UNIT',
      quantityMilli: 2000,
      unitPriceCents: 5990,
      discountCents: 0,
      orderDiscountShareCents: 0,
      totalCents: 11980,
    },
  ],
  subtotalCents: 11980,
  itemDiscountCents: 0,
  orderDiscountCents: 0,
  totalCents: 11980,
  changeCents: 2020,
  payments: [
    {
      method: 'CASH',
      amountCents: 11980,
      tenderedCents: 14000,
      installments: null,
    },
  ],
}

describe('Receipt', () => {
  beforeEach(() => api.getSaleReceipt.mockReset())

  it('shows the sale, total, change and the not-fiscal notice', async () => {
    api.getSaleReceipt.mockResolvedValue({ data: base })
    render(<Receipt saleId="s1" />)
    expect(await screen.findByText('Trama Moda')).toBeInTheDocument()
    expect(screen.getByText(/CX1-000007/)).toBeInTheDocument()
    expect(screen.getAllByText(/119,80/).length).toBeGreaterThan(0)
    expect(screen.getByText(/20,20/)).toBeInTheDocument()
    expect(screen.getByText(/sem valor fiscal/i)).toBeInTheDocument()
  })

  it('marks a cancelled sale', async () => {
    api.getSaleReceipt.mockResolvedValue({
      data: { ...base, status: 'CANCELLED' },
    })
    render(<Receipt saleId="s1" />)
    expect(await screen.findByText(/venda cancelada/i)).toBeInTheDocument()
  })

  it('shows each line at shelf price and the order discount on its own row', async () => {
    // 2 × 59,90 and 1 × 20,00 with R$ 10,00 off the whole sale, shared 8,00 / 2,00.
    api.getSaleReceipt.mockResolvedValue({
      data: {
        ...base,
        items: [
          {
            description: 'Camiseta',
            unit: 'UNIT',
            quantityMilli: 2000,
            unitPriceCents: 5990,
            discountCents: 0,
            orderDiscountShareCents: 800,
            totalCents: 11180,
          },
          {
            description: 'Meia',
            unit: 'UNIT',
            quantityMilli: 1000,
            unitPriceCents: 2000,
            discountCents: 0,
            orderDiscountShareCents: 200,
            totalCents: 1800,
          },
        ],
        subtotalCents: 13980,
        orderDiscountCents: 1000,
        totalCents: 12980,
        changeCents: 0,
        payments: [
          {
            method: 'CASH',
            amountCents: 12980,
            tenderedCents: 12980,
            installments: null,
          },
        ],
      },
    })
    render(<Receipt saleId="s1" />)
    await screen.findByText('Camiseta')
    // The line value is quantity × price, not the share-reduced total.
    expect(screen.getByText(/119,80/)).toBeInTheDocument()
    expect(screen.queryByText(/111,80/)).toBeNull()
    expect(screen.getByText('Desconto do pedido')).toBeInTheDocument()
    expect(screen.getByText(/−R\$\s*10,00/)).toBeInTheDocument()
    expect(screen.getByText(/139,80/)).toBeInTheDocument()
  })
})
