import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ClosingSummary } from '@/components/ai/closing-summary'
import { Restock } from '@/components/ai/restock'
import { render } from './helpers/render'

/**
 * Closing summary and restock plan. The model is a fake: what the screen must
 * guarantee is that numbers show as the server sent them, that the source
 * (AI or fixed text) is said, and that nothing leaves without a click.
 */

const mocks = vi.hoisted(() => ({
  canManage: true,
  status: { data: { data: { enabled: true } }, isPending: false },
  createSummary: vi.fn(),
  saveSummary: vi.fn(),
  createRestock: vi.fn(),
  discard: vi.fn(),
}))

vi.mock('@/lib/use-store-role', () => ({
  useStoreRole: () => ({ canManage: mocks.canManage }),
}))
vi.mock('@repo/api-client/hooks', () => ({
  useGetAiStatus: () => mocks.status,
  useCreateClosingSummary: () => ({
    mutateAsync: mocks.createSummary,
    isPending: false,
  }),
  useSaveClosingSummary: () => ({
    mutateAsync: mocks.saveSummary,
    isPending: false,
  }),
  useCreateRestockSuggestion: () => ({
    mutateAsync: mocks.createRestock,
    isPending: false,
  }),
  useDiscardAiDraft: () => ({ mutate: mocks.discard, isPending: false }),
}))

const problem = (status: number, data: Record<string, unknown> = {}) =>
  Object.assign(new Error(`HTTP ${status}`), { response: { status, data } })

const summary = (source: 'ai' | 'fallback') => ({
  data: {
    source,
    summary: {
      headline: 'Fechou com R$ 150,50 na gaveta.',
      highlights: ['PIX foi a maior parte das vendas.'],
      anomalies: [],
      runningOut: ['Camiseta P'],
    },
  },
})

describe('ClosingSummary', () => {
  it('writes the summary, says it is from the AI and saves on click', async () => {
    mocks.canManage = true
    mocks.status = { data: { data: { enabled: true } }, isPending: false }
    mocks.createSummary.mockResolvedValue(summary('ai'))
    mocks.saveSummary.mockResolvedValue({
      data: { savedAt: '2026-12-24T15:00:00.000Z' },
    })
    const user = userEvent.setup()
    await render(<ClosingSummary sessionId="s1" />)

    expect(mocks.createSummary).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Gerar resumo' }))
    expect(mocks.createSummary).toHaveBeenCalledWith({
      data: { cashSessionId: 's1' },
    })

    const source = await screen.findByTestId('closing-source')
    expect(source).toHaveAttribute('data-source', 'ai')
    expect(source).toHaveTextContent('Escrito pela IA')
    expect(screen.getByText('Destaques')).toBeInTheDocument()
    expect(screen.getByText('Acabando')).toBeInTheDocument()
    // An empty list shows no heading.
    expect(screen.queryByText('Fora do normal')).toBeNull()

    expect(mocks.saveSummary).not.toHaveBeenCalled()
    await user.click(
      screen.getByRole('button', { name: 'Salvar no fechamento' }),
    )
    await waitFor(() =>
      expect(mocks.saveSummary).toHaveBeenCalledWith({
        data: {
          cashSessionId: 's1',
          summary: summary('ai').data.summary,
        },
      }),
    )
    expect(await screen.findByRole('status')).toHaveTextContent('Salvo em')
    expect(
      screen.getByRole('button', { name: 'Salvar no fechamento' }),
    ).toBeDisabled()
  })

  it('tells the fixed text apart from the AI text', async () => {
    mocks.canManage = true
    mocks.status = { data: { data: { enabled: true } }, isPending: false }
    mocks.createSummary.mockResolvedValue(summary('fallback'))
    const user = userEvent.setup()
    await render(<ClosingSummary sessionId="s1" />)
    await user.click(screen.getByRole('button', { name: 'Gerar resumo' }))
    const source = await screen.findByTestId('closing-source')
    expect(source).toHaveAttribute('data-source', 'fallback')
    expect(source).toHaveTextContent('Texto padrão (sem IA)')
  })

  it('translates a quota failure and a still-open session', async () => {
    mocks.canManage = true
    mocks.status = { data: { data: { enabled: true } }, isPending: false }
    const user = userEvent.setup()
    mocks.createSummary.mockRejectedValue(
      problem(429, { resource: 'aiSummary' }),
    )
    await render(<ClosingSummary sessionId="s1" />)
    await user.click(screen.getByRole('button', { name: 'Gerar resumo' }))
    expect(await screen.findByRole('alert')).toHaveAttribute(
      'data-error',
      'quotaExceeded',
    )

    mocks.createSummary.mockRejectedValue(problem(409))
    await user.click(screen.getByRole('button', { name: 'Gerar resumo' }))
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveAttribute(
        'data-error',
        'draftNotPending',
      ),
    )
  })

  it('points to the non-AI way when the AI is off', async () => {
    mocks.canManage = true
    mocks.status = { data: { data: { enabled: false } }, isPending: false }
    await render(<ClosingSummary sessionId="s1" />)
    expect(screen.getByTestId('ai-off')).toHaveTextContent(
      'IA desligada nesta instalação',
    )
    expect(screen.queryByRole('button', { name: 'Gerar resumo' })).toBeNull()
  })

  it('shows nothing to a cashier', async () => {
    mocks.canManage = false
    const { container } = await render(<ClosingSummary sessionId="s1" />)
    expect(container).toBeEmptyDOMElement()
  })
})

const plan = (items: unknown[]) => ({
  data: {
    draftId: 'd1',
    source: 'ai',
    plan: {
      summary: 'Repor camisetas.',
      windowDays: 30,
      targetDays: 30,
      items,
    },
  },
})

const item = (over: Record<string, unknown>) => ({
  variantId: 'v1',
  productName: 'Camiseta',
  variantName: 'P',
  unit: 'UNIT',
  stockMilli: 2000,
  soldMilli: 10000,
  coverageDays: 6,
  suggestedMilli: 8000,
  urgency: 'now',
  reason: 'Vende rápido.',
  ...over,
})

describe('Restock', () => {
  it('lists urgent items first and shows the quantity the server computed', async () => {
    mocks.createRestock.mockResolvedValue(
      plan([
        item({ variantId: 'v3', productName: 'Meia', urgency: 'watch' }),
        item({ variantId: 'v1', productName: 'Camiseta', urgency: 'now' }),
        item({ variantId: 'v2', productName: 'Boné', urgency: 'soon' }),
      ]),
    )
    const user = userEvent.setup()
    await render(<Restock />)
    await user.selectOptions(screen.getByLabelText('Cobertura desejada'), '45')
    await user.click(screen.getByRole('button', { name: 'Sugerir reposição' }))
    expect(mocks.createRestock).toHaveBeenCalledWith({
      data: { targetDays: 45 },
    })

    const table = await screen.findByTestId('restock-plan')
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows.map(row => row.getAttribute('data-urgency'))).toEqual([
      'now',
      'soon',
      'watch',
    ])
    expect(rows[0]).toHaveTextContent('Camiseta')
    expect(rows[0]).toHaveTextContent('8 un.')
    expect(rows[0]).toHaveTextContent('Agora')
    expect(table).toHaveTextContent('Ordem e explicações escritas pela IA')
  })

  it('shows a dash where there is no coverage and says when nothing is needed', async () => {
    mocks.createRestock.mockResolvedValueOnce(
      plan([item({ coverageDays: null, reason: null })]),
    )
    const user = userEvent.setup()
    await render(<Restock />)
    await user.click(screen.getByRole('button', { name: 'Sugerir reposição' }))
    const row = (await screen.findAllByRole('row'))[1]
    expect(row).toHaveTextContent('—')

    mocks.createRestock.mockResolvedValueOnce(plan([]))
    await user.click(screen.getByRole('button', { name: 'Sugerir reposição' }))
    expect(
      await screen.findByText('Nenhum item precisa de reposição agora.'),
    ).toBeInTheDocument()
  })

  it('discards the draft and clears the plan', async () => {
    mocks.createRestock.mockResolvedValue(plan([item({})]))
    mocks.discard.mockImplementation((_vars, opts) => opts.onSettled())
    const user = userEvent.setup()
    await render(<Restock />)
    await user.click(screen.getByRole('button', { name: 'Sugerir reposição' }))
    await screen.findByTestId('restock-plan')
    await user.click(screen.getByRole('button', { name: 'Descartar' }))
    expect(mocks.discard).toHaveBeenCalledWith(
      { draftId: 'd1' },
      expect.anything(),
    )
    await waitFor(() => expect(screen.queryByTestId('restock-plan')).toBeNull())
  })

  it('translates a quota failure', async () => {
    mocks.createRestock.mockRejectedValue(
      problem(429, { resource: 'aiRestock' }),
    )
    const user = userEvent.setup()
    await render(<Restock />)
    await user.click(screen.getByRole('button', { name: 'Sugerir reposição' }))
    expect(await screen.findByRole('alert')).toHaveAttribute(
      'data-error',
      'quotaExceeded',
    )
  })
})
