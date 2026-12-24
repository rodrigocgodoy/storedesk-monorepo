import NiceModal, { useModal } from '@ebay/nice-modal-react'
import { useListSuppliers, useReceivePurchase } from '@repo/api-client/hooks'
import type { ReceivePurchase201 } from '@repo/api-client/models'
import { Button } from '@repo/ui/components/button'
import { Field, FieldError, FieldLabel } from '@repo/ui/components/field'
import { Input } from '@repo/ui/components/input'
import { Money, NoWrap } from '@repo/ui/components/money'
import { NativeSelect } from '@repo/ui/components/native-select'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Check, Trash2 } from 'lucide-react'
import { type FormEvent, useRef, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { MoneyInput, QuantityInput } from '@/components/decimal-input'
import { SideSheet } from '@/components/side-sheet'
import type { StockLevel } from '@/components/stock/levels-table'
import { VariantSearch } from '@/components/stock/variant-search'
import { errorMessage } from '@/lib/api-error'
import { useDateFormat } from '@/lib/dates'
import { formatCents, formatQuantity, lineAmount } from '@/lib/money'
import { variantLabel } from '@/lib/variant-label'
import { openConfirm } from '@/stores/modals/open-modals'

export const MODAL_ID = 'stock-entry'

interface EntryLine {
  level: StockLevel
  quantityMilli: number | null
  /** What one unit cost on the invoice; starts at the current cost. */
  unitCostCents: number | null
}

interface EntryValues {
  supplierId: string
  invoiceNumber: string
  receivedOn: string
  note: string
  lines: EntryLine[]
  /** "Generate payable": one account for this receipt. */
  makePayable: boolean
  dueOn: string
  /** Blank means the receipt total. */
  payableCents: number | null
}

/** Today as YYYY-MM-DD in the browser's timezone (what a date input uses). */
function today() {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** Today means "now"; another day is sent as noon of that day, local time. */
function receivedAt(day: string) {
  if (!day || day === today()) return undefined
  return new Date(`${day}T12:00:00`).toISOString()
}

type CostChange = ReceivePurchase201['costChanges'][number]
type CreatedPayable = NonNullable<ReceivePurchase201['payable']>

/**
 * Goods coming in: one purchase with its lines, through `receivePurchase`. The
 * API moves each variant's average cost; the sheet then shows what moved.
 */
export const StockEntryModal = NiceModal.create(
  ({ supplierId }: { supplierId?: string } = {}) => {
    const modal = useModal()
    const { t } = useTranslation('backoffice')
    const queryClient = useQueryClient()
    const suppliers = useListSuppliers({ pageSize: 100 })
    const receive = useReceivePurchase()
    const [negativeHint, setNegativeHint] = useState(false)
    const [result, setResult] = useState<{
      changes: CostChange[]
      names: Record<string, string>
      payable: CreatedPayable | null
    } | null>(null)
    // One key per open form: a retry after a dropped answer is the same
    // receipt, never a second one.
    const requestId = useRef(crypto.randomUUID())
    const form = useForm<EntryValues>({
      defaultValues: {
        supplierId: supplierId ?? '',
        invoiceNumber: '',
        receivedOn: today(),
        note: '',
        lines: [],
        makePayable: false,
        dueOn: '',
        payableCents: null,
      },
    })
    const lines = form.watch('lines')
    // Read while rendering: react-hook-form only tracks `isDirty` that way.
    const { isDirty } = form.formState
    const total = lines.reduce(
      (sum, line) =>
        sum + lineAmount(line.quantityMilli ?? 0, line.unitCostCents ?? 0),
      0,
    )

    // Closing with typed lines would lose them: ask first (Esc, X and click
    // outside all come through here). After saving there is nothing to lose.
    const requestClose = async () => {
      if (result || (!lines.length && !isDirty)) {
        modal.remove()
        return
      }
      const discard = await openConfirm({
        title: t('stock.entry.discardTitle'),
        description: t('stock.entry.discardBody'),
        confirmLabel: t('stock.entry.discard'),
      })
      if (discard) modal.remove()
    }

    const setLine = (index: number, patch: Partial<EntryLine>) => {
      form.clearErrors('lines')
      form.setValue(
        'lines',
        lines.map((line, i) => (i === index ? { ...line, ...patch } : line)),
      )
    }

    const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
      // A leftover manual error (a failed save) would block the retry.
      form.clearErrors()
      await submit(event)
    }
    const submit = form.handleSubmit(async values => {
      if (!values.receivedOn) {
        form.setError('receivedOn', { message: t('stock.entry.dateRequired') })
        return
      }
      if (!values.lines.length) {
        form.setError('lines', { message: t('stock.entry.noLines') })
        return
      }
      if (values.lines.some(line => !line.quantityMilli)) {
        form.setError('lines', { message: t('stock.entry.noQuantity') })
        return
      }
      if (values.makePayable && !/^\d{4}-\d{2}-\d{2}$/.test(values.dueOn)) {
        form.setError('dueOn', { message: t('stock.entry.dueRequired') })
        return
      }
      try {
        const { data } = await receive.mutateAsync({
          data: {
            clientRequestId: requestId.current,
            payable: values.makePayable
              ? {
                  dueDate: values.dueOn,
                  ...(values.payableCents
                    ? { amountCents: values.payableCents }
                    : {}),
                }
              : undefined,
            supplierId: values.supplierId || null,
            invoiceNumber: values.invoiceNumber.trim() || null,
            receivedAt: receivedAt(values.receivedOn),
            notes: values.note.trim() || null,
            items: values.lines.map(line => ({
              variantId: line.level.variantId,
              quantityMilli: line.quantityMilli as number,
              unitCostCents: line.unitCostCents ?? 0,
            })),
          },
        })
        toast.success(t('stock.entry.saved'))
        setResult({
          changes: data.costChanges,
          payable: data.payable ?? null,
          names: Object.fromEntries(
            values.lines.map(({ level }) => [
              level.variantId,
              [level.productName, variantLabel(level)]
                .filter(Boolean)
                .join(' · '),
            ]),
          ),
        })
        await queryClient.invalidateQueries()
      } catch (error) {
        // One request, one transaction: a failure posted nothing, so the form
        // stays as typed and the user can fix it and try again.
        form.setError('lines', {
          message: errorMessage(error, t('state.saveError')),
        })
      }
    })

    return (
      <SideSheet
        open={modal.visible}
        onClose={requestClose}
        title={t('stock.entry.title')}
        description={t('stock.entry.description')}
      >
        {result ? (
          <CostChanges result={result} onClose={() => modal.remove()} />
        ) : (
          <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
            <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-5">
              <div className="grid grid-cols-2 gap-3">
                <Controller
                  control={form.control}
                  name="supplierId"
                  render={({ field }) => (
                    <Field>
                      <FieldLabel htmlFor="entry-supplier">
                        {t('stock.entry.supplier')}
                      </FieldLabel>
                      <NativeSelect {...field} id="entry-supplier">
                        <option value="">{t('form.noSupplier')}</option>
                        {suppliers.data?.data.items.map(supplier => (
                          <option key={supplier.id} value={supplier.id}>
                            {supplier.name}
                          </option>
                        ))}
                      </NativeSelect>
                    </Field>
                  )}
                />
                <Controller
                  control={form.control}
                  name="invoiceNumber"
                  render={({ field }) => (
                    <Field>
                      <FieldLabel htmlFor="entry-invoice">
                        {t('stock.entry.invoice')}
                      </FieldLabel>
                      <Input {...field} id="entry-invoice" maxLength={60} />
                    </Field>
                  )}
                />
                <Controller
                  control={form.control}
                  name="receivedOn"
                  render={({ field, fieldState }) => (
                    <Field>
                      <FieldLabel htmlFor="entry-date">
                        {t('stock.entry.date')}
                      </FieldLabel>
                      <Input
                        {...field}
                        id="entry-date"
                        type="date"
                        max={today()}
                        aria-invalid={fieldState.invalid}
                        onChange={event => {
                          form.clearErrors('receivedOn')
                          field.onChange(event)
                        }}
                      />
                      <FieldError errors={[fieldState.error]} />
                    </Field>
                  )}
                />
                <Controller
                  control={form.control}
                  name="note"
                  render={({ field }) => (
                    <Field>
                      <FieldLabel htmlFor="entry-note">
                        {t('stock.entry.note')}
                      </FieldLabel>
                      <Input {...field} id="entry-note" maxLength={200} />
                    </Field>
                  )}
                />
              </div>
              <VariantSearch
                onPick={level => {
                  form.clearErrors('lines')
                  if (lines.some(l => l.level.variantId === level.variantId))
                    return
                  form.setValue('lines', [
                    ...lines,
                    {
                      level,
                      quantityMilli: null,
                      unitCostCents: 'costCents' in level ? level.costCents : 0,
                    },
                  ])
                }}
              />
              <ul className="flex flex-col gap-2">
                {lines.map((line, index) => (
                  <li
                    key={line.level.variantId}
                    className="flex flex-col gap-2 rounded-md border border-border p-3"
                  >
                    <span className="flex items-center gap-3">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">
                          {line.level.productName}
                        </span>
                        <span className="block text-muted-foreground text-xs">
                          {[variantLabel(line.level), line.level.sku]
                            .filter(Boolean)
                            .join(' · ')}{' '}
                          ·{' '}
                          {t('stock.entry.balance', {
                            now: formatQuantity(line.level.quantityMilli),
                            next: formatQuantity(
                              line.level.quantityMilli +
                                (line.quantityMilli ?? 0),
                            ),
                          })}
                        </span>
                      </span>
                      <button
                        type="button"
                        className="press text-muted-foreground"
                        aria-label={t('form.removeValue', {
                          value: line.level.sku,
                        })}
                        onClick={() =>
                          form.setValue(
                            'lines',
                            lines.filter((_, i) => i !== index),
                          )
                        }
                      >
                        <Trash2 aria-hidden className="size-4" />
                      </button>
                    </span>
                    <span className="flex items-end gap-3">
                      <label
                        htmlFor={`entry-qty-${line.level.sku}`}
                        className="flex flex-1 flex-col gap-1 text-muted-foreground text-xs"
                      >
                        {t('stock.columns.quantity')}
                        <QuantityInput
                          id={`entry-qty-${line.level.sku}`}
                          aria-label={`${t('stock.columns.quantity')} ${line.level.sku}`}
                          unit={line.level.unit}
                          placeholder="0"
                          value={line.quantityMilli}
                          onReject={text => setNegativeHint(text.includes('-'))}
                          onBlur={() => setNegativeHint(false)}
                          onValueChange={value =>
                            setLine(index, { quantityMilli: value })
                          }
                        />
                      </label>
                      <label
                        htmlFor={`entry-cost-${line.level.sku}`}
                        className="flex flex-1 flex-col gap-1 text-muted-foreground text-xs"
                      >
                        {t('stock.entry.unitCost')}
                        <MoneyInput
                          id={`entry-cost-${line.level.sku}`}
                          aria-label={`${t('stock.entry.unitCost')} ${line.level.sku}`}
                          placeholder="0,00"
                          value={line.unitCostCents}
                          onValueChange={value =>
                            setLine(index, { unitCostCents: value })
                          }
                        />
                      </label>
                      <span className="w-24 pb-2 text-right font-medium text-sm">
                        <Money
                          cents={lineAmount(
                            line.quantityMilli ?? 0,
                            line.unitCostCents ?? 0,
                          )}
                        />
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
              {negativeHint && (
                <p role="alert" className="text-destructive text-sm">
                  {t('stock.entry.negativeHint')}
                </p>
              )}
              <Controller
                control={form.control}
                name="makePayable"
                render={({ field }) => (
                  <label
                    htmlFor="entry-payable"
                    className="flex items-center gap-2 text-sm"
                  >
                    <input
                      id="entry-payable"
                      type="checkbox"
                      checked={field.value}
                      onChange={event => field.onChange(event.target.checked)}
                    />
                    {t('stock.entry.makePayable')}
                  </label>
                )}
              />
              {form.watch('makePayable') && (
                <div className="grid grid-cols-2 gap-3">
                  <Controller
                    control={form.control}
                    name="dueOn"
                    render={({ field, fieldState }) => (
                      <Field>
                        <FieldLabel htmlFor="entry-due">
                          {t('stock.entry.dueOn')}
                        </FieldLabel>
                        <Input
                          {...field}
                          id="entry-due"
                          type="date"
                          aria-invalid={fieldState.invalid}
                          onChange={event => {
                            form.clearErrors('dueOn')
                            field.onChange(event)
                          }}
                        />
                        <FieldError errors={[fieldState.error]} />
                      </Field>
                    )}
                  />
                  <Controller
                    control={form.control}
                    name="payableCents"
                    render={({ field }) => (
                      <Field>
                        <FieldLabel htmlFor="entry-payable-amount">
                          {t('stock.entry.payableAmount')}
                        </FieldLabel>
                        <MoneyInput
                          id="entry-payable-amount"
                          placeholder={formatCents(total)}
                          value={field.value}
                          onValueChange={field.onChange}
                        />
                        <span className="text-muted-foreground text-xs">
                          {t('stock.entry.payableAmountHint')}
                        </span>
                      </Field>
                    )}
                  />
                </div>
              )}
              <FieldError
                errors={[
                  form.formState.errors.lines?.root ?? {
                    message: form.formState.errors.lines?.message,
                  },
                ]}
              />
            </div>
            <footer className="flex items-center justify-between gap-3 border-border border-t p-5">
              <span>
                <span className="block text-muted-foreground text-xs">
                  {t('stock.entry.total')}
                </span>
                <span className="font-[650] text-primary text-xl">
                  <Money cents={total} />
                </span>
              </span>
              <Button
                type="submit"
                className="press h-[38px] rounded-full px-4"
                disabled={form.formState.isSubmitting}
              >
                {t('stock.entry.confirm')}
              </Button>
            </footer>
          </form>
        )}
      </SideSheet>
    )
  },
)

/** What the receipt did to each variant's average cost. */
function CostChanges({
  result,
  onClose,
}: {
  result: {
    changes: CostChange[]
    names: Record<string, string>
    payable: CreatedPayable | null
  }
  onClose: () => void
}) {
  const { t } = useTranslation('backoffice')
  const dates = useDateFormat()
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-5">
        <h3 className="flex items-center gap-2 font-[640]">
          <Check aria-hidden className="size-4 text-success" />
          {t('stock.entry.costsTitle')}
        </h3>
        <ul className="flex flex-col gap-2">
          {result.changes.map(change => {
            const same = change.fromCents === change.toCents
            return (
              <li
                key={change.variantId}
                className="flex items-center justify-between gap-3 rounded-md border border-border p-3 text-sm"
              >
                <span className="min-w-0 truncate font-medium">
                  {result.names[change.variantId] ?? change.variantId}
                </span>
                <span
                  className={
                    same
                      ? 'whitespace-nowrap text-muted-foreground'
                      : 'whitespace-nowrap font-semibold'
                  }
                >
                  {same
                    ? t('stock.entry.costsSame')
                    : t('stock.entry.costChange', {
                        from: formatCents(change.fromCents),
                        to: formatCents(change.toCents),
                      })}
                </span>
              </li>
            )
          })}
        </ul>
        {result.payable && (
          <p
            data-testid="created-payable"
            className="flex flex-col gap-1 rounded-md border border-border p-3 text-sm"
          >
            <span className="font-medium">
              {t('stock.entry.payableCreated')}
            </span>
            <span>
              <NoWrap>
                {t('stock.entry.payableDue', {
                  date: dates.day(result.payable.dueDate, {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                  }),
                })}
              </NoWrap>
              {' · '}
              <Money cents={result.payable.amountCents} />
            </span>
            <Link
              to="/finance"
              search={{ tab: 'entries', direction: 'PAYABLE' }}
              className="text-primary underline"
              onClick={onClose}
            >
              {t('stock.entry.payableLink')}
            </Link>
          </p>
        )}
      </div>
      <footer className="flex justify-end border-border border-t p-5">
        <Button className="press h-[38px] rounded-full px-4" onClick={onClose}>
          {t('stock.entry.close')}
        </Button>
      </footer>
    </div>
  )
}
