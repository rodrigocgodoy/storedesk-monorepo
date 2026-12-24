import { useAskAiDemo, useGetAiDemoQuestions } from '@repo/api-client/hooks'
import type { AskAiDemo200 } from '@repo/api-client/models'
import { Button } from '@repo/ui/components/button'
import { Input } from '@repo/ui/components/input'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AiChart } from '@/components/ai/ai-chart'
import { AiErrorNote } from '@/components/ai/ai-error-note'
import { AiText } from '@/components/ai/ai-text'
import { StatusBadge } from '@/components/ai/chat'
import { apiProblem } from '@/lib/api-error'

/**
 * Public "ask the demo store" widget on the sign-in page. Six fixed questions
 * answer from a cache for free; a typed one counts against a per-visitor
 * limit. It disappears when the API says the demo AI is off (503).
 */
export function DemoAsk() {
  const { t } = useTranslation('assistant')
  const questions = useGetAiDemoQuestions({
    query: { retry: false, staleTime: 5 * 60_000 },
  })
  const ask = useAskAiDemo()
  const [answer, setAnswer] = useState<AskAiDemo200 | null>(null)
  const [left, setLeft] = useState<number | null>(null)
  const [problem, setProblem] = useState<unknown>(null)
  const [off, setOff] = useState(false)
  const [typed, setTyped] = useState('')

  const data = questions.data?.data
  if (off || questions.isPending || questions.isError || !data?.enabled) {
    return null
  }
  const remaining = left ?? data.freeQuestionsPerVisitor

  async function send(body: { questionId: string } | { question: string }) {
    setProblem(null)
    try {
      const res = await ask.mutateAsync({ data: body })
      setAnswer(res.data)
      setLeft(res.data.freeQuestionsLeft)
      setTyped('')
    } catch (error) {
      // The store is reset (or the AI is off): the widget has nothing to offer.
      if (apiProblem(error).status === 503) setOff(true)
      else setProblem(error)
    }
  }

  return (
    <section
      data-testid="demo-ai"
      aria-label={t('demo.title')}
      className="grid gap-3 rounded-lg border border-border p-4"
    >
      <div className="grid gap-0.5">
        <h2 className="font-semibold text-sm">{t('demo.title')}</h2>
        <p className="text-muted-foreground text-xs">{t('demo.help')}</p>
      </div>
      <ul className="flex flex-wrap gap-2">
        {data.questions.map(question => (
          <li key={question.id}>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={ask.isPending}
              className="press h-auto whitespace-normal rounded-full px-3 py-1.5 text-left"
              onClick={() => void send({ questionId: question.id })}
            >
              {question.text}
            </Button>
          </li>
        ))}
      </ul>
      <form
        className="flex gap-2"
        onSubmit={event => {
          event.preventDefault()
          if (typed.trim() !== '' && remaining > 0) {
            void send({ question: typed.trim() })
          }
        }}
      >
        <Input
          aria-label={t('demo.own')}
          placeholder={t('demo.own')}
          maxLength={500}
          value={typed}
          disabled={remaining <= 0}
          onChange={event => setTyped(event.target.value)}
        />
        <Button
          type="submit"
          size="sm"
          className="press rounded-full"
          disabled={ask.isPending || typed.trim() === '' || remaining <= 0}
        >
          {t('chat.send')}
        </Button>
      </form>
      <p data-testid="demo-left" className="text-muted-foreground text-xs">
        {t('demo.left', { count: remaining })}
      </p>
      {ask.isPending && (
        <p role="status" className="text-muted-foreground text-sm">
          {t('chat.thinking')}
        </p>
      )}
      {problem !== null && (
        <AiErrorNote
          error={problem}
          override={{
            notFound: 'demoNotCached',
            quotaExceeded: 'demoVisitorLimit',
          }}
        />
      )}
      {answer && (
        <div data-testid="demo-answer" className="grid gap-2">
          <p className="text-muted-foreground text-xs">
            {t(`demo.source.${answer.source}`)}
          </p>
          <StatusBadge status={answer.status} />
          <p className="whitespace-pre-line text-sm">
            <AiText>{answer.answer}</AiText>
          </p>
          {answer.chart && <AiChart chart={answer.chart} />}
        </div>
      )}
    </section>
  )
}
