import { Search } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { CashDialog } from '@/components/cash/cash-dialog'
import { PaymentScreen } from '@/components/payment/payment-screen'
import { ConnectionChip } from '@/components/shared/connection-chip'
import { Logo } from '@/components/shared/logo'
import { useBarcode } from '@/hooks/use-barcode'
import { useCart } from '@/hooks/use-cart'
import type { PosCashSession } from '@/hooks/use-cash-session'
import { useCatalog } from '@/hooks/use-catalog'
import { type CartLine, toCartLine } from '@/lib/cart'
import { inCategory, matchesSearch, type PosProduct } from '@/lib/catalog'
import { openVariantPicker } from '@/stores/modals/open-modals'
import { CartPanel } from './cart-panel'
import { CategoryList } from './category-rail'
import { HeldSales } from './held-sales'
import { ProductCard } from './product-card'
import { StoreMenu } from './store-menu'

/** Digits only and long enough to be a barcode rather than a name. */
const BARCODE = /^\d{6,}$/

export function SaleScreen({
  storeId,
  session,
}: {
  storeId: string
  session: PosCashSession
}) {
  const { t } = useTranslation('pos')
  const { products, categories, isPending, isError, refetch } =
    useCatalog(storeId)
  const { lines, held, dispatch } = useCart()
  const [category, setCategory] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [paying, setPaying] = useState(false)
  const [cashOpen, setCashOpen] = useState(false)
  const search = useRef<HTMLInputElement>(null)

  const add = useCallback(
    (line: CartLine) => {
      if (dispatch({ type: 'add', line })) return
      toast.warning(
        t(line.stockMilli > 0 ? 'cart.stockLimit' : 'cart.outOfStock', {
          name: line.name,
        }),
      )
    },
    [dispatch, t],
  )
  const scan = useBarcode(products, add)

  // Barcode readers type like a keyboard: send stray typing to the search box.
  useEffect(() => {
    if (paying) return
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key.length !== 1 || event.key === ' ') return
      if (target.closest('input, textarea, [role="dialog"], [role="menu"]')) {
        return
      }
      search.current?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [paying])

  function select(product: PosProduct, card: HTMLElement) {
    const [only, ...others] = product.variants
    // Nothing to choose: add straight away.
    if (only && others.length === 0 && product.unit === 'UNIT') {
      add(toCartLine(product, only))
      return
    }
    const box = card.getBoundingClientRect()
    openVariantPicker({
      product,
      from: {
        x: Math.round(box.x + box.width / 2 - window.innerWidth / 2),
        y: Math.round(box.y + box.height / 2 - window.innerHeight / 2),
      },
      onAdd: (variant, quantityMilli) =>
        add(toCartLine(product, variant, quantityMilli)),
    })
  }

  if (paying) {
    return <PaymentScreen lines={lines} onBack={() => setPaying(false)} />
  }

  const visible = products.filter(
    product =>
      inCategory(product, category, categories) &&
      matchesSearch(product, query),
  )
  const inCart = (product: PosProduct) =>
    lines
      .filter(line =>
        product.variants.some(variant => variant.id === line.variantId),
      )
      .reduce((total, line) => total + line.quantityMilli, 0)

  return (
    <div className="grid h-dvh grid-cols-[232px_minmax(0,1fr)_372px] overflow-hidden [grid-template-areas:'rail_main_cart'] max-[1180px]:grid-cols-[minmax(0,1fr)_330px] max-[1180px]:grid-rows-[auto_minmax(0,1fr)] max-[1180px]:[grid-template-areas:'rail_rail'_'main_cart']">
      <header className="flex min-h-0 flex-col gap-5 border-r px-4 pt-5.5 pb-4 [grid-area:rail] max-[1180px]:flex-row max-[1180px]:items-center max-[1180px]:gap-3 max-[1180px]:border-r-0 max-[1180px]:border-b max-[1180px]:py-3">
        <Logo />
        <StoreMenu locked={lines.length > 0 || held.length > 0} />
        <CategoryList
          categories={categories}
          products={products}
          selected={category}
          onSelect={setCategory}
        />
        <div className="mt-auto grid gap-2.5 max-[1180px]:mt-0 max-[1180px]:ml-auto max-[1180px]:flex max-[1180px]:items-center">
          <HeldSales
            held={held}
            onResume={number => dispatch({ type: 'resume', number })}
          />
          <button
            type="button"
            onClick={() => setCashOpen(true)}
            className="press h-10 rounded-full bg-secondary px-4 font-medium text-sm"
          >
            {t('cash.button')} {session.registerCode}
          </button>
          <ConnectionChip />
        </div>
        <CashDialog
          storeId={storeId}
          session={session}
          open={cashOpen}
          onOpenChange={setCashOpen}
        />
      </header>

      <main className="flex min-h-0 min-w-0 flex-col px-6 pt-5.5 [grid-area:main] max-[1180px]:px-4 max-[1180px]:pt-4">
        <search>
          <form
            onSubmit={event => {
              event.preventDefault()
              const code = query.trim()
              if (!BARCODE.test(code)) return
              // Cleared before the lookup so the next scan is never held back.
              setQuery('')
              scan(code)
            }}
            className="flex h-11.5 shrink-0 items-center gap-2.5 rounded-md border bg-card px-4 text-muted-foreground focus-within:border-primary"
          >
            <Search aria-hidden className="size-4" />
            <input
              ref={search}
              // biome-ignore lint/a11y/noAutofocus: the reader types here
              autoFocus
              value={query}
              onChange={event => setQuery(event.target.value)}
              aria-label={t('search.placeholder')}
              placeholder={t('search.placeholder')}
              autoComplete="off"
              className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground"
            />
          </form>
        </search>

        <div className="mx-0.5 mt-5 mb-3.5 flex items-baseline justify-between gap-3">
          <h1 className="font-semibold text-xl tracking-tight">
            {t('catalog.title')}
          </h1>
          <span className="text-muted-foreground text-xs">
            {t('catalog.hint')}
          </span>
        </div>

        <div className="mb-4 min-h-0 flex-1 [container-type:size]">
          {isPending ? (
            <p className="text-muted-foreground">{t('catalog.loading')}</p>
          ) : isError ? (
            <div role="alert" className="grid justify-items-start gap-3">
              <p>{t('catalog.error')}</p>
              <button
                type="button"
                onClick={refetch}
                className="press h-10 rounded-full bg-secondary px-4 font-medium"
              >
                {t('catalog.retry')}
              </button>
            </div>
          ) : visible.length === 0 ? (
            <p className="text-muted-foreground">{t('catalog.empty')}</p>
          ) : (
            <div className="grid h-full snap-y snap-mandatory auto-rows-[calc((100cqh-28px)/3)] grid-cols-[repeat(auto-fill,minmax(150px,1fr))] content-start gap-3.5 overflow-auto p-0.5 [scrollbar-color:var(--border)_transparent] [scrollbar-width:thin] max-[1180px]:grid-cols-[repeat(auto-fill,minmax(140px,1fr))]">
              {visible.map(product => (
                <ProductCard
                  key={product.id}
                  product={product}
                  inCartMilli={inCart(product)}
                  onSelect={select}
                />
              ))}
            </div>
          )}
        </div>
      </main>

      <CartPanel
        lines={lines}
        onStep={(variantId, direction) =>
          dispatch({ type: 'step', variantId, direction })
        }
        onRemove={variantId => dispatch({ type: 'remove', variantId })}
        onHold={() => dispatch({ type: 'hold' })}
        onCharge={() => setPaying(true)}
      />
    </div>
  )
}
