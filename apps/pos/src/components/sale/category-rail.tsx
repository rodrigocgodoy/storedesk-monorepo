import { cn } from '@repo/ui/lib/utils'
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

  return (
    <nav
      aria-label={t('categories.label')}
      className="scrollbar-hide flex min-h-0 flex-col gap-0.5 overflow-y-auto max-[1180px]:min-w-0 max-[1180px]:flex-1 max-[1180px]:flex-row max-[1180px]:overflow-x-auto"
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
