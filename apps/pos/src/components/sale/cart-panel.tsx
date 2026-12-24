import { formatQuantity } from '@repo/money/money'
import { Money } from '@repo/ui/components/money'
import { formatCents } from '@repo/ui/lib/money'
import { cn } from '@repo/ui/lib/utils'
import { Minus, Pause, Plus, Tag, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { RollingAmount } from '@/components/shared/rolling-amount'
import {
  type CartLine,
  itemCount,
  lineTotalCents,
  parseQuantity,
  saleTotals,
  stepOf,
} from '@/lib/cart'
import { stockLimit, swatch } from '@/lib/catalog'
import { ProductPhoto } from './product-photo'

interface CartPanelProps {
  lines: CartLine[]
  orderDiscountCents: number
  onLineDiscount: (variantId: string) => void
  onOrderDiscount: () => void
  onStep: (variantId: string, direction: 1 | -1) => void
  /** A quantity typed on the line, in thousandths. */
  onQuantity: (variantId: string, quantityMilli: number) => void
  onRemove: (variantId: string) => void
  onHold: () => void
  onCharge: () => void
}

export function CartPanel({
  lines,
  orderDiscountCents,
  onLineDiscount,
  onOrderDiscount,
  onStep,
  onQuantity,
  onRemove,
  onHold,
  onCharge,
}: CartPanelProps) {
  const { t } = useTranslation('pos')
  const totals = saleTotals(lines, orderDiscountCents)
  const total = formatCents(totals.totalCents)
  const discounts = totals.itemDiscountCents + totals.orderDiscountCents
  const empty = lines.length === 0

  return (
    <aside
      aria-label={t('cart.title')}
      className="m-3.5 ml-0 flex min-h-0 flex-col rounded-xl border bg-card [grid-area:cart] max-[1180px]:m-2.5 max-[1180px]:ml-0"
    >
      <header className="flex items-baseline justify-between px-5.5 pt-5.5 pb-2.5">
        <h2 className="font-semibold text-lg tracking-tight">
          {t('cart.title')}
        </h2>
        <span className="text-muted-foreground text-xs">
          {t('cart.items', { count: itemCount(lines) })}
        </span>
      </header>

      <ul className="scrollbar-hide min-h-0 flex-1 overflow-auto px-3.5 py-1">
        {empty && (
          <li className="grid gap-1.5 px-5 py-14 text-center text-muted-foreground">
            <strong className="text-foreground">{t('cart.emptyTitle')}</strong>
            <span>{t('cart.emptyHint')}</span>
          </li>
        )}
        {lines.map(line => {
          const detail =
            [line.color, line.size].filter(Boolean).join(' · ') ||
            line.variantName
          const label = { name: `${line.name} ${detail}`.trim() }
          const isLast = line.quantityMilli <= stepOf(line)
          return (
            <li
              key={line.variantId}
              className="grid animate-land grid-cols-[56px_1fr_auto] gap-x-3 rounded-md p-2 hover:bg-secondary"
            >
              <ProductPhoto
                url={line.imageUrl}
                className="row-span-2 h-16 w-14 rounded-xs"
              />
              <div className="min-w-0">
                <p className="font-medium text-sm leading-tight">{line.name}</p>
                <p className="mt-1 flex items-center gap-1.5 text-muted-foreground text-xs">
                  {line.color && (
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 rounded-full border border-foreground/20"
                      style={{ background: swatch(line.color) }}
                    />
                  )}
                  {detail}
                </p>
              </div>
              <p className="text-right font-semibold">
                <Money cents={lineTotalCents(line)} />
                {line.discountCents > 0 && (
                  <span className="block font-normal text-success text-xs">
                    −<Money cents={line.discountCents} />
                  </span>
                )}
              </p>
              <div className="col-span-2 flex items-center self-end justify-self-end rounded-full bg-background">
                <button
                  type="button"
                  aria-label={t('discount.lineButton', label)}
                  onClick={() => onLineDiscount(line.variantId)}
                  className={cn(
                    'press grid size-10 place-items-center rounded-full hover:text-foreground',
                    line.discountCents > 0
                      ? 'text-success'
                      : 'text-muted-foreground',
                  )}
                >
                  <Tag className="size-3.5" />
                </button>
                {/* On the last step, minus becomes remove: one control, no extra row. */}
                <button
                  type="button"
                  aria-label={t(
                    isLast ? 'cart.remove' : 'cart.decrease',
                    label,
                  )}
                  onClick={() =>
                    isLast
                      ? onRemove(line.variantId)
                      : onStep(line.variantId, -1)
                  }
                  className={cn(
                    'press grid size-10 place-items-center rounded-full text-muted-foreground',
                    isLast ? 'hover:text-destructive' : 'hover:text-foreground',
                  )}
                >
                  {isLast ? (
                    <Trash2 className="size-3.5" />
                  ) : (
                    <Minus className="size-3.5" />
                  )}
                </button>
                <QuantityField
                  line={line}
                  label={t('cart.quantity', label)}
                  onCommit={quantityMilli =>
                    onQuantity(line.variantId, quantityMilli)
                  }
                />
                <button
                  type="button"
                  aria-label={t('cart.increase', label)}
                  disabled={line.quantityMilli >= stockLimit(line)}
                  onClick={() => onStep(line.variantId, 1)}
                  className="press grid size-10 place-items-center rounded-full text-muted-foreground hover:text-foreground disabled:opacity-35"
                >
                  <Plus className="size-3.5" />
                </button>
              </div>
            </li>
          )
        })}
      </ul>

      <div className="flex gap-2 px-5.5 pb-1.5">
        <button
          type="button"
          disabled
          title={t('cart.nextStep')}
          className="h-10 min-w-0 flex-1 truncate rounded-full bg-secondary px-3 font-medium text-muted-foreground text-xs disabled:opacity-60"
        >
          {t('cart.customer')}
        </button>
        <button
          type="button"
          disabled={empty}
          onClick={onOrderDiscount}
          className="press h-10 shrink-0 whitespace-nowrap rounded-full bg-secondary px-4 font-medium text-xs hover:text-foreground disabled:opacity-60"
        >
          {t('cart.discount')}
          <kbd className="ml-1.5 text-muted-foreground">F6</kbd>
        </button>
      </div>

      <div className="grid gap-3 px-5.5 pt-4 pb-5.5">
        <p className="flex justify-between text-muted-foreground text-sm">
          <span>{t('cart.subtotal')}</span>
          <span>
            <Money cents={totals.grossCents} />
          </span>
        </p>
        {discounts > 0 && (
          <p className="flex justify-between text-sm text-success">
            <span>{t('discount.discounts')}</span>
            <span>
              −<Money cents={discounts} />
            </span>
          </p>
        )}
        <p className="flex items-baseline justify-between border-t border-dashed pt-3 font-medium">
          <span>{t('cart.total')}</span>
          <strong className="font-semibold text-2xl tracking-tighter">
            <RollingAmount value={total} />
          </strong>
        </p>
        <button
          type="button"
          disabled={empty}
          onClick={onCharge}
          className="press h-14.5 rounded-full bg-primary font-bold text-md text-primary-foreground hover:brightness-105 disabled:opacity-35"
        >
          {t('cart.charge', { amount: total })}
        </button>
        <button
          type="button"
          disabled={empty}
          onClick={onHold}
          className="press flex h-10.5 items-center justify-center gap-2 rounded-full border font-medium text-muted-foreground text-sm hover:text-foreground disabled:opacity-35"
        >
          <Pause aria-hidden className="size-3.5" />
          {t('cart.hold')}
        </button>
      </div>
    </aside>
  )
}

/**
 * The quantity on a cart line, typed directly. The change applies on Enter or
 * when leaving the field, so half-typed text never reaches the cart; text that
 * is not a valid quantity just goes back to what the line had.
 */
function QuantityField({
  line,
  label,
  onCommit,
}: {
  line: CartLine
  label: string
  onCommit: (quantityMilli: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  // Esc sets this so the blur it triggers drops the edit instead of applying it
  // (the blur handler still sees the typed draft from the current render).
  const cancelled = useRef(false)
  const shown = formatQuantity(line.quantityMilli)
  const { t } = useTranslation('pos')

  function commit() {
    if (cancelled.current) {
      cancelled.current = false
      setDraft(null)
      return
    }
    // Units are whole: "2,5" must not turn into 25 or be dropped in silence.
    const decimalUnit = line.unit === 'UNIT' && /[.,]/.test(draft ?? '')
    if (decimalUnit) toast.warning(t('cart.wholeUnits'))
    const quantityMilli = parseQuantity(draft ?? '', line.unit)
    setDraft(null)
    if (quantityMilli === null && draft !== null && !decimalUnit) {
      toast.warning(t('cart.invalidQuantity'))
    }
    if (quantityMilli !== null && quantityMilli !== line.quantityMilli) {
      onCommit(quantityMilli)
    }
  }

  return (
    <span className="flex items-baseline">
      <input
        aria-label={label}
        inputMode={line.unit === 'KG' ? 'decimal' : 'numeric'}
        autoComplete="off"
        value={draft ?? shown}
        onFocus={event => {
          setDraft(shown)
          event.currentTarget.select()
        }}
        onChange={event => {
          if (/^[\d.,]*$/.test(event.target.value)) setDraft(event.target.value)
        }}
        onBlur={commit}
        onKeyDown={event => {
          if (event.key === 'Enter') event.currentTarget.blur()
          if (event.key === 'Escape') {
            cancelled.current = true
            setDraft(null)
            event.currentTarget.blur()
          }
        }}
        className="h-9 rounded-md bg-transparent px-1 text-center font-semibold text-sm tabular-nums outline-none focus:bg-secondary focus:ring-2 focus:ring-ring"
        style={{
          width: `${Math.max(shown.length, draft?.length ?? 0, 2) + 1}ch`,
        }}
      />
      {line.unit === 'KG' && (
        <span className="pr-1.5 text-muted-foreground text-xs">kg</span>
      )}
    </span>
  )
}
