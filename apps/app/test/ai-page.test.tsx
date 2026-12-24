import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { enMessages, esMessages, ptBRMessages } from './helpers/messages'
import { render } from './helpers/render'
import { navigation, search } from './helpers/router'

/** The assistant page: off state, role, usage and tabs. The API is a fake. */

const mocks = vi.hoisted(() => ({
  role: { isOwner: false, canManage: true, isPending: false },
  status: {} as Record<string, unknown>,
  calls: vi.fn(),
}))

vi.mock('@tanstack/react-router', async () =>
  (await import('./helpers/router')).routerMock(),
)
vi.mock('@/lib/use-store-role', () => ({ useStoreRole: () => mocks.role }))
vi.mock('@repo/api-client/hooks', () => ({
  useGetAiStatus: (options: unknown) => {
    mocks.calls(options)
    return mocks.status
  },
  useAskStore: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateAiExtraction: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useGetAiDraft: () => ({ isPending: true }),
  useConfirmAiDraft: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDiscardAiDraft: () => ({ mutate: vi.fn(), isPending: false }),
  useCreateRestockSuggestion: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
}))

const { Route } = await import('@/routes/_app/ai')
const Page = (
  Route as unknown as { options: { component: () => React.ReactNode } }
).options.component

const on = {
  isPending: false,
  isError: false,
  data: {
    data: {
      enabled: true,
      period: '2026-12',
      usage: [
        { metric: 'aiChat', used: 12, limit: 300 },
        { metric: 'aiExtraction', used: 1, limit: 150 },
        { metric: 'aiSummary', used: 0, limit: 60 },
        { metric: 'aiRestock', used: 2, limit: null },
      ],
      spend: { usedMicroUsd: 2_500_000, limitMicroUsd: 10_000_000 },
    },
  },
}

beforeEach(() => {
  mocks.role = { isOwner: false, canManage: true, isPending: false }
  Object.keys(search).forEach(key => {
    delete search[key]
  })
})

describe('Assistant page', () => {
  it('says the AI is off and offers the non-AI way', async () => {
    mocks.status = {
      isPending: false,
      isError: false,
      data: { data: { enabled: false } },
    }
    await render(<Page />)
    const off = screen.getByTestId('ai-off')
    expect(off).toHaveTextContent('IA desligada nesta instalação')
    expect(
      screen.getByRole('link', { name: 'Cadastrar produtos à mão' }),
    ).toBeVisible()
    expect(screen.queryByTestId('ai-usage')).toBeNull()
    expect(screen.queryByRole('tab')).toBeNull()
  })

  it('shows what was used and the spend, with the three tabs', async () => {
    mocks.status = on
    await render(<Page />)
    const usage = screen.getByTestId('ai-usage')
    expect(usage).toHaveTextContent('12 de 300')
    expect(usage).toHaveTextContent('2 (sem limite)')
    expect(usage).toHaveTextContent('US$ 2,50 de US$ 10,00')
    expect(screen.getByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      '25',
    )
    expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual([
      'Pergunte à sua loja',
      'Cadastro por foto',
      'Reposição',
    ])
  })

  it('moves to another tab through the address', async () => {
    mocks.status = on
    const user = userEvent.setup()
    await render(<Page />)
    await user.click(screen.getByRole('tab', { name: 'Reposição' }))
    expect(navigation.navigate).toHaveBeenCalledWith({
      to: '/ai',
      search: { tab: 'restock' },
    })
  })

  it('offers a retry when the status cannot be read', async () => {
    const refetch = vi.fn()
    mocks.status = { isPending: false, isError: true, data: undefined, refetch }
    await render(<Page />)
    expect(screen.queryByTestId('ai-off')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /tentar/i }))
    expect(refetch).toHaveBeenCalled()
  })

  it('shows nothing and asks nothing for a cashier', async () => {
    mocks.role = { isOwner: false, canManage: false, isPending: false }
    mocks.calls.mockClear()
    mocks.status = on
    await render(<Page />)
    expect(screen.queryByTestId('ai-usage')).toBeNull()
    expect(screen.queryByRole('tab')).toBeNull()
    for (const [options] of mocks.calls.mock.calls) {
      expect((options as { query: { enabled: boolean } }).query.enabled).toBe(
        false,
      )
    }
  })
})

describe('assistant texts in every language', () => {
  const flat = (value: unknown, prefix = ''): string[] =>
    value !== null && typeof value === 'object'
      ? Object.entries(value).flatMap(([key, inner]) =>
          flat(inner, `${prefix}${key}.`),
        )
      : [prefix.slice(0, -1)]
  // Plural suffixes differ between languages; compare the base keys.
  const base = (keys: string[]) =>
    [
      ...new Set(
        keys.map(key => key.replace(/_(zero|one|two|few|many|other)$/, '')),
      ),
    ].sort()

  it.each([
    ['en', enMessages],
    ['es', esMessages],
  ])('%s has the same keys as pt-BR', (_name, messages) => {
    expect(base(flat(messages.assistant))).toEqual(
      base(flat(ptBRMessages.assistant)),
    )
    expect(messages.backoffice.nav.assistant).toBeTruthy()
  })

  it('never leaves a message empty', () => {
    for (const messages of [ptBRMessages, enMessages, esMessages]) {
      const walk = (node: unknown) => {
        if (typeof node === 'string') expect(node.trim()).not.toBe('')
        else if (node && typeof node === 'object')
          for (const inner of Object.values(node)) walk(inner)
      }
      walk(messages.assistant)
    }
  })
})
