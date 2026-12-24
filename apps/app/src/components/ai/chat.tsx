import { useAskStore } from '@repo/api-client/hooks'
import type { AskStore200 } from '@repo/api-client/models'
import { Button } from '@repo/ui/components/button'
import { Input } from '@repo/ui/components/input'
import { cn } from '@repo/ui/lib/utils'
import { SendHorizontal } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AiChart } from '@/components/ai/ai-chart'
import { AiErrorNote } from '@/components/ai/ai-error-note'
import { AiText } from '@/components/ai/ai-text'
import { Panel, PILL } from '@/components/page'

export const SUGGESTED = [
  'today',
  'week',
  'topProducts',
  'lowStock',
  'payments',
  'profit',
] as const

type Turn =
  | { id: number; role: 'user'; text: string }
  | { id: number; role: 'ai'; answer: AskStore200 }

/** The status badge: only the answers that are not a plain answer get one. */
export function StatusBadge({ status }: { status: AskStore200['status'] }) {
  const { t } = useTranslation('assistant')
  if (status === 'answered') return null
  return (
    <span
      data-testid={`status-${status}`}
      className="w-fit rounded-full border border-border px-2 py-0.5 text-muted-foreground text-xs"
    >
      {t(`chat.status.${status}`)}
    </span>
  )
}

/** "Pergunte à sua loja": the answer text is the model's, the numbers are the store's. */
export function AskStore() {
  const { t } = useTranslation('assistant')
  const ask = useAskStore()
  const [turns, setTurns] = useState<Turn[]>([])
  const [question, setQuestion] = useState('')
  const [conversationId, setConversationId] = useState<string>()
  const [failed, setFailed] = useState<unknown>(null)
  const end = useRef<HTMLDivElement>(null)
  const next = useRef(0)

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll on every new turn
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'nearest' })
  }, [turns.length, ask.isPending])

  async function send(text: string) {
    const clean = text.trim()
    if (clean === '' || ask.isPending) return
    setFailed(null)
    setTurns(list => [
      ...list,
      { id: next.current++, role: 'user', text: clean },
    ])
    setQuestion('')
    try {
      const res = await ask.mutateAsync({
        data: { question: clean, ...(conversationId && { conversationId }) },
      })
      setConversationId(res.data.conversationId)
      setTurns(list => [
        ...list,
        { id: next.current++, role: 'ai', answer: res.data },
      ])
    } catch (error) {
      setFailed(error)
      setQuestion(clean)
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    void send(question)
  }

  return (
    <div className="grid gap-4">
      <Panel className="flex flex-col gap-3 p-4">
        <div
          role="log"
          aria-live="polite"
          aria-label={t('chat.thread')}
          data-testid="chat-thread"
          className="flex min-h-40 flex-col gap-3"
        >
          {turns.length === 0 && (
            <div className="grid gap-3">
              <p className="text-muted-foreground text-sm">{t('chat.empty')}</p>
              <ul className="flex flex-wrap gap-2">
                {SUGGESTED.map(id => (
                  <li key={id}>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={ask.isPending}
                      className="press h-auto min-h-9 whitespace-normal rounded-full px-3.5 py-1.5 text-left"
                      onClick={() => void send(t(`chat.suggested.${id}`))}
                    >
                      {t(`chat.suggested.${id}`)}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {turns.map(turn =>
            turn.role === 'user' ? (
              <p
                key={turn.id}
                className="max-w-[85%] self-end rounded-lg bg-secondary px-3 py-2 text-sm"
              >
                {turn.text}
              </p>
            ) : (
              <div
                key={turn.id}
                data-testid="ai-answer"
                data-status={turn.answer.status}
                className={cn('flex max-w-[95%] flex-col items-start gap-2')}
              >
                <StatusBadge status={turn.answer.status} />
                <p className="whitespace-pre-line text-sm">
                  <AiText>{turn.answer.answer}</AiText>
                </p>
                {turn.answer.chart && (
                  <div className="w-full">
                    <AiChart chart={turn.answer.chart} />
                  </div>
                )}
              </div>
            ),
          )}
          {ask.isPending && (
            <p role="status" className="text-muted-foreground text-sm">
              {t('chat.thinking')}
            </p>
          )}
          {failed !== null && <AiErrorNote error={failed} />}
          <div ref={end} />
        </div>
        <form onSubmit={onSubmit} className="flex items-center gap-2">
          <Input
            aria-label={t('chat.question')}
            placeholder={t('chat.placeholder')}
            maxLength={500}
            value={question}
            onChange={event => setQuestion(event.target.value)}
            className="min-w-0 flex-1"
          />
          <Button
            type="submit"
            className={cn(PILL, 'shrink-0')}
            disabled={question.trim() === '' || ask.isPending}
          >
            <SendHorizontal aria-hidden className="size-4" />
            {t('chat.send')}
          </Button>
        </form>
      </Panel>
      <p className="text-muted-foreground text-xs">{t('chat.footnote')}</p>
    </div>
  )
}
