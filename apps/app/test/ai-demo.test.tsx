import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { DemoAsk } from '@/components/ai/demo-widget'
import { render } from './helpers/render'

/** The public demo widget: six cached questions, a few free ones, no key needed to hide. */

const mocks = vi.hoisted(() => ({
  questions: {} as Record<string, unknown>,
  ask: vi.fn(),
}))

vi.mock('@repo/api-client/hooks', () => ({
  useGetAiDemoQuestions: () => mocks.questions,
  useAskAiDemo: () => ({ mutateAsync: mocks.ask, isPending: false }),
}))

const problem = (status: number, data: Record<string, unknown> = {}) =>
  Object.assign(new Error(`HTTP ${status}`), { response: { status, data } })

const ready = () => {
  mocks.questions = {
    isPending: false,
    isError: false,
    data: {
      data: {
        enabled: true,
        freeQuestionsPerVisitor: 3,
        questions: [
          { id: 'q1', text: 'Quanto vendi hoje?' },
          { id: 'q2', text: 'O que está acabando?' },
        ],
      },
    },
  }
}

const answer = (over: Record<string, unknown> = {}) => ({
  data: {
    status: 'answered',
    source: 'cache',
    answer: 'Vendeu R$ 980,00.',
    chart: null,
    freeQuestionsLeft: 3,
    ...over,
  },
})

describe('DemoAsk', () => {
  it('answers a suggested question without spending a free one', async () => {
    ready()
    mocks.ask.mockResolvedValue(answer())
    const user = userEvent.setup()
    await render(<DemoAsk />)
    expect(screen.getByTestId('demo-left')).toHaveTextContent(
      '3 perguntas livres restantes hoje',
    )
    await user.click(screen.getByRole('button', { name: 'Quanto vendi hoje?' }))
    expect(mocks.ask).toHaveBeenCalledWith({ data: { questionId: 'q1' } })
    const shown = await screen.findByTestId('demo-answer')
    expect(shown).toHaveTextContent('Vendeu R$ 980,00.')
    expect(shown).toHaveTextContent('Resposta de exemplo')
  })

  it('counts the free questions down and locks the field at zero', async () => {
    ready()
    mocks.ask.mockResolvedValue(answer({ source: 'ai', freeQuestionsLeft: 0 }))
    const user = userEvent.setup()
    await render(<DemoAsk />)
    await user.type(screen.getByLabelText('Escreva sua pergunta'), 'e ontem?')
    await user.click(screen.getByRole('button', { name: 'Perguntar' }))
    expect(mocks.ask).toHaveBeenCalledWith({ data: { question: 'e ontem?' } })
    await waitFor(() =>
      expect(screen.getByTestId('demo-left')).toHaveTextContent(
        'Sem perguntas livres hoje',
      ),
    )
    expect(screen.getByLabelText('Escreva sua pergunta')).toBeDisabled()
    // Suggested ones stay available.
    expect(
      screen.getByRole('button', { name: 'Quanto vendi hoje?' }),
    ).toBeEnabled()
  })

  it.each([
    [404, {}, 'demoNotCached'],
    [429, { resource: 'aiDemoQuestion' }, 'demoVisitorLimit'],
    [429, { resource: 'aiDemoSpendMicroUsd' }, 'demoBudgetReached'],
    [403, { code: 'demo_action_disabled' }, 'demoActionDisabled'],
  ])('says %i in its own words', async (status, data, key) => {
    ready()
    mocks.ask.mockRejectedValue(problem(status, data))
    const user = userEvent.setup()
    await render(<DemoAsk />)
    await user.click(screen.getByRole('button', { name: 'Quanto vendi hoje?' }))
    expect(await screen.findByRole('alert')).toHaveAttribute('data-error', key)
  })

  it('disappears when the API says the AI is off (503)', async () => {
    ready()
    mocks.ask.mockRejectedValue(problem(503))
    const user = userEvent.setup()
    await render(<DemoAsk />)
    await user.click(screen.getByRole('button', { name: 'Quanto vendi hoje?' }))
    await waitFor(() => expect(screen.queryByTestId('demo-ai')).toBeNull())
  })

  it.each([
    [
      'disabled',
      { isPending: false, isError: false, data: { data: { enabled: false } } },
    ],
    ['failed', { isPending: false, isError: true, data: undefined }],
    ['loading', { isPending: true, isError: false, data: undefined }],
  ])('is hidden while %s', async (_name, state) => {
    mocks.questions = state
    await render(<DemoAsk />)
    expect(screen.queryByTestId('demo-ai')).toBeNull()
  })
})
