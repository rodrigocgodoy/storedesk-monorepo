import { Input } from '@repo/ui/components/input'
import { cn } from '@repo/ui/lib/utils'
import { type ComponentProps, useState } from 'react'
import { formatCents, formatQuantity } from '@/lib/money'
import { parseDecimal, toDraft } from '@/lib/number-input'

type InputProps = Omit<
  ComponentProps<typeof Input>,
  'value' | 'onChange' | 'type' | 'max'
>

interface DecimalInputProps extends InputProps {
  value: number | null
  onValueChange: (value: number | null) => void
  decimals: number
  max: number
  format: (value: number) => string
  /** Called with the text the field refused (not a number), e.g. "-2". */
  onReject?: (text: string) => void
}

/**
 * Text field over an integer. While focused it shows what is being typed and
 * refuses keystrokes that would not parse; on blur it shows the formatted value.
 */
function DecimalInput({
  value,
  onValueChange,
  decimals,
  max,
  format,
  onReject,
  className,
  onFocus,
  onBlur,
  ...props
}: DecimalInputProps) {
  const [draft, setDraft] = useState<string | null>(null)

  return (
    <Input
      {...props}
      type="text"
      inputMode={decimals > 0 ? 'decimal' : 'numeric'}
      autoComplete="off"
      className={cn('bg-card text-right', className)}
      value={draft ?? (value === null ? '' : format(value))}
      onFocus={event => {
        setDraft(toDraft(value, decimals))
        onFocus?.(event)
      }}
      onBlur={event => {
        setDraft(null)
        onBlur?.(event)
      }}
      onChange={event => {
        const text = event.target.value
        const parsed = parseDecimal(text, decimals)
        // "," alone or a trailing group separator is not a number yet.
        if (parsed === undefined) {
          if (text === ',' && decimals > 0) setDraft('0,')
          else onReject?.(text)
          return
        }
        if (parsed !== null && parsed > max) return
        setDraft(text)
        onValueChange(parsed)
      }}
    />
  )
}

/** Money in integer cents, shown as R$ 1.234,56. */
export function MoneyInput({
  max = 100_000_000,
  ...props
}: Omit<DecimalInputProps, 'decimals' | 'format' | 'max'> & { max?: number }) {
  return <DecimalInput {...props} max={max} decimals={2} format={formatCents} />
}

const MAX_MILLI = 2_147_483_000

interface QuantityInputProps
  extends Omit<DecimalInputProps, 'decimals' | 'format' | 'max'> {
  /** Products sold by weight accept three decimals; the others only whole units. */
  unit: 'UNIT' | 'KG'
  max?: number
}

/** Quantity in integer thousandths. */
export function QuantityInput({
  unit,
  value,
  onValueChange,
  max = MAX_MILLI,
  ...props
}: QuantityInputProps) {
  const whole = unit === 'UNIT'
  return (
    <DecimalInput
      {...props}
      value={value === null || !whole ? value : Math.trunc(value / 1000)}
      onValueChange={next =>
        onValueChange(next === null || !whole ? next : next * 1000)
      }
      decimals={whole ? 0 : 3}
      max={whole ? Math.trunc(max / 1000) : max}
      format={shown => formatQuantity(whole ? shown * 1000 : shown)}
    />
  )
}

/** A percentage in integer basis points, shown as 2,49. */
export function PercentInput({
  max = 5000,
  ...props
}: Omit<DecimalInputProps, 'decimals' | 'format' | 'max'> & { max?: number }) {
  return (
    <DecimalInput
      {...props}
      max={max}
      decimals={2}
      format={shown => toDraft(shown, 2)}
    />
  )
}
