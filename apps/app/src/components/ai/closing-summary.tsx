import {
  useCreateClosingSummary,
  useSaveClosingSummary,
} from '@repo/api-client/hooks'
import type { CreateClosingSummary200 } from '@repo/api-client/models'
import { Button } from '@repo/ui/components/button'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AiErrorNote } from '@/components/ai/ai-error-note'
import { AiOff } from '@/components/ai/ai-off'
import { AiText } from '@/components/ai/ai-text'
import { useAiStatus } from '@/components/ai/use-ai-status'
import { Panel, PILL } from '@/components/page'
import { useDateFormat } from '@/lib/dates'

/**
 * AI summary of a closed cash session. The figures are computed by the store;
 * with the AI off or out of quota the server sends fixed text instead, and the
 * screen says which one it is.
 */
export function ClosingSummary({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation('assistant')
  const format = useDateFormat()
  const { enabled, canManage, isPending } = useAiStatus()
  const create = useCreateClosingSummary()
  const save = useSaveClosingSummary()
  const [result, setResult] = useState<CreateClosingSummary200 | null>(null)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [problem, setProblem] = useState<unknown>(null)

  if (!canManage || isPending) return null
  if (!enabled) return <AiOff compact />

  async function generate() {
    setProblem(null)
    setSavedAt(null)
    try {
      setResult(
        (await create.mutateAsync({ data: { cashSessionId: sessionId } })).data,
      )
    } catch (error) {
      setProblem(error)
    }
  }

  async function onSave() {
    if (!result) return
    setProblem(null)
    try {
      const res = await save.mutateAsync({
        data: { cashSessionId: sessionId, summary: result.summary },
      })
      setSavedAt(res.data.savedAt)
    } catch (error) {
      setProblem(error)
    }
  }

  const sections = result
    ? ([
        ['highlights', result.summary.highlights],
        ['anomalies', result.summary.anomalies],
        ['runningOut', result.summary.runningOut],
      ] as const)
    : []

  return (
    <Panel data-testid="closing-summary" className="grid gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-sm">{t('closing.title')}</h2>
        <Button
          variant="secondary"
          className={PILL}
          disabled={create.isPending}
          onClick={() => void generate()}
        >
          {create.isPending
            ? t('closing.generating')
            : result
              ? t('closing.again')
              : t('closing.generate')}
        </Button>
      </div>
      {!result && problem === null && (
        <p className="text-muted-foreground text-sm">{t('closing.help')}</p>
      )}
      {result && (
        <div className="grid gap-3">
          <p
            data-testid="closing-source"
            data-source={result.source}
            className="w-fit rounded-full border border-border px-2 py-0.5 text-muted-foreground text-xs"
          >
            {t(`closing.source.${result.source}`)}
          </p>
          <p className="font-medium text-sm">
            <AiText>{result.summary.headline}</AiText>
          </p>
          {sections.map(
            ([key, list]) =>
              list.length > 0 && (
                <div key={key} className="grid gap-1">
                  <h3 className="text-muted-foreground text-xs">
                    {t(`closing.sections.${key}`)}
                  </h3>
                  <ul className="list-disc pl-5 text-sm">
                    {list.map(line => (
                      <li key={line}>
                        <AiText>{line}</AiText>
                      </li>
                    ))}
                  </ul>
                </div>
              ),
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              className={PILL}
              disabled={save.isPending || savedAt !== null}
              onClick={() => void onSave()}
            >
              {t('closing.save')}
            </Button>
            {savedAt && (
              <span role="status" className="text-muted-foreground text-xs">
                {t('closing.saved', {
                  when: format.dateTime(savedAt),
                })}
              </span>
            )}
          </div>
          <p className="text-muted-foreground text-xs">
            {t('closing.footnote')}
          </p>
        </div>
      )}
      {problem !== null && <AiErrorNote error={problem} />}
    </Panel>
  )
}
