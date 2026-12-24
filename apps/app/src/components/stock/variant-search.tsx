import { useListStockLevels } from '@repo/api-client/hooks'
import { Input } from '@repo/ui/components/input'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Thumb } from '@/components/page'
import { formatQuantity } from '@/lib/money'
import { useDebounced } from '@/lib/use-debounced'
import { variantLabel } from '@/lib/variant-label'
import type { StockLevel } from './levels-table'

/** Finds a variant by product name, SKU or variant name. */
export function VariantSearch({
  onPick,
}: {
  onPick: (level: StockLevel) => void
}) {
  const { t } = useTranslation('backoffice')
  const [term, setTerm] = useState('')
  const q = useDebounced(term.trim())
  const results = useListStockLevels(
    { q, pageSize: 8 },
    { query: { enabled: q.length > 0 } },
  )
  const items = q && term ? (results.data?.data.items ?? []) : []

  return (
    <div className="flex flex-col gap-2">
      <Input
        type="search"
        aria-label={t('stock.findVariant')}
        placeholder={t('stock.findVariant')}
        value={term}
        onChange={event => setTerm(event.target.value)}
      />
      {items.length > 0 && (
        <ul className="max-h-60 overflow-y-auto rounded-md border border-border">
          {items.map(level => (
            <li key={level.variantId}>
              <button
                type="button"
                className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-secondary"
                onClick={() => {
                  onPick(level)
                  setTerm('')
                }}
              >
                <Thumb src={level.imageUrl} className="size-8" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{level.productName}</span>
                  <span className="block truncate text-muted-foreground text-xs">
                    {[variantLabel(level), level.sku]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                <span className="text-muted-foreground text-xs">
                  {t('stock.has', {
                    quantity: formatQuantity(level.quantityMilli),
                  })}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
