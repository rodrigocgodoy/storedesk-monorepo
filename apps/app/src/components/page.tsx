import { Button } from '@repo/ui/components/button'
import { Skeleton } from '@repo/ui/components/skeleton'
import { cn } from '@repo/ui/lib/utils'
import { swatch } from '@repo/ui/lib/variant-attributes'
import { ImageIcon } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

/** Building blocks every back office screen shares. */

export const PILL = 'press h-[38px] rounded-full px-4'

export function Page({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn('flex min-w-0 flex-col gap-4 px-7 py-[22px]', className)}
      {...props}
    />
  )
}

export function PageHead({
  title,
  subtitle,
  back,
  children,
}: {
  title: ReactNode
  subtitle?: ReactNode
  back?: ReactNode
  children?: ReactNode
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {back}
        <h1 className="font-[640] text-xl tracking-[-0.03em]">{title}</h1>
        {subtitle && (
          <p className="text-muted-foreground text-xs">{subtitle}</p>
        )}
      </div>
      {children && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {children}
        </div>
      )}
    </header>
  )
}

export function Panel({ className, ...props }: ComponentProps<'section'>) {
  return (
    <section
      className={cn(
        'relative min-w-0 rounded-lg border border-border bg-card',
        className,
      )}
      {...props}
    />
  )
}

/** Overrides that turn the shared (light) table primitives into the theme. */
export const TH =
  'border-border px-3 text-2xs text-muted-foreground tracking-[0.09em] first:pl-4 last:pr-4'
export const TD = 'h-[50px] px-3 py-1.5 text-foreground first:pl-4 last:pr-4'
export const TR = 'border-border hover:bg-secondary/50'

export function Tag({
  tone,
  children,
}: {
  tone: 'danger' | 'warning' | 'success' | 'muted'
  children: ReactNode
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 font-medium text-xs',
        tone === 'danger' && 'bg-destructive/13 text-destructive',
        tone === 'warning' && 'bg-warning/13 text-warning',
        tone === 'success' && 'bg-success/13 text-success',
        tone === 'muted' && 'bg-secondary text-muted-foreground',
      )}
    >
      <span className="size-1.5 rounded-full bg-current" />
      {children}
    </span>
  )
}

export function Thumb({
  src,
  className,
}: {
  src: string | null | undefined
  className?: string
}) {
  return (
    <span
      className={cn(
        'flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-photo',
        className,
      )}
    >
      {src ? (
        <img src={src} alt="" className="size-full object-cover" />
      ) : (
        <ImageIcon aria-hidden className="size-4 text-input" />
      )}
    </span>
  )
}

export function ColorDot({ color }: { color: string }) {
  return (
    <span
      aria-hidden
      className="inline-block size-2.5 shrink-0 rounded-full border border-foreground/25"
      style={{ background: swatch(color) }}
    />
  )
}

export function TableSkeleton() {
  return (
    <div className="flex flex-col gap-2 p-4" data-testid="table-skeleton">
      {Array.from({ length: 8 }, (_, row) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
        <Skeleton key={row} className="h-9 w-full" />
      ))}
    </div>
  )
}

export function EmptyState({
  message,
  children,
}: {
  message: string
  children?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-14 text-center">
      <p className="text-muted-foreground">{message}</p>
      {children}
    </div>
  )
}

export function ErrorState({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation('backoffice')
  return (
    <div role="alert">
      <EmptyState message={t('state.loadError')}>
        <Button variant="secondary" className={PILL} onClick={onRetry}>
          {t('state.retry')}
        </Button>
      </EmptyState>
    </div>
  )
}

export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number
  pageSize: number
  total: number
  onPage: (page: number) => void
}) {
  const { t } = useTranslation('backoffice')
  if (total === 0) return null
  const pages = Math.max(1, Math.ceil(total / pageSize))
  return (
    <nav
      aria-label={t('pagination.label')}
      className="flex items-center justify-between gap-3 border-border border-t px-4 py-2.5 text-muted-foreground text-xs"
    >
      <span>
        {t('pagination.range', {
          from: (page - 1) * pageSize + 1,
          to: Math.min(page * pageSize, total),
          total,
        })}
      </span>
      <span className="flex items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          className="press rounded-full"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          {t('pagination.previous')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          className="press rounded-full"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
        >
          {t('pagination.next')}
        </Button>
      </span>
    </nav>
  )
}
