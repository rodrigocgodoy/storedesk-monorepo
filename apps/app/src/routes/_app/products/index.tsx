import {
  useListCategories,
  useListProducts,
  useListSuppliers,
} from '@repo/api-client/hooks'
import { Button } from '@repo/ui/components/button'
import { Input } from '@repo/ui/components/input'
import { NativeSelect } from '@repo/ui/components/native-select'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Plus, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { AddByBarcode } from '@/components/catalog/add-by-barcode'
import { ProductsTable } from '@/components/catalog/products-table'
import {
  EmptyState,
  ErrorState,
  Page,
  PageHead,
  Pagination,
  Panel,
  PILL,
  TableSkeleton,
} from '@/components/page'
import { useDebounced } from '@/lib/use-debounced'
import { useStoreRole } from '@/lib/use-store-role'

const PAGE_SIZE = 20

const searchSchema = z.object({
  q: z.string().optional().catch(undefined),
  category: z.string().optional().catch(undefined),
  supplier: z.string().optional().catch(undefined),
  state: z.enum(['ok', 'low', 'out']).optional().catch(undefined),
  archived: z.boolean().optional().catch(undefined),
  page: z.number().int().min(1).optional().catch(undefined),
})

type ProductsSearch = z.infer<typeof searchSchema>

export const Route = createFileRoute('/_app/products/')({
  validateSearch: searchSchema,
  component: ProductsPage,
})

function ProductsPage() {
  const { t } = useTranslation('backoffice')
  const { canManage } = useStoreRole()
  const search = Route.useSearch()
  const navigate = useNavigate()
  const page = search.page ?? 1

  function update(patch: Partial<ProductsSearch>) {
    navigate({
      to: '/products',
      search: { ...search, page: undefined, ...patch },
      replace: true,
    })
  }

  const [term, setTerm] = useState(search.q ?? '')
  const debounced = useDebounced(term.trim())
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the typed term drives the URL
  useEffect(() => {
    if (debounced !== (search.q ?? '')) update({ q: debounced || undefined })
  }, [debounced])

  const products = useListProducts({
    page,
    pageSize: PAGE_SIZE,
    q: search.q,
    categoryId: search.category,
    supplierId: canManage ? search.supplier : undefined,
    stockState: search.state,
    includeArchived: search.archived ? 'true' : undefined,
  })
  const categories = useListCategories()
  const suppliers = useListSuppliers(
    { pageSize: 100, includeArchived: 'true' },
    { query: { enabled: canManage } },
  )

  const categoryItems = categories.data?.data.items ?? []
  const supplierItems = suppliers.data?.data.items ?? []
  const data = products.data?.data
  const filtered = !!(
    search.q ||
    search.category ||
    search.supplier ||
    search.state
  )
  const clear = () => {
    setTerm('')
    navigate({ to: '/products', search: {}, replace: true })
  }

  const newProduct = canManage && (
    <Button asChild className={PILL}>
      <Link to="/products/new">
        <Plus aria-hidden className="size-4" />
        {t('products.new')}
      </Link>
    </Button>
  )

  return (
    <Page>
      <PageHead
        title={t('products.title')}
        subtitle={data && t('products.count', { count: data.total })}
      >
        {canManage && <AddByBarcode />}
        {newProduct}
      </PageHead>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-52 flex-1">
          <Search
            aria-hidden
            className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            aria-label={t('products.search')}
            placeholder={t('products.search')}
            className="bg-card pl-9"
            value={term}
            onChange={event => setTerm(event.target.value)}
          />
        </div>
        <span className="w-44">
          <NativeSelect
            aria-label={t('products.columns.category')}
            value={search.category ?? ''}
            onChange={e => update({ category: e.target.value || undefined })}
          >
            <option value="">{t('products.allCategories')}</option>
            {categoryItems.map(category => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </NativeSelect>
        </span>
        {canManage && (
          <span className="w-44">
            <NativeSelect
              aria-label={t('products.columns.supplier')}
              value={search.supplier ?? ''}
              onChange={e => update({ supplier: e.target.value || undefined })}
            >
              <option value="">{t('products.allSuppliers')}</option>
              {supplierItems.map(supplier => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </option>
              ))}
            </NativeSelect>
          </span>
        )}
        <span className="w-40">
          <NativeSelect
            aria-label={t('products.columns.stock')}
            value={search.state ?? ''}
            onChange={e =>
              update({
                state: (e.target.value || undefined) as ProductsSearch['state'],
              })
            }
          >
            <option value="">{t('products.anyStock')}</option>
            <option value="ok">{t('stockState.ok')}</option>
            <option value="low">{t('stockState.low')}</option>
            <option value="out">{t('stockState.out')}</option>
          </NativeSelect>
        </span>
        {canManage && (
          <label className="flex h-9 items-center gap-2 text-muted-foreground text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={!!search.archived}
              onChange={e =>
                update({ archived: e.target.checked || undefined })
              }
            />
            {t('products.showArchived')}
          </label>
        )}
      </div>

      <Panel>
        {products.isError ? (
          <ErrorState onRetry={() => products.refetch()} />
        ) : !data ? (
          <TableSkeleton />
        ) : data.items.length === 0 ? (
          filtered || page > 1 ? (
            <EmptyState message={t('products.noResults')}>
              <Button variant="secondary" className={PILL} onClick={clear}>
                {t('state.clearFilters')}
              </Button>
            </EmptyState>
          ) : (
            <EmptyState
              message={
                canManage ? t('products.empty') : t('products.emptyReadOnly')
              }
            >
              {newProduct}
            </EmptyState>
          )
        ) : (
          <>
            <ProductsTable
              products={data.items}
              categoryNames={
                new Map(categoryItems.map(c => [c.id, c.name] as const))
              }
              supplierNames={
                new Map(supplierItems.map(s => [s.id, s.name] as const))
              }
              canManage={canManage}
            />
            <Pagination
              page={page}
              pageSize={PAGE_SIZE}
              total={data.total}
              onPage={next =>
                navigate({
                  to: '/products',
                  search: { ...search, page: next },
                })
              }
            />
          </>
        )}
      </Panel>
    </Page>
  )
}
