import { Input } from '@repo/ui/components/input'
import { useId } from 'react'

export function DateField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string | undefined) => void
}) {
  const id = useId()
  return (
    <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
      <label htmlFor={id}>{label}</label>
      <Input
        id={id}
        type="date"
        className="w-fit min-w-0 bg-card max-[430px]:w-36"
        value={value}
        onChange={event => onChange(event.target.value || undefined)}
      />
    </span>
  )
}
