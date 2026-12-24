import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CashFlow } from '@/components/finance/cash-flow'
import { loadFailed } from '@/lib/load-failed'
import { render } from './helpers/render'

const day = (date: string, forecastInCents = 0) => ({
  date,
  forecastInCents,
  forecastOutCents: 0,
  realizedInCents: 0,
  realizedOutCents: 0,
})

let state: Record<string, unknown> = {}

vi.mock('@repo/api-client/hooks', () => ({
  useGetCashFlow: () => state,
}))

const flow = {
  openingBalanceCents: 10000,
  days: [
    day('2026-12-01', 5000),
    day('2026-12-02'),
    day('2026-12-03'),
    day('2026-12-04', 2000),
  ],
  totals: {
    forecastInCents: 7000,
    forecastOutCents: 0,
    realizedInCents: 0,
    realizedOutCents: 0,
  },
}

const range = { from: '2026-12-01', to: '2026-12-04' }

beforeEach(() => {
  state = { data: { data: flow }, isError: false, failureCount: 0 }
})

describe('CashFlow', () => {
  it('hides days with no movement and says how many, with a control to show all', async () => {
    const user = userEvent.setup()
    await render(<CashFlow {...range} onRange={vi.fn()} />)

    expect(screen.getByText('2 dias sem movimento ocultos')).toBeInTheDocument()
    // header row + the two days with movement
    expect(screen.getAllByRole('row')).toHaveLength(3)

    await user.click(
      screen.getByRole('button', { name: 'Mostrar todos os dias' }),
    )
    expect(screen.getAllByRole('row')).toHaveLength(5)
    expect(screen.getByText('Todos os dias estão visíveis')).toBeInTheDocument()

    await user.click(
      screen.getByRole('button', { name: 'Ocultar dias sem movimento' }),
    )
    expect(screen.getAllByRole('row')).toHaveLength(3)
  })

  it('shows the error on the first failure, while retries go on', async () => {
    state = {
      data: undefined,
      isError: false,
      failureCount: 1,
      refetch: vi.fn(),
    }
    await render(<CashFlow {...range} onRange={vi.fn()} />)

    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Tentar de novo' }),
    ).toBeInTheDocument()
  })
})

describe('loadFailed', () => {
  it('is true after the first failure only while there is no data', () => {
    expect(loadFailed({ isError: false, failureCount: 0 })).toBe(false)
    expect(loadFailed({ isError: false, failureCount: 1 })).toBe(true)
    expect(loadFailed({ isError: true, failureCount: 4 })).toBe(true)
    expect(loadFailed({ isError: false, failureCount: 1, data: {} })).toBe(
      false,
    )
  })
})
