import { cn } from '@repo/ui/lib/utils'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { inCategory, type PosCategory, type PosProduct } from '@/lib/catalog'

export function CategoryList({
  categories,
  products,
  selected,
  onSelect,
}: {
  categories: PosCategory[]
  products: PosProduct[]
  selected: string | null
  onSelect: (categoryId: string | null) => void
}) {
  const { t } = useTranslation('pos')
  const entries = [{ id: null, name: t('categories.all') }, ...categories]
  const bar = useRef<HTMLElement>(null)
  // In the top bar (narrow screens) the list scrolls sideways: fade the edge
  // that still has categories behind it.
  const [more, setMore] = useState(false)

  useEffect(() => {
    const element = bar.current
    if (!element) return
    const measure = () =>
      setMore(
        element.scrollWidth > element.clientWidth &&
          element.scrollLeft + element.clientWidth < element.scrollWidth - 1,
      )
    measure()
    element.addEventListener('scroll', measure, { passive: true })
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(element)
    return () => {
      element.removeEventListener('scroll', measure)
      observer?.disconnect()
    }
  }, [])

  return (
    <nav
      ref={bar}
      data-more={more}
      aria-label={t('categories.label')}
      className="scrollbar-hide flex min-h-0 flex-col gap-0.5 overflow-y-auto max-[1180px]:min-w-0 max-[1180px]:flex-1 max-[1180px]:flex-row max-[1180px]:overflow-x-auto max-[1180px]:data-[more=true]:[mask-image:linear-gradient(to_right,black_calc(100%-40px),transparent)]"
    >
      {entries.map(entry => {
        const active = entry.id === selected
        const count = products.filter(product =>
          inCategory(product, entry.id, categories),
        ).length
        return (
          <button
            key={entry.id ?? 'all'}
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(entry.id)}
            className={cn(
              'press flex h-10 shrink-0 items-center justify-between gap-1.5 whitespace-nowrap rounded-md px-3 font-medium text-muted-foreground hover:bg-card max-[1180px]:px-2.5 max-[1180px]:text-sm',
              active && 'bg-secondary text-foreground hover:bg-secondary',
            )}
          >
            {entry.name}
            <span
              className={cn(
                'min-w-6 rounded-full bg-secondary py-0.5 text-center text-xs',
                active && 'bg-primary font-semibold text-primary-foreground',
              )}
            >
              {count}
            </span>
          </button>
        )
      })}
    </nav>
  )
}
