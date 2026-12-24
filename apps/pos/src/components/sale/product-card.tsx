import { formatQuantity } from '@repo/money/money'
import { Money } from '@repo/ui/components/money'
import { cn } from '@repo/ui/lib/utils'
import { useTranslation } from 'react-i18next'
import {
  isLowStock,
  isUncounted,
  lowestPrice,
  type PosProduct,
  productStock,
} from '@/lib/catalog'
import { ProductPhoto } from './product-photo'

export function ProductCard({
  product,
  inCartMilli,
  onSelect,
}: {
  product: PosProduct
  inCartMilli: number
  onSelect: (product: PosProduct, card: HTMLElement) => void
}) {
  const { t } = useTranslation('pos')
  const stock = productStock(product)
  const quantity = formatQuantity(stock)
  const uncounted = isUncounted(product)
  const low = !uncounted && isLowStock(stock)

  return (
    <button
      type="button"
      onClick={event => onSelect(product, event.currentTarget)}
      className="group press flex min-h-0 snap-start flex-col gap-2 text-left outline-none"
    >
      <span className="relative flex min-h-0 flex-1">
        <ProductPhoto
          url={product.imageUrl}
          className="flex-1 rounded-lg group-hover:shadow-[0_0_0_2px_var(--primary)] group-focus-visible:shadow-[0_0_0_2px_var(--primary)]"
        />
        {inCartMilli > 0 && (
          <span className="absolute top-2.5 left-2.5 grid h-6.5 min-w-6.5 place-items-center rounded-full bg-primary px-2 font-bold text-primary-foreground text-sm">
            {formatQuantity(inCartMilli)}
            <span className="sr-only"> {t('catalog.inCart')}</span>
          </span>
        )}
      </span>
      <span className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 px-1">
        <span className="col-span-2 truncate font-medium leading-tight max-[1180px]:line-clamp-2 max-[1180px]:h-[2.5em] max-[1180px]:whitespace-normal max-[1180px]:text-sm">
          {product.name}
        </span>
        <span className="whitespace-nowrap font-semibold text-md">
          <Money cents={lowestPrice(product)} />
        </span>
        <span
          className={cn(
            'flex items-center gap-1.5 justify-self-end text-muted-foreground text-xs',
            low && 'text-warning',
          )}
        >
          <span
            aria-hidden
            className={cn(
              'size-1.5 rounded-full bg-success',
              low && 'bg-warning',
            )}
          />
          {uncounted
            ? t('catalog.uncounted')
            : stock <= 0
              ? t('catalog.soldOut')
              : t(
                  product.unit === 'KG'
                    ? 'catalog.stockKg'
                    : 'catalog.stockUnit',
                  { quantity },
                )}
        </span>
      </span>
    </button>
  )
}
