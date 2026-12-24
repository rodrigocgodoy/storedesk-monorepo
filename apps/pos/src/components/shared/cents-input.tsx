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

/** Money field typed in reais ("12,50"); reports integer cents. */
export function CentsInput({
  value,
  onValueChange,
  className,
  ...rest
}: CentsInputProps) {
  const [text, setText] = useState(value === null ? '' : format(value))

  return (
    <input
      {...rest}
      inputMode="decimal"
      autoComplete="off"
      value={text}
      onChange={event => {
        setText(event.target.value)
        onValueChange(parseMoney(event.target.value))
      }}
      onBlur={() => value !== null && setText(format(value))}
      className={cn(
        'h-12 w-full rounded-md border bg-card px-4 text-lg tabular-nums outline-none focus:border-primary',
        className,
      )}
    />
  )
}
