import {
  PAPER_WIDTHS,
  type PaperWidth,
  readPaperWidth,
  savePaperWidth,
} from '@repo/ui/lib/print-receipt'
import { useState } from 'react'

/** The roll width of this device, kept between visits. */
export function usePaperWidth() {
  const [width, setWidth] = useState<PaperWidth>(readPaperWidth)
  return [
    width,
    (next: PaperWidth) => {
      savePaperWidth(next)
      setWidth(next)
    },
  ] as const
}

/** Two buttons to say which roll is in the printer: 80 mm or 58 mm. */
export function PaperToggle({
  value,
  onChange,
  label,
}: {
  value: PaperWidth
  onChange: (width: PaperWidth) => void
  label: string
}) {
  return (
    <fieldset className="flex items-center justify-between gap-3 text-sm">
      <legend className="sr-only">{label}</legend>
      <span aria-hidden className="text-muted-foreground">
        {label}
      </span>
      <div className="flex gap-1 rounded-full bg-secondary p-1">
        {PAPER_WIDTHS.map(width => (
          <button
            key={width}
            type="button"
            aria-pressed={value === width}
            onClick={() => onChange(width)}
            className={`press h-8 rounded-full px-3 font-medium ${
              value === width
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground'
            }`}
          >
            {width} mm
          </button>
        ))}
      </div>
    </fieldset>
  )
}
