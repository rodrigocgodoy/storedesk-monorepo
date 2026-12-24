import {
  useDeleteCardFeeRule,
  useListCardFeeRules,
  useUpsertCardFeeRule,
} from '@repo/api-client/hooks'
import type { ListCardFeeRules200 } from '@repo/api-client/models'
import { Button } from '@repo/ui/components/button'
import { Input } from '@repo/ui/components/input'
import { Label } from '@repo/ui/components/label'
import { NativeSelect } from '@repo/ui/components/native-select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@repo/ui/components/table'
import { cn } from '@repo/ui/lib/utils'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { PercentInput } from '@/components/decimal-input'
import {
  EmptyState,
  ErrorState,
  Panel,
  PILL,
  TableSkeleton,
  TD,
  TH,
  TR,
} from '@/components/page'
import { errorMessage } from '@/lib/api-error'
import { useReloadFinance } from '@/lib/finance'
import { loadFailed } from '@/lib/load-failed'
import { toDraft } from '@/lib/number-input'
import { openConfirm } from '@/stores/modals/open-modals'

type Rule = ListCardFeeRules200['items'][number]
type Method = 'PIX' | 'DEBIT_CARD' | 'CREDIT_CARD'
const METHODS = ['PIX', 'DEBIT_CARD', 'CREDIT_CARD'] as const

/** Creates a rule, or replaces the one with the same method and first installment. */
function RuleForm({ rule, onDone }: { rule?: Rule; onDone: () => void }) {
  const { t } = useTranslation('backoffice')
  const id = useId()
  const reload = useReloadFinance()
  const upsert = useUpsertCardFeeRule()
  const [method, setMethod] = useState<Method>(
    (rule?.method as Method) ?? 'CREDIT_CARD',
  )
  const [from, setFrom] = useState(String(rule?.installmentsFrom ?? 1))
  const [to, setTo] = useState(String(rule?.installmentsTo ?? 1))
  const [fee, setFee] = useState(rule?.feeBasisPoints ?? null)
  const [days, setDays] = useState(String(rule?.settlementDays ?? ''))
  const [error, setError] = useState<string>()

  const credit = method === 'CREDIT_CARD'
  const first = credit ? Number(from) : 1
  const final = credit ? Number(to) : 1
  const valid =
    fee !== null &&
    days !== '' &&
    Number.isInteger(Number(days)) &&
    Number.isInteger(first) &&
    Number.isInteger(final) &&
    first >= 1 &&
    final >= first &&
    final <= 24

  async function submit() {
    if (!valid || fee === null) return
    setError(undefined)
    try {
      await upsert.mutateAsync({
        data: {
          method,
          installmentsFrom: first,
          installmentsTo: final,
          feeBasisPoints: fee,
          settlementDays: Number(days),
        },
      })
    } catch (failure) {
      setError(errorMessage(failure, t('state.saveError')))
      return
    }
    toast.success(t('finance.settings.saved'))
    await reload()
    onDone()
  }

  const number = (
    key: string,
    label: string,
    value: string,
    set: (value: string) => void,
    disabled = false,
    min = 1,
  ) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`${id}-${key}`}>{label}</Label>
      <Input
        id={`${id}-${key}`}
        type="number"
        min={min}
        className="w-24"
        disabled={disabled}
        value={value}
        onChange={event => set(event.target.value)}
      />
    </div>
  )

  return (
    <form
      className="flex flex-wrap items-end gap-3 border-border border-t p-4"
      onSubmit={event => {
        event.preventDefault()
        submit()
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-method`}>{t('finance.settings.method')}</Label>
        <NativeSelect
          id={`${id}-method`}
          disabled={!!rule}
          value={method}
          onChange={event => setMethod(event.target.value as Method)}
        >
          {METHODS.map(item => (
            <option key={item} value={item}>
              {t(`paymentMethods.${item}`)}
            </option>
          ))}
        </NativeSelect>
      </div>
      {credit && (
        <>
          {number(
            'from',
            t('finance.settings.installmentsFrom'),
            from,
            setFrom,
            !!rule,
          )}
          {number('to', t('finance.settings.installmentsTo'), to, setTo)}
        </>
      )}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-fee`}>{t('finance.settings.fee')}</Label>
        <PercentInput
          id={`${id}-fee`}
          className="w-24"
          value={fee}
          onValueChange={setFee}
        />
      </div>
      {number('days', t('finance.settings.days'), days, setDays, false, 0)}
      <Button
        type="submit"
        className={PILL}
        disabled={!valid || upsert.isPending}
      >
        {t(rule ? 'finance.entries.save' : 'finance.settings.addRule')}
      </Button>
      {rule && (
        <Button
          type="button"
          variant="secondary"
          className={PILL}
          onClick={onDone}
        >
          {t('actions.cancel')}
        </Button>
      )}
      {error && (
        <p role="alert" className="w-full text-destructive text-xs">
          {error}
        </p>
      )}
    </form>
  )
}

/** Owner and manager read the fees; only the owner changes them. */
export function CardFees({ canEdit }: { canEdit: boolean }) {
  const { t } = useTranslation('backoffice')
  const query = useListCardFeeRules()
  const items = query.data?.data.items
  const [editing, setEditing] = useState<Rule>()
  const [added, setAdded] = useState(0)
  const reload = useReloadFinance()
  const remove = useDeleteCardFeeRule()

  async function destroy(rule: Rule) {
    const range =
      rule.installmentsFrom === rule.installmentsTo
        ? `${rule.installmentsFrom}x`
        : `${rule.installmentsFrom}x – ${rule.installmentsTo}x`
    const accepted = await openConfirm({
      title: t('finance.settings.deleteTitle'),
      description: t('finance.settings.deleteHint', {
        rule: `${t(`paymentMethods.${rule.method}`)} ${range}`,
      }),
      confirmLabel: t('finance.settings.delete'),
    })
    if (!accepted) return
    try {
      await remove.mutateAsync({ ruleId: rule.id })
      toast.success(t('finance.settings.deleted'))
      if (editing?.id === rule.id) setEditing(undefined)
    } catch (failure) {
      toast.error(errorMessage(failure, t('state.saveError')))
    }
    // Also after a 404: somebody else deleted it first.
    await reload()
  }

  return (
    <Panel className="text-sm">
      <div className="p-4">
        <h2 className="font-semibold">{t('finance.settings.fees')}</h2>
        <p className="text-muted-foreground text-xs">
          {t(
            canEdit
              ? 'finance.settings.feesHint'
              : 'finance.settings.feesReadOnly',
          )}
        </p>
      </div>
      {loadFailed(query) ? (
        <ErrorState onRetry={() => query.refetch()} />
      ) : !items ? (
        <TableSkeleton />
      ) : items.length === 0 ? (
        <EmptyState message={t('finance.settings.noRules')} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="border-border">
              <TableHead className={TH}>
                {t('finance.settings.method')}
              </TableHead>
              <TableHead className={TH}>
                {t('finance.settings.installments')}
              </TableHead>
              <TableHead className={cn(TH, 'text-right')}>
                {t('finance.settings.fee')}
              </TableHead>
              <TableHead className={cn(TH, 'text-right')}>
                {t('finance.settings.days')}
              </TableHead>
              {canEdit && (
                <TableHead className={TH}>
                  <span className="sr-only">
                    {t('finance.entries.actions')}
                  </span>
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map(rule => (
              <TableRow key={rule.id} className={TR}>
                <TableCell className={TD}>
                  {t(`paymentMethods.${rule.method}`)}
                </TableCell>
                <TableCell className={TD}>
                  {rule.installmentsFrom === rule.installmentsTo
                    ? `${rule.installmentsFrom}x`
                    : `${rule.installmentsFrom}x – ${rule.installmentsTo}x`}
                </TableCell>
                <TableCell className={cn(TD, 'text-right')}>
                  {toDraft(rule.feeBasisPoints, 2)}%
                </TableCell>
                <TableCell className={cn(TD, 'text-right')}>
                  {rule.settlementDays}
                </TableCell>
                {canEdit && (
                  <TableCell className={cn(TD, 'text-right')}>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="press rounded-full"
                      onClick={() => setEditing(rule)}
                    >
                      {t('finance.entries.edit')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="press rounded-full text-destructive"
                      disabled={remove.isPending}
                      onClick={() => void destroy(rule)}
                    >
                      {t('finance.settings.delete')}
                    </Button>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {canEdit && (
        <RuleForm
          // A new key empties the form after saving or changing the rule.
          key={editing?.id ?? `new-${added}`}
          rule={editing}
          onDone={() => {
            setEditing(undefined)
            setAdded(count => count + 1)
          }}
        />
      )}
    </Panel>
  )
}
