import NiceModal, { useModal } from '@ebay/nice-modal-react'
import {
  useCreateStockAdjustment,
  useListSuppliers,
} from '@repo/api-client/hooks'
import { Button } from '@repo/ui/components/button'
import { Field, FieldError, FieldLabel } from '@repo/ui/components/field'
import { Input } from '@repo/ui/components/input'
import { NativeSelect } from '@repo/ui/components/native-select'
import { useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { Controller, useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { QuantityInput } from '@/components/decimal-input'
import { SideSheet } from '@/components/side-sheet'
import type { StockLevel } from '@/components/stock/levels-table'
import { VariantSearch } from '@/components/stock/variant-search'
import { errorMessage } from '@/lib/api-error'
import { formatCents, formatQuantity, lineAmount } from '@/lib/money'
import { stockErrorKey } from '@/lib/stock-error'

export const MODAL_ID = 'stock-entry'

interface EntryValues {
  supplier: string
  note: string
  lines: { level: StockLevel; quantityMilli: number | null }[]
}

/**
 * Goods coming in. There is no purchases endpoint yet, so each line is a
 * positive adjustment whose reason names the supplier and the note.
 */
export const StockEntryModal = NiceModal.create(() => {
  const modal = useModal()
  const { t } = useTranslation('backoffice')
  const queryClient = useQueryClient()
  const suppliers = useListSuppliers({ pageSize: 100 })
  const adjust = useCreateStockAdjustment()
  const form = useForm<EntryValues>({
    defaultValues: { supplier: '', note: '', lines: [] },
  })
  const lines = form.watch('lines')
  const total = lines.reduce((sum, { level, quantityMilli }) => {
    const cost = 'costCents' in level ? level.costCents : 0
    return sum + lineAmount(quantityMilli ?? 0, cost)
  }, 0)

  const onSubmit = form.handleSubmit(async values => {
    if (!values.lines.length) {
      form.setError('lines', { message: t('stock.entry.noLines') })
      return
    }
    if (values.lines.some(line => !line.quantityMilli)) {
      form.setError('lines', { message: t('stock.entry.noQuantity') })
      return
    }
    const reason = [
      t('stock.entry.reason'),
      [values.supplier, values.note.trim()].filter(Boolean).join(' · '),
    ]
      .filter(Boolean)
      .join(': ')
      .slice(0, 500)

    let pending = values.lines
    try {
      for (const line of values.lines) {
        await adjust.mutateAsync({
          data: {
            variantId: line.level.variantId,
            type: 'ADJUSTMENT',
            quantityMilli: line.quantityMilli as number,
            reason,
          },
        })
        // A later failure must not post this line again on retry.
        pending = pending.slice(1)
        form.setValue('lines', pending)
      }
      toast.success(t('stock.entry.saved'))
      modal.remove()
    } catch (error) {
      const key = stockErrorKey(error)
      const message = key ? t(key) : errorMessage(error, t('state.saveError'))
      form.setError('lines', {
        message: `${pending[0]?.level.productName}: ${message}`,
      })
    } finally {
      await queryClient.invalidateQueries()
    }
  })

  return (
    <SideSheet
      open={modal.visible}
      onClose={() => modal.remove()}
      title={t('stock.entry.title')}
      description={t('stock.entry.description')}
    >
      <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-5">
          <Controller
            control={form.control}
            name="supplier"
            render={({ field }) => (
              <Field>
                <FieldLabel htmlFor="entry-supplier">
                  {t('products.columns.supplier')}
                </FieldLabel>
                <NativeSelect {...field} id="entry-supplier">
                  <option value="">{t('form.noSupplier')}</option>
                  {suppliers.data?.data.items.map(supplier => (
                    <option key={supplier.id} value={supplier.name}>
                      {supplier.name}
                    </option>
                  ))}
                </NativeSelect>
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
          <VariantSearch
            onPick={level => {
              form.clearErrors('lines')
              if (lines.some(l => l.level.variantId === level.variantId)) return
              form.setValue('lines', [...lines, { level, quantityMilli: null }])
            }}
          />
          <ul className="flex flex-col gap-2">
            {lines.map(({ level, quantityMilli }, index) => (
              <li
                key={level.variantId}
                className="flex items-center gap-3 rounded-md border border-border p-3"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {level.productName}
                  </span>
                  <span className="block text-muted-foreground text-xs">
                    {level.variantName || level.sku} ·{' '}
                    {t('stock.entry.balance', {
                      now: formatQuantity(level.quantityMilli),
                      next: formatQuantity(
                        level.quantityMilli + (quantityMilli ?? 0),
                      ),
                    })}
                  </span>
                </span>
                <QuantityInput
                  aria-label={`${t('stock.columns.quantity')} ${level.sku}`}
                  unit={level.unit}
                  className="w-20"
                  placeholder="0"
                  value={quantityMilli}
                  onValueChange={value => {
                    form.clearErrors('lines')
                    form.setValue(
                      'lines',
                      lines.map((line, i) =>
                        i === index ? { ...line, quantityMilli: value } : line,
                      ),
                    )
                  }}
                />
                <button
                  type="button"
                  className="press text-muted-foreground"
                  aria-label={t('form.removeValue', { value: level.sku })}
                  onClick={() =>
                    form.setValue(
                      'lines',
                      lines.filter((_, i) => i !== index),
                    )
                  }
                >
                  <Trash2 aria-hidden className="size-4" />
                </button>
              </li>
            ))}
          </ul>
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
              {formatCents(total)}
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
    </SideSheet>
  )
})
