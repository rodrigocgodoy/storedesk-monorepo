import { useSettleFinancialEntry } from '@repo/api-client/hooks'
import { Button } from '@repo/ui/components/button'
import { Input } from '@repo/ui/components/input'
import { Label } from '@repo/ui/components/label'
import { NativeSelect } from '@repo/ui/components/native-select'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { MoneyInput } from '@/components/decimal-input'
import type { Entry } from '@/components/finance/entry-form'
import { PILL } from '@/components/page'
import { errorMessage } from '@/lib/api-error'
import { localDay, useReloadFinance } from '@/lib/finance'

const METHODS = ['CASH', 'PIX', 'DEBIT_CARD', 'CREDIT_CARD'] as const

export function SettleForm({
  entry,
  onDone,
}: {
  entry: Entry
  onDone: () => void
}) {
  const { t } = useTranslation('backoffice')
  const id = useId()
  const reload = useReloadFinance()
  const settle = useSettleFinancialEntry()
  const today = localDay()
  const [day, setDay] = useState(today)
  const [paid, setPaid] = useState<number | null>(entry.amountCents)
  const [method, setMethod] = useState<(typeof METHODS)[number] | ''>('')

  async function submit() {
    if (!paid || !day) return
    try {
      await settle.mutateAsync({
        entryId: entry.id,
        data: {
          // Today means now: noon today could still be in the future.
          paidAt:
            day === today
              ? undefined
              : new Date(`${day}T12:00:00`).toISOString(),
          paidAmountCents: paid,
          paymentMethod: method || undefined,
        },
      })
      toast.success(t('finance.entries.settled'))
    } catch (error) {
      toast.error(errorMessage(error, t('state.saveError')))
    }
    // Also after a refusal: somebody else may have changed the entry.
    await reload()
    onDone()
  }

  return (
    <form
      className="flex flex-col gap-4 overflow-y-auto p-5"
      onSubmit={event => {
        event.preventDefault()
        submit()
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-day`}>{t('finance.entries.paidOn')}</Label>
        <Input
          id={`${id}-day`}
          type="date"
          max={today}
          value={day}
          onChange={event => setDay(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-amount`}>
          {t('finance.entries.paidAmount')}
        </Label>
        <MoneyInput
          id={`${id}-amount`}
          max={1_000_000_000}
          value={paid}
          onValueChange={setPaid}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-method`}>{t('finance.entries.method')}</Label>
        <NativeSelect
          id={`${id}-method`}
          value={method}
          onChange={event => setMethod(event.target.value as typeof method)}
        >
          <option value="">{t('finance.entries.noMethod')}</option>
          {METHODS.map(item => (
            <option key={item} value={item}>
              {t(`paymentMethods.${item}`)}
            </option>
          ))}
        </NativeSelect>
      </div>
      <Button
        type="submit"
        className={PILL}
        disabled={!paid || !day || day > today || settle.isPending}
      >
        {t('finance.entries.confirmSettle')}
      </Button>
    </form>
  )
}
