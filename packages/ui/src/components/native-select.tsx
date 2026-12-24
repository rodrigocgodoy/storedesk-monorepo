import { cn } from '@repo/ui/lib/utils'
import { ChevronDownIcon } from 'lucide-react'
import type * as React from 'react'

/** Styled native `<select>`: keyboard and screen reader behavior for free. */
function NativeSelect({
  className,
  children,
  ...props
}: React.ComponentProps<'select'>) {
  return (
    <span className="relative inline-flex w-full items-center">
      <select
        data-slot="native-select"
        className={cn(
          'h-9 w-full min-w-0 appearance-none truncate rounded-md border border-input bg-card pr-8 pl-3 text-foreground text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDownIcon
        aria-hidden
        className="pointer-events-none absolute right-2.5 size-4 text-muted-foreground"
      />
    </span>
  )
}

export { NativeSelect }
