import NiceModal, { useModal } from '@ebay/nice-modal-react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useCreateStockAdjustment } from '@repo/api-client/hooks'
import { Button } from '@repo/ui/components/button'
import { Field, FieldError, FieldLabel } from '@repo/ui/components/field'
import { NativeSelect } from '@repo/ui/components/native-select'
import { Textarea } from '@repo/ui/components/textarea'
import { cn } from '@repo/ui/lib/utils'
import { useQueryClient } from '@tanstack/react-query'
import { Controller, useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { z } from 'zod'
import { QuantityInput } from '@/components/decimal-input'
import { SideSheet } from '@/components/side-sheet'
import type { StockLevel } from '@/components/stock/levels-table'
import { VariantSearch } from '@/components/stock/variant-search'
import { apiProblem, errorMessage } from '@/lib/api-error'
import { formatQuantity } from '@/lib/money'
import { stockErrorKey } from '@/lib/stock-error'

export const MODAL_ID = 'stock-adjust'

const REASONS: ('count' | 'loss' | 'other')[] = ['count', 'loss', 'other']

const schema = z.object({
  level: z.custom<StockLevel>(Boolean, 'stock.adjust.pickVariant'),
  countedMilli: z
    .number()
    .nullable()
    .refine(value => value !== null, 'stock.adjust.countRequired'),
  reason: z.enum(['count', 'loss', 'other']),
  note: z.string().max(400),
})

type AdjustValues = z.output<typeof schema>

export const StockAdjustModal = NiceModal.create(
  ({ level }: { level?: StockLevel }) => {
    const modal = useModal()
    const { t } = useTranslation('backoffice')
    const queryClient = useQueryClient()
    const adjust = useCreateStockAdjustment()
    const form = useForm<z.input<typeof schema>, unknown, AdjustValues>({
      resolver: zodResolver(schema),
      defaultValues: {
        level,
        countedMilli: null,
        reason: 'count',
        note: '',
      },
    })
    const picked = form.watch('level')
    const counted = form.watch('countedMilli')
    const difference =
      picked && counted !== null ? counted - picked.quantityMilli : null

    const onSubmit = form.handleSubmit(async values => {
      const counted = values.countedMilli as number
      if (counted === values.level.quantityMilli) {
        form.setError('countedMilli', { message: 'stock.adjust.noChange' })
        return
      }
      const label = t(`stock.adjust.reasons.${values.reason}`)
      try {
        // The server takes the difference against the balance it holds now.
        const { data: movement } = await adjust.mutateAsync({
          data: {
            variantId: values.level.variantId,
            type:
              values.reason === 'loss' && counted < values.level.quantityMilli
                ? 'LOSS'
                : 'ADJUSTMENT',
            countedMilli: counted,
            reason: [label, values.note.trim()].filter(Boolean).join(': '),
          },
        })
        const before = movement.balanceAfterMilli - movement.quantityMilli
        if (before === values.level.quantityMilli) {
          toast.success(t('stock.adjust.saved'))
        } else {
          toast.warning(
            t('stock.adjust.savedMoved', {
              from: formatQuantity(values.level.quantityMilli),
              to: formatQuantity(before),
            }),
          )
        }
        modal.remove()
      } catch (error) {
        const current = apiProblem(error).currentMilli
        if (typeof current === 'number') {
          // Show the balance the server holds, so the next count starts right.
          form.setValue('level', { ...values.level, quantityMilli: current })
        }
        const key = stockErrorKey(error)
        form.setError('root', {
          message: key ? t(key) : errorMessage(error, t('state.saveError')),
        })
      } finally {
        await queryClient.invalidateQueries()
      }
    })

    const translated = (error?: { message?: string }) =>
      error?.message
        ? [{ message: t(error.message as 'stock.adjust.noChange') }]
        : undefined

    const figure = (label: string, value: string, className?: string) => (
      <span className="flex flex-col">
        <span className="text-muted-foreground text-xs">{label}</span>
        <span className={cn('font-[650] text-xl', className)}>{value}</span>
      </span>
    )

    return (
      <SideSheet
        open={modal.visible}
        onClose={() => modal.remove()}
        title={t('stock.adjust.title')}
        description={t('stock.adjust.description')}
      >
        <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-5">
            <VariantSearch
              onPick={next => {
                form.clearErrors()
                form.setValue('level', next)
                form.setValue('countedMilli', null)
              }}
            />
            <FieldError errors={translated(form.formState.errors.level)} />
            {picked && (
              <>
                <p>
                  <span className="block font-medium">
                    {picked.productName}
                  </span>
                  <span className="text-muted-foreground text-xs">
                    {picked.variantName || picked.sku}
                  </span>
                </p>
                <div className="grid grid-cols-3 gap-3">
                  {figure(
                    t('stock.adjust.system'),
                    formatQuantity(picked.quantityMilli),
                  )}
                  <Controller
                    control={form.control}
                    name="countedMilli"
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor="counted">
                          {t('stock.adjust.counted')}
                        </FieldLabel>
                        <QuantityInput
                          id="counted"
                          unit={picked.unit}
                          value={field.value}
                          onValueChange={value => {
                            form.clearErrors()
                            field.onChange(value)
                          }}
                          aria-invalid={fieldState.invalid}
                        />
                      </Field>
                    )}
                  />
                  {figure(
                    t('stock.adjust.difference'),
                    difference === null
                      ? '—'
                      : `${difference > 0 ? '+' : ''}${formatQuantity(difference)}`,
                    difference !== null && difference < 0
                      ? 'text-destructive'
                      : undefined,
                  )}
                </div>
                <FieldError
                  errors={translated(form.formState.errors.countedMilli)}
                />
              </>
            )}
            <Controller
              control={form.control}
              name="reason"
              render={({ field }) => (
                <Field>
                  <FieldLabel htmlFor="adjust-reason">
                    {t('stock.columns.reason')}
                  </FieldLabel>
                  <NativeSelect {...field} id="adjust-reason">
                    {REASONS.map(reason => (
                      <option key={reason} value={reason}>
                        {t(`stock.adjust.reasons.${reason}`)}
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
                  <FieldLabel htmlFor="adjust-note">
                    {t('stock.adjust.note')}
                  </FieldLabel>
                  <Textarea {...field} id="adjust-note" maxLength={400} />
                </Field>
              )}
            />
            <FieldError errors={[form.formState.errors.root]} />
          </div>
          <footer className="flex justify-end border-border border-t p-5">
            <Button
              type="submit"
              className="press h-[38px] rounded-full px-4"
              disabled={form.formState.isSubmitting}
            >
              {t('stock.adjust.confirm')}
            </Button>
          </footer>
        </form>
      </SideSheet>
    )
  },
)
