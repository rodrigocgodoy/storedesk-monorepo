import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@repo/ui/components/dialog'
import { formatCents } from '@repo/ui/lib/money'
import { cn } from '@repo/ui/lib/utils'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CentsInput } from '@/components/shared/cents-input'
import { percentOf } from '@/lib/cart'

interface DiscountDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** What the discount applies to, in cents. */
  baseCents: number
  currentCents: number
  title: string
  onApply: (cents: number) => void
}

/** A discount in reais or in percent; the cart always stores cents. */
export function DiscountDialog({
  open,
  onOpenChange,
  baseCents,
  currentCents,
  title,
  onApply,
}: DiscountDialogProps) {
  const { t } = useTranslation('pos')
  const [mode, setMode] = useState<'value' | 'percent'>('value')
  const [value, setValue] = useState<number | null>(
    currentCents > 0 ? currentCents : null,
  )
  const [percent, setPercent] = useState('')
  const id = useId()

  const parsed = Number(percent.replace(',', '.'))
  const cents =
    mode === 'value'
      ? (value ?? 0)
      : Number.isFinite(parsed) && parsed > 0 && parsed <= 100
        ? percentOf(baseCents, parsed)
        : 0
  const capped = Math.min(cents, baseCents)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm gap-4 rounded-xl bg-card p-7">
        <DialogTitle className="font-semibold text-xl tracking-tight">
          {title}
        </DialogTitle>
        <DialogDescription className="text-muted-foreground">
          {t('discount.base', { amount: formatCents(baseCents) })}
        </DialogDescription>
        <form
          className="grid gap-4"
          onSubmit={event => {
            event.preventDefault()
            onApply(capped)
            onOpenChange(false)
          }}
        >
          <div className="grid grid-cols-2 gap-1 rounded-full border bg-background p-1">
            {(['value', 'percent'] as const).map(item => (
              <button
                key={item}
                type="button"
                aria-pressed={mode === item}
                onClick={() => setMode(item)}
                className={cn(
                  'h-10 rounded-full font-semibold text-muted-foreground text-sm',
                  mode === item && 'bg-foreground text-background',
                )}
              >
                {t(`discount.${item}`)}
              </button>
            ))}
          </div>
          <div className="grid gap-2 font-medium text-sm">
            <label htmlFor={id}>{t(`discount.${mode}Label`)}</label>
            {mode === 'value' ? (
              <CentsInput
                key="value"
                id={id}
                value={value}
                onValueChange={setValue}
              />
            ) : (
              <input
                key="percent"
                id={id}
                inputMode="decimal"
                autoComplete="off"
                value={percent}
                onChange={event => setPercent(event.target.value)}
                className="h-12 rounded-md border bg-card px-4 text-lg tabular-nums outline-none focus:border-primary"
              />
            )}
          </div>
          <p className="text-muted-foreground text-sm">
            {t('discount.result', { amount: formatCents(capped) })}
          </p>
          <div className="flex gap-2">
            {currentCents > 0 && (
              <button
                type="button"
                onClick={() => {
                  onApply(0)
                  onOpenChange(false)
                }}
                className="press h-12 flex-1 rounded-full bg-secondary font-semibold"
              >
                {t('discount.remove')}
              </button>
            )}
            <button
              type="submit"
              className="press h-12 flex-[2] rounded-full bg-primary font-bold text-primary-foreground"
            >
              {t('discount.apply')}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
