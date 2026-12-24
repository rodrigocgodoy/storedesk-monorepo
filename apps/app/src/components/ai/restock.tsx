import {
  useCreateRestockSuggestion,
  useDiscardAiDraft,
} from '@repo/api-client/hooks'
import type { CreateRestockSuggestion200 } from '@repo/api-client/models'
import { Button } from '@repo/ui/components/button'
import { NoWrap } from '@repo/ui/components/money'
import { NativeSelect } from '@repo/ui/components/native-select'
import { cn } from '@repo/ui/lib/utils'
import { Copy } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AiErrorNote } from '@/components/ai/ai-error-note'
import { EmptyState, Panel, PILL, TD, TH, TR } from '@/components/page'
import { formatQuantity } from '@/lib/money'

const TARGETS = [7, 15, 30, 45, 60] as const
const URGENCY_ORDER = { now: 0, soon: 1, watch: 2 } as const

type Plan = CreateRestockSuggestion200['plan']

const days = (value: number, locale: string) =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value)

/** The plan as plain text to paste: the quantities are the server's, untouched. */
function planAsText(plan: Plan, label: (unit: 'UNIT' | 'KG') => string) {
  return plan.items
    .map(
      item =>
        `${item.productName} (${item.variantName}): ${formatQuantity(item.suggestedMilli)} ${label(item.unit)}`,
    )
    .join('\n')
}

/** Restock suggestion: the quantity is computed by the server, the text by the model. */
export function Restock() {
  const { t, i18n } = useTranslation('assistant')
  const create = useCreateRestockSuggestion()
  const discard = useDiscardAiDraft()
  const [targetDays, setTargetDays] = useState<number>(30)
  const [result, setResult] = useState<CreateRestockSuggestion200 | null>(null)
  const [problem, setProblem] = useState<unknown>(null)
  const [copied, setCopied] = useState(false)

  async function generate() {
    setProblem(null)
    setCopied(false)
    try {
      const res = await create.mutateAsync({ data: { targetDays } })
      setResult(res.data)
    } catch (error) {
      setProblem(error)
    }
  }

  const items = result
    ? [...result.plan.items].sort(
        (a, b) => URGENCY_ORDER[a.urgency] - URGENCY_ORDER[b.urgency],
      )
    : []
  const unit = (value: 'UNIT' | 'KG') => t(`restock.units.${value}`)

  return (
    <div className="grid gap-4">
      <Panel className="flex flex-wrap items-end gap-3 p-4">
        <div className="grid gap-1 text-xs">
          <span className="text-muted-foreground">{t('restock.target')}</span>
          <NativeSelect
            aria-label={t('restock.target')}
            value={targetDays}
            onChange={event => setTargetDays(Number(event.target.value))}
            className="w-44"
          >
            {TARGETS.map(value => (
              <option key={value} value={value}>
                {t('restock.targetOption', { count: value })}
              </option>
            ))}
          </NativeSelect>
        </div>
        <Button
          className={PILL}
          disabled={create.isPending}
          onClick={() => void generate()}
        >
          {create.isPending ? t('restock.generating') : t('restock.generate')}
        </Button>
      </Panel>

      {problem !== null && <AiErrorNote error={problem} />}

      {result && (
        <Panel data-testid="restock-plan" className="overflow-hidden">
          <div className="grid gap-2 border-border border-b p-4">
            <p className="w-fit rounded-full border border-border px-2 py-0.5 text-muted-foreground text-xs">
              {t(`restock.source.${result.source}`)}
            </p>
            {result.plan.summary && (
              <p className="text-sm">{result.plan.summary}</p>
            )}
            <p className="text-muted-foreground text-xs">
              {t('restock.window', {
                window: result.plan.windowDays,
                target: result.plan.targetDays,
              })}
            </p>
          </div>
          {items.length === 0 ? (
            <EmptyState message={t('restock.empty')} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-border border-b">
                    <th className={TH}>{t('restock.columns.product')}</th>
                    <th className={cn(TH, 'text-right')}>
                      {t('restock.columns.stock')}
                    </th>
                    <th className={cn(TH, 'text-right')}>
                      {t('restock.columns.sold')}
                    </th>
                    <th className={cn(TH, 'text-right')}>
                      {t('restock.columns.coverage')}
                    </th>
                    <th className={cn(TH, 'text-right')}>
                      {t('restock.columns.suggested')}
                    </th>
                    <th className={TH}>{t('restock.columns.urgency')}</th>
                    <th className={TH}>{t('restock.columns.reason')}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map(item => (
                    <tr
                      key={item.variantId}
                      data-urgency={item.urgency}
                      className={TR}
                    >
                      <td className={TD}>
                        {item.productName}
                        <span className="block text-muted-foreground text-xs">
                          {item.variantName}
                        </span>
                      </td>
                      <td className={cn(TD, 'text-right')}>
                        <NoWrap>
                          {formatQuantity(item.stockMilli)} {unit(item.unit)}
                        </NoWrap>
                      </td>
                      <td className={cn(TD, 'text-right')}>
                        <NoWrap>
                          {formatQuantity(item.soldMilli)} {unit(item.unit)}
                        </NoWrap>
                      </td>
                      <td className={cn(TD, 'text-right')}>
                        <NoWrap>
                          {item.coverageDays === null
                            ? '—'
                            : t('restock.daysValue', {
                                value: days(item.coverageDays, i18n.language),
                              })}
                        </NoWrap>
                      </td>
                      <td className={cn(TD, 'text-right font-semibold')}>
                        <NoWrap>
                          {formatQuantity(item.suggestedMilli)}{' '}
                          {unit(item.unit)}
                        </NoWrap>
                      </td>
                      <td className={TD}>
                        <span
                          className={cn(
                            'rounded-full border px-2 py-0.5 text-xs',
                            item.urgency === 'now'
                              ? 'border-destructive/50 text-destructive'
                              : item.urgency === 'soon'
                                ? 'border-warning/50 text-warning'
                                : 'border-border text-muted-foreground',
                          )}
                        >
                          {t(`restock.urgency.${item.urgency}`)}
                        </span>
                      </td>
                      <td
                        className={cn(
                          TD,
                          'min-w-48 text-muted-foreground text-xs',
                        )}
                      >
                        {item.reason ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 border-border border-t p-3">
            <Button
              variant="secondary"
              className={PILL}
              disabled={items.length === 0}
              onClick={() => {
                void navigator.clipboard
                  ?.writeText(planAsText(result.plan, unit))
                  .then(() => setCopied(true))
              }}
            >
              <Copy aria-hidden className="size-4" />
              {copied ? t('restock.copied') : t('restock.copy')}
            </Button>
            <Button
              variant="secondary"
              className={PILL}
              disabled={discard.isPending}
              onClick={() =>
                discard.mutate(
                  { draftId: result.draftId },
                  { onSettled: () => setResult(null) },
                )
              }
            >
              {t('restock.discard')}
            </Button>
            <span className="text-muted-foreground text-xs">
              {t('restock.nothingSent')}
            </span>
          </div>
        </Panel>
      )}
    </div>
  )
}
