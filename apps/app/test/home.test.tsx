import { screen } from '@testing-library/react'
import type { ComponentType } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from './helpers/render'

vi.mock('@tanstack/react-router', async () =>
  (await import('./helpers/router')).routerMock(),
)

const member = vi.hoisted(() => ({ role: 'owner' }))
vi.mock('@repo/utils/auth-client', () => ({
  authClient: {
    useActiveMember: () => ({ data: member, isPending: false }),
  },
}))

const api = vi.hoisted(() => ({
  useGetDashboard: vi.fn(),
  useListSales: vi.fn(),
  useListFinancialEntries: vi.fn(),
  useListCashSessions: vi.fn(),
}))
vi.mock('@repo/api-client/hooks', () => api)

const { Route } = await import('@/routes/_app/index')
const Home = Route.options.component as ComponentType

const list = (total: number, items: unknown[] = []) => ({
  data: { data: { total, items } },
  isError: false,
  isPending: false,
  refetch: vi.fn(),
})

const day = {
  period: 'today',
  from: '2026-12-24',
  to: '2026-12-24',
  revenueCents: 100000,
  grossProfitCents: 42500,
  salesCount: 4,
  averageTicketCents: 25000,
  previous: {
    from: '2026-12-23',
    to: '2026-12-23',
    until: '2026-12-23T15:00:00.000Z',
    revenueCents: 80000,
    grossProfitCents: 50000,
    salesCount: 0,
    averageTicketCents: 0,
  },
  salesByHour: [{ hour: 10, salesCount: 4, revenueCents: 100000 }],
  paymentMethods: [{ method: 'PIX', amountCents: 100000, count: 4 }],
  topProducts: [],
  lowStock: { items: [], total: 0 },
  openCashSessions: [],
}

const answer = (data: unknown, extra: object = {}) => ({
  data: data ? { data } : undefined,
  dataUpdatedAt: Date.now(),
  isError: false,
  refetch: vi.fn(),
  ...extra,
})

describe('Home', () => {
  beforeEach(() => {
    member.role = 'owner'
    api.useGetDashboard.mockReturnValue(answer(day))
    api.useListSales.mockReturnValue(list(2))
    api.useListFinancialEntries.mockReturnValue(list(0))
    api.useListCashSessions.mockReturnValue(
      list(1, [{ id: 's1', registerName: 'Balcão', differenceCents: -500 }]),
    )
  })

  it('shows the numbers, the margin and what needs attention', async () => {
    await render(<Home />)

    expect(screen.getByText('Margem de 42,5%')).toBeInTheDocument()
    expect(
      screen.getByText('+25% vs. ontem até este horário'),
    ).toBeInTheDocument()
    expect(
      screen.getByText('-15% vs. ontem até este horário'),
    ).toBeInTheDocument()
    expect(screen.getAllByText('Sem vendas no período anterior')).toHaveLength(
      2,
    )
    expect(screen.getByText('2 vendas para conferir')).toBeInTheDocument()
    expect(
      screen.getByText(/Balcão fechou faltando R\$\s5,00/),
    ).toBeInTheDocument()
  })

  it('says there are no sales yet', async () => {
    api.useGetDashboard.mockReturnValue(
      answer({ ...day, salesCount: 0, revenueCents: 0 }),
    )

    await render(<Home />)

    expect(screen.getByText('Ainda não há vendas hoje.')).toBeInTheDocument()
  })

  it('offers a retry when the report does not load', async () => {
    api.useGetDashboard.mockReturnValue(answer(undefined, { isError: true }))

    await render(<Home />)

    expect(
      screen.getByRole('button', { name: 'Tentar de novo' }),
    ).toBeInTheDocument()
  })

  it('shows a cashier no numbers and asks the server for none', async () => {
    member.role = 'cashier'
    api.useGetDashboard.mockClear()

    await render(<Home />)

    expect(screen.getByText('Bom trabalho no caixa')).toBeInTheDocument()
    expect(api.useGetDashboard).not.toHaveBeenCalled()
  })
})
