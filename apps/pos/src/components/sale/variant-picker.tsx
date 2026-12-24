import { formatQuantity, lineAmount } from '@repo/money/money'
import { Input } from '@repo/ui/components/input'
import { Money } from '@repo/ui/components/money'
import { formatCents } from '@repo/ui/lib/money'
import { cn } from '@repo/ui/lib/utils'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  firstAvailable,
  isLowStock,
  type PosProduct,
  type PosVariant,
  stockLimit,
  swatch,
} from '@/lib/catalog'
import { ProductPhoto } from './product-photo'

const LOW_SIZE_MILLI = 2000

export function VariantPicker({
  product,
  title,
  onAdd,
}: {
  product: PosProduct
  /** Rendered as the dialog title by the modal. */
  title: React.ReactNode
  onAdd: (variant: PosVariant, quantityMilli: number) => void
}) {
  const { t } = useTranslation('pos')
  const [variantId, setVariantId] = useState(
    () => firstAvailable(product.variants)?.id,
  )
  // Weighed products: integer grams, which are exactly thousandths of a kg.
  const [grams, setGrams] = useState('')

  const selected = product.variants.find(item => item.id === variantId)
  if (!selected) return null

  const colors = [
    ...new Set(product.variants.flatMap(item => item.color ?? [])),
  ]
  const options = selected.color
    ? product.variants.filter(item => item.color === selected.color)
    : product.variants
  const showOptions = options.length > 1 || Boolean(selected.size)
  const weighed = product.unit === 'KG'
  const quantityMilli = weighed ? Number(grams) : 1000
  const fits = (variant: PosVariant) =>
    stockLimit(variant) > 0 &&
    quantityMilli > 0 &&
    quantityMilli <= stockLimit(variant)
  const canAdd = fits(selected)
  const overStock = weighed && quantityMilli > stockLimit(selected)

  return (
    <div className="grid grid-cols-[270px_1fr] gap-5.5 max-[1180px]:grid-cols-[220px_1fr]">
      <ProductPhoto
        url={selected.imageUrl ?? product.imageUrl}
        className="min-h-90 rounded-lg"
      />
      <form
        className="min-w-0 py-5 pr-5"
        onSubmit={event => {
          event.preventDefault()
          if (canAdd) onAdd(selected, quantityMilli)
        }}
      >
        <div className="pr-10">{title}</div>
        <p className="mt-1 font-semibold text-primary text-xl">
          <Money cents={selected.priceCents} />
          {weighed && ' / kg'}
        </p>

        {colors.length > 0 && (
          <fieldset className="mt-4">
            <legend className="mb-2.5 text-muted-foreground text-xs">
              {t('picker.color')}{' '}
              <strong className="font-medium text-foreground">
                {selected.color}
              </strong>
            </legend>
            <div className="flex flex-wrap gap-2.5">
              {colors.map(color => (
                <button
                  key={color}
                  type="button"
                  aria-label={color}
                  aria-pressed={color === selected.color}
                  onClick={() =>
                    setVariantId(
                      firstAvailable(
                        product.variants.filter(item => item.color === color),
                      )?.id,
                    )
                  }
                  className={cn(
                    'press size-10 rounded-full border border-foreground/20',
                    color === selected.color &&
                      'outline-2 outline-primary outline-offset-2',
                  )}
                  style={{ background: swatch(color) }}
                />
              ))}
            </div>
          </fieldset>
        )}

        {showOptions && (
          <fieldset className="mt-4">
            <legend className="mb-2.5 flex w-full justify-between text-muted-foreground text-xs">
              <span>
                {selected.size ? t('picker.size') : t('picker.option')}
              </span>
              {selected.size && <span>{t('picker.stockHint')}</span>}
            </legend>
            <div className="flex flex-wrap gap-2">
              {options.map(option => {
                const soldOut = stockLimit(option) <= 0
                return (
                  <button
                    key={option.id}
                    type="button"
                    disabled={soldOut}
                    aria-pressed={option.id === selected.id}
                    onClick={() => setVariantId(option.id)}
                    onKeyDown={event => {
                      // Enter on a size picks it and adds, no Tab to "Add".
                      if (event.key !== 'Enter' || !fits(option)) return
                      event.preventDefault()
                      onAdd(option, quantityMilli)
                    }}
                    className={cn(
                      'press min-w-16 rounded-md border border-transparent bg-secondary px-2.5 py-2 text-center disabled:opacity-40',
                      option.id === selected.id &&
                        !soldOut &&
                        'border-primary bg-primary/10',
                    )}
                  >
                    <span
                      className={cn(
                        'block font-semibold',
                        soldOut && 'line-through',
                      )}
                    >
                      {option.size ?? option.name}
                    </span>
                    <span
                      className={cn(
                        'block text-2xs text-muted-foreground',
                        !soldOut &&
                          !option.stockPending &&
                          option.stockMilli <= LOW_SIZE_MILLI &&
                          'text-warning',
                      )}
                    >
                      {soldOut
                        ? t('catalog.soldOut')
                        : option.stockPending
                          ? t('catalog.uncounted')
                          : t(
                              weighed ? 'catalog.stockKg' : 'catalog.stockUnit',
                              {
                                quantity: formatQuantity(option.stockMilli),
                              },
                            )}
                    </span>
                  </button>
                )
              })}
            </div>
          </fieldset>
        )}

        {weighed && (
          <div className="mt-4">
            <label
              htmlFor="weight"
              className="mb-2 block text-muted-foreground text-xs"
            >
              {t('picker.weight')}
            </label>
            <Input
              id="weight"
              inputMode="numeric"
              autoComplete="off"
              value={grams}
              onChange={event =>
                setGrams(event.target.value.replace(/\D/g, '').slice(0, 7))
              }
              aria-invalid={overStock}
              aria-describedby="weight-hint"
              className="h-12 text-lg"
            />
            <p
              id="weight-hint"
              className={cn(
                'mt-1.5 text-muted-foreground text-xs',
                !selected.stockPending &&
                  isLowStock(selected.stockMilli) &&
                  'text-warning',
                overStock && 'font-medium text-destructive',
              )}
            >
              {selected.stockPending
                ? t('catalog.uncounted')
                : t(overStock ? 'picker.overStock' : 'picker.available', {
                    quantity: formatQuantity(selected.stockMilli),
                  })}
            </p>
          </div>
        )}

        <button
          type="submit"
          disabled={!canAdd}
          className="press mt-5.5 h-13 w-full rounded-full bg-primary font-bold text-primary-foreground disabled:opacity-35"
        >
          {t('picker.add', {
            amount: formatCents(
              weighed && quantityMilli > 0
                ? lineAmount(quantityMilli, selected.priceCents)
                : selected.priceCents,
            ),
          })}
        </button>
      </form>
    </div>
  )
}
