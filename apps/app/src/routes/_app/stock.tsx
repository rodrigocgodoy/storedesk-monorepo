import {
  useListCategories,
  useListPurchases,
  useListStockLevels,
  useListStockMovements,
} from '@repo/api-client/hooks'
import type { ListStockMovementsQueryParams } from '@repo/api-client/models'
import { Button } from '@repo/ui/components/button'
import { Input } from '@repo/ui/components/input'
import { NativeSelect } from '@repo/ui/components/native-select'
import { cn } from '@repo/ui/lib/utils'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { Plus, Search, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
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
import { LevelsTable } from '@/components/stock/levels-table'
import { MovementsTable } from '@/components/stock/movements-table'
import { PurchasesTable } from '@/components/stock/purchases-table'
import { useDebounced } from '@/lib/use-debounced'
import { useStoreRole } from '@/lib/use-store-role'
import { openStockAdjust, openStockEntry } from '@/stores/modals/open-modals'

const PAGE_SIZE = 20

const TYPES = [
  'OPENING',
  'PURCHASE',
  'SALE',
  'SALE_CANCEL',
  'RETURN',
  'ADJUSTMENT',
  'LOSS',
  'INVENTORY_COUNT',
] as const

const searchSchema = z.object({
  tab: z.enum(['low', 'movements', 'purchases']).optional().catch(undefined),
  q: z.string().optional().catch(undefined),
  category: z.string().optional().catch(undefined),
  type: z.enum(TYPES).optional().catch(undefined),
  variant: z.string().optional().catch(undefined),
  from: z.string().optional().catch(undefined),
  to: z.string().optional().catch(undefined),
  page: z.number().int().min(1).optional().catch(undefined),
})

type StockSearch = z.infer<typeof searchSchema>

export const Route = createFileRoute('/_app/stock')({
  validateSearch: searchSchema,
  component: StockPage,
})

/** "2026-12-24" as the start or end of that day in the browser's timezone. */
function dayBound(day: string | undefined, time: string) {
  return day ? new Date(`${day}T${time}`).toISOString() : undefined
}

function StockPage() {
  const { t } = useTranslation('backoffice')
  const { canManage } = useStoreRole()
  const search = Route.useSearch()
  const navigate = useNavigate()
  const page = search.page ?? 1
  const tab =
    (search.tab === 'movements' || search.tab === 'purchases') && !canManage
      ? 'levels'
      : (search.tab ?? 'levels')

  function update(patch: Partial<StockSearch>) {
    navigate({
      to: '/stock',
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

  const levels = useListStockLevels(
    {
      page,
      pageSize: PAGE_SIZE,
      q: search.q,
      categoryId: search.category,
      lowStock: tab === 'low' ? 'true' : undefined,
      sort: 'shortage',
    },
    { query: { enabled: tab !== 'movements' } },
  )
  const low = useListStockLevels({ lowStock: 'true', pageSize: 1 })
  const movements = useListStockMovements(
    {
      page,
      pageSize: PAGE_SIZE,
      variantId: search.variant,
      type: search.type,
      from: dayBound(search.from, '00:00:00'),
      to: dayBound(search.to, '23:59:59.999'),
    } satisfies ListStockMovementsQueryParams,
    { query: { enabled: tab === 'movements' } },
  )
  const purchases = useListPurchases(
    { page, pageSize: PAGE_SIZE },
    { query: { enabled: tab === 'purchases' && canManage } },
  )
  const categories = useListCategories()

  const query =
    tab === 'movements' ? movements : tab === 'purchases' ? purchases : levels
  const total = query.data?.data.total
  const filtered = !!(
    search.q ||
    search.category ||
    search.type ||
    search.variant ||
    search.from ||
    search.to
  )
  const clear = () => {
    setTerm('')
    update({
      q: undefined,
      category: undefined,
      type: undefined,
      variant: undefined,
      from: undefined,
      to: undefined,
    })
  }

  const tabs = [
    { id: 'levels', label: t('stock.tabs.levels') },
    { id: 'low', label: t('stock.tabs.low'), badge: low.data?.data.total },
    ...(canManage
      ? [
          { id: 'movements', label: t('stock.tabs.movements') },
          { id: 'purchases', label: t('stock.tabs.purchases') },
        ]
      : []),
  ]

  const emptyMessage = () => {
    if (filtered || page > 1) return t('products.noResults')
    if (tab === 'movements') return t('stock.emptyMovements')
    if (tab === 'purchases') return t('stock.purchases.empty')
    return t(tab === 'low' ? 'stock.emptyLow' : 'stock.empty')
  }

  return (
    <Page>
      <PageHead title={t('stock.title')} subtitle={t('stock.subtitle')}>
        {canManage && (
          <>
            <Button
              variant="secondary"
              className={PILL}
              onClick={() => openStockAdjust()}
            >
              {t('stock.adjust.title')}
            </Button>
            <Button className={PILL} onClick={() => openStockEntry()}>
              <Plus aria-hidden className="size-4" />
              {t('stock.entry.title')}
            </Button>
          </>
        )}
      </PageHead>

      <div className="flex flex-wrap items-center gap-2">
        <nav aria-label={t('stock.title')} className="flex gap-1">
          {tabs.map(item => (
            <button
              key={item.id}
              type="button"
              aria-current={tab === item.id ? 'page' : undefined}
              className={cn(
                'press h-9 rounded-full px-4 font-medium text-sm',
                tab === item.id
                  ? 'bg-secondary text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
              onClick={() => {
                setTerm('')
                navigate({
                  to: '/stock',
                  search: {
                    tab: item.id === 'levels' ? undefined : (item.id as 'low'),
                  },
                })
              }}
            >
              {item.label}
              {!!item.badge && (
                <span className="ml-1.5 text-warning">{item.badge}</span>
              )}
            </button>
          ))}
        </nav>

        {tab === 'purchases' ? null : tab === 'movements' ? (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {search.variant && (
              <button
                type="button"
                className="press inline-flex h-9 items-center gap-1.5 rounded-full bg-secondary px-3 text-sm"
                onClick={() => update({ variant: undefined })}
              >
                {t('stock.oneVariant')}
                <X aria-hidden className="size-3.5" />
              </button>
            )}
            <span className="w-44">
              <NativeSelect
                aria-label={t('stock.columns.type')}
                value={search.type ?? ''}
                onChange={e =>
                  update({
                    type: (e.target.value || undefined) as StockSearch['type'],
                  })
                }
              >
                <option value="">{t('stock.allTypes')}</option>
                {TYPES.map(type => (
                  <option key={type} value={type}>
                    {t(`stock.types.${type}`)}
                  </option>
                ))}
              </NativeSelect>
            </span>
            {(['from', 'to'] as const).map(bound => (
              <span
                key={bound}
                className="flex items-center gap-1.5 text-muted-foreground text-xs"
              >
                <span aria-hidden>{t(`stock.${bound}`)}</span>
                <Input
                  type="date"
                  aria-label={t(`stock.${bound}`)}
                  className="w-36 bg-card"
                  value={search[bound] ?? ''}
                  onChange={e =>
                    update({ [bound]: e.target.value || undefined })
                  }
                />
              </span>
            ))}
          </div>
        ) : (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <div className="relative w-72">
              <Search
                aria-hidden
                className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                aria-label={t('stock.findVariant')}
                placeholder={t('stock.findVariant')}
                className="bg-card pl-9"
                value={term}
                onChange={event => setTerm(event.target.value)}
              />
            </div>
            <span className="w-44">
              <NativeSelect
                aria-label={t('products.columns.category')}
                value={search.category ?? ''}
                onChange={e =>
                  update({ category: e.target.value || undefined })
                }
              >
                <option value="">{t('products.allCategories')}</option>
                {categories.data?.data.items.map(category => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </NativeSelect>
            </span>
          </div>
        )}
      </div>

      <Panel>
        {query.isError ? (
          <ErrorState onRetry={() => query.refetch()} />
        ) : total === undefined ? (
          <TableSkeleton />
        ) : query.data?.data.items.length === 0 ? (
          <EmptyState message={emptyMessage()}>
            {filtered && (
              <Button variant="secondary" className={PILL} onClick={clear}>
                {t('state.clearFilters')}
              </Button>
            )}
          </EmptyState>
        ) : (
          <>
            {tab === 'purchases' ? (
              <PurchasesTable purchases={purchases.data?.data.items ?? []} />
            ) : tab === 'movements' ? (
              <MovementsTable movements={movements.data?.data.items ?? []} />
            ) : (
              <LevelsTable
                levels={levels.data?.data.items ?? []}
                canManage={canManage}
                onAdjust={openStockAdjust}
                onHistory={level =>
                  navigate({
                    to: '/stock',
                    search: { tab: 'movements', variant: level.variantId },
                  })
                }
              />
            )}
            <Pagination
              page={page}
              pageSize={PAGE_SIZE}
              total={total}
              onPage={next =>
                navigate({ to: '/stock', search: { ...search, page: next } })
              }
            />
          </>
        )}
      </Panel>
    </Page>
  )
}
