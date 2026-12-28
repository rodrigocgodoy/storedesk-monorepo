import { cn } from '@repo/ui/lib/utils'
import { type ComponentProps, useState } from 'react'
import { parseMoney } from '@/lib/cents'

interface CentsInputProps
  extends Omit<ComponentProps<'input'>, 'value' | 'onChange'> {
  /** Amount in cents, or null while empty. */
  value: number | null
  onValueChange: (cents: number | null) => void
}

const format = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })

/** Longest run of digits taken: far above the server limit, still exact. */
const MAX_DIGITS = 12

/**
 * Money field with the same feel as the payment keypad: digits fill the amount
 * from the right, so typing 1, 5, 0 gives 1,50 and backspace drops the last
 * digit. A pasted "12,5" or "1.234,50" is read as written. Reports integer cents.
 */
export function CentsInput({
  value,
  onValueChange,
  className,
  ...rest
}: CentsInputProps) {
  const [text, setText] = useState(value === null ? '' : format(value))

  return (
    <div className="relative">
      <span
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-lg text-muted-foreground"
      >
        R$
      </span>
      <input
        {...rest}
        inputMode="decimal"
        autoComplete="off"
        value={text}
        onChange={event => {
          const digits = event.target.value.replace(/\D/g, '')
          if (digits.length > MAX_DIGITS) return
          const cents = digits ? Number(digits) : null
          setText(cents === null ? '' : format(cents))
          onValueChange(cents)
        }}
        onPaste={event => {
          const pasted = parseMoney(event.clipboardData.getData('text'))
          if (pasted === null) return
          event.preventDefault()
          setText(format(pasted))
          onValueChange(pasted)
        }}
        className={cn(
          'h-12 w-full rounded-md border bg-card pr-4 pl-12 text-lg tabular-nums outline-none focus:border-primary',
          className,
        )}
      />
    </div>
  )
}
