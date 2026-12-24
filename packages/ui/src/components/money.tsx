import type { ComponentProps, ReactNode } from 'react'
import { formatCents } from '../lib/money'
import { cn } from '../lib/utils'

/**
 * A figure that must never break across lines: "R$ 1.918,30" on one line,
 * with digits of equal width so columns line up. Every money value, percentage
 * and date on a screen goes through this (or an element with the same classes);
 * a test fails when a screen renders one without it.
 */
export const NO_BREAK = 'whitespace-nowrap tabular-nums'

export function NoWrap({
  className,
  children,
  ...props
}: ComponentProps<'span'> & { children: ReactNode }) {
  return (
    <span className={cn(NO_BREAK, className)} {...props}>
      {children}
    </span>
  )
}

/** Integer cents as money, written the way the screen language writes it. */
export function Money({
  cents,
  className,
  ...props
}: Omit<ComponentProps<'span'>, 'children'> & { cents: number }) {
  return (
    <span data-money className={cn(NO_BREAK, className)} {...props}>
      {formatCents(cents)}
    </span>
  )
}
