import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { AskStore } from '@/components/ai/chat'
import { i18n, render } from './helpers/render'

/**
 * "Ask your store": the four answer statuses, the chart drawn as sent, the
 * conversation kept between questions and every AI error told in the screen
 * language. The model is a fake: nothing here reaches a real one.
 */

const ask = vi.hoisted(() => vi.fn())

vi.mock('@repo/api-client/hooks', () => ({
  useAskStore: () => ({ mutateAsync: ask, isPending: false }),
}))

// Shaped like the client's HTTP errors: an Error carrying the response.
const problem = (status: number, data: Record<string, unknown> = {}) =>
  Object.assign(new Error(`HTTP ${status}`), { response: { status, data } })

const answer = (over: Record<string, unknown>) => ({
  data: {
    conversationId: 'c1',
    status: 'answered',
    answer: 'Você vendeu R$ 1.250,00 hoje.',
    chart: null,
    ...over,
  },
})

async function ask1(text: string) {
  const user = userEvent.setup()
  await user.type(screen.getByLabelText('Sua pergunta'), text)
  await user.click(screen.getByRole('button', { name: 'Perguntar' }))
  return user
}

describe('AskStore', () => {
  it('asks with a suggested question and keeps the conversation', async () => {
    ask.mockResolvedValue(answer({}))
    const user = userEvent.setup()
    await render(<AskStore />)

    await user.click(screen.getByRole('button', { name: 'Quanto vendi hoje?' }))
    await waitFor(() =>
      expect(ask).toHaveBeenCalledWith({
        data: { question: 'Quanto vendi hoje?' },
      }),
    )
    const first = await screen.findByTestId('ai-answer')
    expect(first).toHaveTextContent('Você vendeu R$ 1.250,00 hoje.')
    // The amount never breaks across lines.
    expect(first.querySelector('.whitespace-nowrap')).toHaveTextContent(
      'R$ 1.250,00',
    )

    await user.type(screen.getByLabelText('Sua pergunta'), 'E ontem?')
    await user.click(screen.getByRole('button', { name: 'Perguntar' }))
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(2))
    expect(ask.mock.calls[1]?.[0]).toEqual({
      data: { question: 'E ontem?', conversationId: 'c1' },
    })
  })

  it.each([
    ['no_data', 'Sem dados'],
    ['out_of_scope', 'Fora do que eu consigo responder'],
    ['needs_clarification', 'Preciso de mais detalhe'],
  ])('marks a %s answer', async (status, label) => {
    ask.mockResolvedValue(answer({ status, answer: 'Texto.' }))
    await render(<AskStore />)
    await ask1('algo')
    const card = await screen.findByTestId('ai-answer')
    expect(card).toHaveAttribute('data-status', status)
    expect(within(card).getByTestId(`status-${status}`)).toHaveTextContent(
      label,
    )
  })

  it('shows no badge for a plain answer', async () => {
    ask.mockResolvedValue(answer({}))
    await render(<AskStore />)
    await ask1('algo')
    await screen.findByTestId('ai-answer')
    expect(screen.queryByTestId('status-answered')).toBeNull()
  })

  it('draws the chart exactly as the server sent it', async () => {
    ask.mockResolvedValue(
      answer({
        chart: {
          type: 'bar',
          xField: 'method',
          yField: 'total',
          data: [
            { method: 'PIX', total: 800 },
            { method: 'CASH', total: 450 },
            { method: 'BAD', total: 'x' },
          ],
        },
      }),
    )
    await render(<AskStore />)
    await ask1('pagamentos')
    const chart = await screen.findByTestId('ai-chart')
    // The row without a number is dropped, nothing is guessed.
    expect(within(chart).getAllByRole('row')).toHaveLength(3)
    expect(
      within(chart).getByRole('rowheader', { name: 'PIX' }),
    ).toBeInTheDocument()
    expect(within(chart).queryByRole('rowheader', { name: 'BAD' })).toBeNull()
  })

  it.each(['line', 'pie'] as const)('draws a %s chart', async type => {
    ask.mockResolvedValue(
      answer({
        chart: {
          type,
          xField: 'day',
          yField: 'total',
          data: [
            { day: 'seg', total: 10 },
            { day: 'ter', total: 30 },
          ],
        },
      }),
    )
    await render(<AskStore />)
    await ask1('semana')
    expect(await screen.findByTestId('ai-chart')).toBeInTheDocument()
  })

  const failures: [number, Record<string, unknown>, string][] = [
    [429, { code: 'ai:quotaExceeded' }, 'quotaExceeded'],
    [429, { resource: 'aiSpendMicroUsd' }, 'budgetExceeded'],
    [429, { resource: 'aiChat' }, 'quotaExceeded'],
    [422, {}, 'refused'],
    [502, {}, 'invalidAnswer'],
    [503, {}, 'off'],
    [403, {}, 'forbidden'],
    [500, {}, 'generic'],
  ]
  for (const [status, data, key] of failures) {
    it(`translates a ${status} (${JSON.stringify(data)}) into ${key}`, async () => {
      ask.mockRejectedValue(problem(status, data))
      await render(<AskStore />)
      await ask1('algo')
      const alert = await screen.findByRole('alert')
      expect(alert).toHaveAttribute('data-error', key)
      expect(alert.textContent).toBe(i18n.t(`assistant:errors.${key}` as never))
      // What was typed comes back, so nothing is lost.
      expect(screen.getByLabelText('Sua pergunta')).toHaveValue('algo')
    })
  }
})
