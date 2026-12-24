import {
  useCreateFinancialEntry,
  useListFinancialCategories,
  useListSuppliers,
  useUpdateFinancialEntry,
} from '@repo/api-client/hooks'
import type { ListFinancialEntries200 } from '@repo/api-client/models'
import { Button } from '@repo/ui/components/button'
import { Input } from '@repo/ui/components/input'
import { Label } from '@repo/ui/components/label'
import { NativeSelect } from '@repo/ui/components/native-select'
import { Textarea } from '@repo/ui/components/textarea'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { MoneyInput } from '@/components/decimal-input'
import { PILL } from '@/components/page'
import { errorMessage } from '@/lib/api-error'
import { useReloadFinance } from '@/lib/finance'

export type Entry = ListFinancialEntries200['items'][number]
export type Direction = Entry['direction']

export function EntryForm({
  direction,
  entry,
  onDone,
}: {
  direction: Direction
  entry?: Entry
  onDone: () => void
}) {
  const { t } = useTranslation('backoffice')
  const id = useId()
  const reload = useReloadFinance()
  const create = useCreateFinancialEntry()
  const update = useUpdateFinancialEntry()
  const categories = useListFinancialCategories({
    kind: direction === 'PAYABLE' ? 'EXPENSE' : 'INCOME',
  })
  const suppliers = useListSuppliers(
    { pageSize: 100 },
    { query: { enabled: direction === 'PAYABLE' } },
  )
  const [description, setDescription] = useState(entry?.description ?? '')
  const [categoryId, setCategoryId] = useState(entry?.categoryId ?? '')
  const [amountCents, setAmount] = useState(entry?.amountCents ?? null)
  const [dueDate, setDueDate] = useState(entry?.dueDate ?? '')
  const [supplierId, setSupplier] = useState(entry?.supplierId ?? '')
  const [notes, setNotes] = useState(entry?.notes ?? '')

  const options = categories.data?.data.items ?? []
  const valid = !!(description.trim() && categoryId && amountCents && dueDate)

  async function submit() {
    if (!valid || !amountCents) return
    const data = {
      categoryId,
      description: description.trim(),
      amountCents,
      dueDate,
      supplierId: supplierId || null,
      notes: notes.trim() || null,
    }
    try {
      if (entry) await update.mutateAsync({ entryId: entry.id, data })
      else await create.mutateAsync({ data: { ...data, direction } })
    } catch (error) {
      toast.error(errorMessage(error, t('state.saveError')))
      return
    }
    toast.success(t('finance.entries.saved'))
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
        <Label htmlFor={`${id}-description`}>
          {t('finance.entries.description')}
        </Label>
        <Input
          id={`${id}-description`}
          maxLength={200}
          value={description}
          onChange={event => setDescription(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-category`}>
          {t('finance.entries.category')}
        </Label>
        <NativeSelect
          id={`${id}-category`}
          value={categoryId}
          onChange={event => setCategoryId(event.target.value)}
        >
          <option value="">{t('finance.entries.choose')}</option>
          {/* An archived category stays on the entries that already use it. */}
          {entry && !options.some(item => item.id === entry.categoryId) && (
            <option value={entry.categoryId}>{entry.categoryName}</option>
          )}
          {options.map(item => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex gap-3">
        <div className="flex flex-1 flex-col gap-1.5">
          <Label htmlFor={`${id}-amount`}>{t('finance.entries.amount')}</Label>
          <MoneyInput
            id={`${id}-amount`}
            max={1_000_000_000}
            value={amountCents}
            onValueChange={setAmount}
          />
        </div>
        <div className="flex flex-1 flex-col gap-1.5">
          <Label htmlFor={`${id}-due`}>{t('finance.entries.dueDate')}</Label>
          <Input
            id={`${id}-due`}
            type="date"
            value={dueDate}
            onChange={event => setDueDate(event.target.value)}
          />
        </div>
      </div>
      {direction === 'PAYABLE' && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-supplier`}>
            {t('finance.entries.supplier')}
          </Label>
          <NativeSelect
            id={`${id}-supplier`}
            value={supplierId}
            onChange={event => setSupplier(event.target.value)}
          >
            <option value="">{t('finance.entries.noSupplier')}</option>
            {suppliers.data?.data.items.map(item => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-notes`}>{t('finance.entries.notes')}</Label>
        <Textarea
          id={`${id}-notes`}
          maxLength={500}
          value={notes}
          onChange={event => setNotes(event.target.value)}
        />
      </div>
      <Button
        type="submit"
        className={PILL}
        disabled={!valid || create.isPending || update.isPending}
      >
        {t('finance.entries.save')}
      </Button>
    </form>
  )
}
