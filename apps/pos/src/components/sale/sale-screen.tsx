import { useQueryClient } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { CashDialog } from '@/components/cash/cash-dialog'
import { DoneScreen } from '@/components/payment/done-screen'
import { PaymentScreen } from '@/components/payment/payment-screen'
import { QuickProductDialog } from '@/components/sale/quick-product-dialog'
import { SessionSales } from '@/components/sales/session-sales'
import { ConnectionChip } from '@/components/shared/connection-chip'
import { Logo } from '@/components/shared/logo'
import { useBarcode } from '@/hooks/use-barcode'
import { useCart } from '@/hooks/use-cart'
import type { PosCashSession } from '@/hooks/use-cash-session'
import { productsSnapshotKey, useCatalog } from '@/hooks/use-catalog'
import { useOutboxEntries } from '@/hooks/use-outbox'
import { useRole } from '@/hooks/use-role'
import { useSaleDraft } from '@/hooks/use-sale-draft'
import {
  type CartLine,
  cartReducer,
  emptyCart,
  lineLabel,
  lineTotalCents,
  toCartLine,
  totalCents,
} from '@/lib/cart'
import { cartStorageKey, pruneOldCarts } from '@/lib/cart-storage'
import {
  inCategory,
  matchesSearch,
  type PosProduct,
  type PosVariant,
  stockLimit,
  takeFromStock,
} from '@/lib/catalog'
import { loadSnapshot, saveSnapshot } from '@/lib/outbox'
import { resolveEntry } from '@/lib/search'
import type { SavedSale } from '@/lib/submit-sale'
import { openVariantPicker } from '@/stores/modals/open-modals'
import { CartPanel } from './cart-panel'
import { CategoryList } from './category-rail'
import { DiscountDialog } from './discount-dialog'
import { HeldSales } from './held-sales'
import { ProductCard } from './product-card'
import { StoreMenu } from './store-menu'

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
  const cartKey = cartStorageKey(storeId, session.id)
  const { lines, orderDiscountCents, held, dispatch, saleId } = useCart(cartKey)
  useEffect(() => pruneOldCarts(storeId, cartKey), [storeId, cartKey])
  const [discount, setDiscount] = useState<'order' | string | null>(null)
  const [category, setCategory] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [paying, setPaying] = useState(false)
  const [done, setDone] = useState<SavedSale | null>(null)
  const draft = useSaleDraft(session.registerCode, saleId)
  const { canManage } = useRole()
  const queryClient = useQueryClient()
  const outbox = useOutboxEntries(storeId)
  const [cashOpen, setCashOpen] = useState(false)
  const [salesOpen, setSalesOpen] = useState(false)
  const search = useRef<HTMLInputElement>(null)

  /** A queued sale is not on the server: lower the local stock by hand. */
  async function takeSoldFromStock(sold: CartLine[]) {
    queryClient.setQueryData<PosProduct[]>(
      ['pos', storeId, 'products'],
      current => current && takeFromStock(current, sold),
    )
    const saved = await loadSnapshot<PosProduct[]>(productsSnapshotKey(storeId))
    if (saved) {
      void saveSnapshot(
        productsSnapshotKey(storeId),
        takeFromStock(saved, sold),
      )
    }
  }

  const add = useCallback(
    (line: CartLine) => {
      if (dispatch({ type: 'add', line })) return
      toast.warning(
        t(stockLimit(line) > 0 ? 'cart.stockLimit' : 'cart.outOfStock', {
          name: lineLabel(line),
        }),
      )
    },
    [dispatch, t],
  )
  /** Typed on a line: the cart caps it at the stock, and the cashier is told. */
  const setLineQuantity = useCallback(
    (variantId: string, quantityMilli: number) => {
      const line = lines.find(item => item.variantId === variantId)
      dispatch({ type: 'setQuantity', variantId, quantityMilli })
      if (line && quantityMilli > stockLimit(line)) {
        toast.warning(t('cart.stockLimit', { name: lineLabel(line) }))
      }
    },
    [dispatch, lines, t],
  )
  const [unknownCode, setUnknownCode] = useState<string | null>(null)
  const onUnknown = useCallback(
    (code: string) => {
      // Registering is for owner/manager; the cashier is told who to call.
      if (canManage) setUnknownCode(code)
      else toast.error(t('quick.callManager', { code }))
    },
    [canManage, t],
  )
  /** A weighed item found by its code still has to be weighed. */
  const addFound = (product: PosProduct, variant: PosVariant) => {
    if (product.unit !== 'KG') add(toCartLine(product, variant))
    else select({ ...product, variants: [variant] }, null)
  }
  const onWeigh = useRef(addFound)
  onWeigh.current = addFound
  const weigh = useCallback(
    (product: PosProduct, variant: PosVariant) =>
      onWeigh.current(product, variant),
    [],
  )
  const scan = useBarcode(products, add, onUnknown, weigh)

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

  // F2 jumps to the search field, F6 opens the sale discount.
  useEffect(() => {
    if (paying) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'F2') {
        event.preventDefault()
        search.current?.focus()
        search.current?.select()
      } else if (event.key === 'F6' && lines.length > 0) {
        event.preventDefault()
        setDiscount('order')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [paying, lines.length])

  /** Back to the search box for the next scan; touch screens keep their keyboard hidden. */
  function focusSearch() {
    if (window.matchMedia?.('(pointer: fine)').matches) search.current?.focus()
  }

  function select(product: PosProduct, card: HTMLElement | null) {
    const [only, ...others] = product.variants
    // Nothing to choose: add straight away.
    if (only && others.length === 0 && product.unit === 'UNIT') {
      add(toCartLine(product, only))
      return
    }
    const box = card?.getBoundingClientRect()
    openVariantPicker({
      product,
      from: box
        ? {
            x: Math.round(box.x + box.width / 2 - window.innerWidth / 2),
            y: Math.round(box.y + box.height / 2 - window.innerHeight / 2),
          }
        : { x: 0, y: 0 },
      onAdd: (variant, quantityMilli) =>
        add(toCartLine(product, variant, quantityMilli)),
      onClosed: focusSearch,
    })
  }

  if (done) {
    return (
      <DoneScreen
        sale={done}
        onNewSale={() => {
          setDone(null)
          // Stock changed: the next sale starts from fresh numbers. A queued
          // sale is not on the server yet, so its local count stays.
          if (!done.queued) {
            queryClient.invalidateQueries({
              queryKey: ['pos', storeId, 'products'],
            })
          }
        }}
      />
    )
  }
  if (paying) {
    return (
      <PaymentScreen
        storeId={storeId}
        session={session}
        lines={lines}
        orderDiscountCents={orderDiscountCents}
        draft={draft}
        canManage={canManage}
        onBack={() => setPaying(false)}
        onReprice={prices => dispatch({ type: 'reprice', prices })}
        onSessionClosed={() => {
          setPaying(false)
          queryClient.invalidateQueries({
            queryKey: ['pos', storeId, 'cash-session'],
          })
        }}
        onAlreadyPaid={(items, message) => {
          const next = cartReducer(
            { ...emptyCart, lines },
            { type: 'removePaid', items },
          )
          dispatch({ type: 'removePaid', items })
          // Nothing left to charge: back to the sale screen, saying why.
          if (next.lines.length === 0) {
            setPaying(false)
            toast.warning(message, { duration: 10_000 })
          }
        }}
        onDone={sale => {
          if (sale.queued) void takeSoldFromStock(lines)
          dispatch({ type: 'clear' })
          setPaying(false)
          setDone(sale)
        }}
      />
    )
  }

  const visible = products.filter(
    product =>
      inCategory(product, category, categories) &&
      matchesSearch(product, query),
  )
  const discountLine = lines.find(line => line.variantId === discount)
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
        <StoreMenu
          storeId={storeId}
          locked={lines.length > 0 || held.length > 0}
          hasOpenSale={lines.length > 0 || held.length > 0}
        />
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
          <button
            type="button"
            onClick={() => setSalesOpen(true)}
            className="press h-10 rounded-full bg-secondary px-4 font-medium text-sm"
          >
            {t('sales.button')}
            {outbox.problems.length > 0 && (
              <span className="ml-2 rounded-full bg-warning px-2 py-0.5 text-warning-foreground text-xs">
                {outbox.problems.length}
              </span>
            )}
          </button>
          <ConnectionChip />
        </div>
        <QuickProductDialog
          code={unknownCode}
          onClose={() => setUnknownCode(null)}
          onCreated={add}
        />
        <SessionSales
          sessionId={session.id}
          open={salesOpen}
          onOpenChange={setSalesOpen}
          storeId={storeId}
        />
        <CashDialog
          storeId={storeId}
          session={session}
          open={cashOpen}
          onOpenChange={setCashOpen}
          // Only this session's sales: someone else's wait for their owner.
          closeBlocked={outbox.entries.some(
            entry => entry.body.cashSessionId === session.id,
          )}
        />
      </header>

      <main className="flex min-h-0 min-w-0 flex-col px-6 pt-5.5 [grid-area:main] max-[1180px]:px-4 max-[1180px]:pt-4">
        <search>
          <form
            onSubmit={event => {
              event.preventDefault()
              const entry = resolveEntry(products, query, visible)
              if (entry.kind === 'none') return
              // Cleared before the lookup so the next scan is never held back.
              setQuery('')
              if (entry.kind === 'barcode') scan(entry.code)
              else if (entry.kind === 'variant')
                addFound(entry.product, entry.variant)
              else select(entry.product, null)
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
              onKeyDown={event => event.key === 'Escape' && setQuery('')}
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
        orderDiscountCents={orderDiscountCents}
        onLineDiscount={setDiscount}
        onOrderDiscount={() => setDiscount('order')}
        onStep={(variantId, direction) =>
          dispatch({ type: 'step', variantId, direction })
        }
        onQuantity={setLineQuantity}
        onRemove={variantId => dispatch({ type: 'remove', variantId })}
        onHold={() => dispatch({ type: 'hold' })}
        onCharge={() => setPaying(true)}
      />
      <DiscountDialog
        key={discount ?? 'closed'}
        open={discount !== null && (discount === 'order' || !!discountLine)}
        onOpenChange={open => !open && setDiscount(null)}
        title={t(discount === 'order' ? 'discount.sale' : 'discount.line')}
        baseCents={
          discount === 'order'
            ? totalCents(lines)
            : discountLine
              ? lineTotalCents({ ...discountLine, discountCents: 0 })
              : 0
        }
        currentCents={
          discount === 'order'
            ? orderDiscountCents
            : (discountLine?.discountCents ?? 0)
        }
        onApply={cents =>
          discount === 'order'
            ? dispatch({ type: 'orderDiscount', cents })
            : discount &&
              dispatch({ type: 'lineDiscount', variantId: discount, cents })
        }
      />
    </div>
  )
}
