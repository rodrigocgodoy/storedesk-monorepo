import { useGetProductProfit } from '@repo/api-client/hooks'
import { Money } from '@repo/ui/components/money'
import { NativeSelect } from '@repo/ui/components/native-select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@repo/ui/components/table'
import { cn } from '@repo/ui/lib/utils'
import { useTranslation } from 'react-i18next'
import { DateField } from '@/components/finance/date-field'
import {
  EmptyState,
  ErrorState,
  Pagination,
  Panel,
  TableSkeleton,
  Tag,
  TD,
  TH,
  Thumb,
  TR,
} from '@/components/page'
import { localDay } from '@/lib/finance'
import { loadFailed } from '@/lib/load-failed'
import { formatQuantity } from '@/lib/money'

const PAGE_SIZE = 20
const SORTS = ['profit', 'revenue', 'quantity'] as const

export interface ProfitFilters {
  from?: string
  to?: string
  sort?: (typeof SORTS)[number]
  page?: number
}

export function ProductProfit({
  filters,
  onFilters,
}: {
  filters: ProfitFilters
  onFilters: (patch: ProfitFilters) => void
}) {
  const { t } = useTranslation('backoffice')
  const from = filters.from ?? `${localDay().slice(0, 8)}01`
  const to = filters.to ?? localDay()
  const page = filters.page ?? 1
  const sort = filters.sort ?? 'profit'
  const query = useGetProductProfit(
    { from, to, sortBy: sort, page, pageSize: PAGE_SIZE },
    { query: { enabled: from <= to } },
  )
  const data = query.data?.data

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        {(
          [
            ['from', from],
            ['to', to],
          ] as const
        ).map(([key, value]) => (
          <DateField
            key={key}
            label={t(`finance.entries.${key}`)}
            value={value}
            onChange={next => onFilters({ [key]: next, page: undefined })}
          />
        ))}
        <span className="w-48">
          <NativeSelect
            aria-label={t('finance.products.sortBy')}
            value={sort}
            onChange={event =>
              onFilters({
                sort: event.target.value as ProfitFilters['sort'],
                page: undefined,
              })
            }
          >
            {SORTS.map(item => (
              <option key={item} value={item}>
                {t(`finance.products.sorts.${item}`)}
              </option>
            ))}
          </NativeSelect>
        </span>
      </div>
      <Panel>
        {from > to ? (
          <EmptyState message={t('finance.products.invalidRange')} />
        ) : loadFailed(query) ? (
          <ErrorState onRetry={() => query.refetch()} />
        ) : !data ? (
          <TableSkeleton />
        ) : data.items.length === 0 ? (
          <EmptyState message={t('finance.products.empty')} />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow className="border-border">
                  <TableHead className={TH}>
                    {t('finance.products.product')}
                  </TableHead>
                  {(
                    ['quantity', 'revenue', 'cogs', 'profit', 'margin'] as const
                  ).map(column => (
                    <TableHead key={column} className={cn(TH, 'text-right')}>
                      {t(`finance.products.columns.${column}`)}
                    </TableHead>
                  ))}
                  <TableHead className={cn(TH, 'text-right')}>
                    {t('home.columns.stock')}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map(item => (
                  <TableRow key={item.productId} className={TR}>
                    <TableCell className={cn(TD, 'whitespace-normal')}>
                      <span className="flex items-center gap-2.5">
                        <Thumb src={item.imageUrl} className="size-8" />
                        {item.productName}
                      </span>
                    </TableCell>
                    <TableCell className={cn(TD, 'text-right')}>
                      {formatQuantity(item.quantityMilli)}
                      {item.unit === 'KG' && ' kg'}
                    </TableCell>
                    {[
                      item.revenueCents,
                      item.cogsCents,
                      item.grossProfitCents,
                    ].map((value, column) => (
                      <TableCell
                        // biome-ignore lint/suspicious/noArrayIndexKey: fixed columns
                        key={column}
                        className={cn(
                          TD,
                          'whitespace-nowrap text-right tabular-nums',
                          value < 0 && 'text-destructive',
                        )}
                      >
                        <Money cents={value} />
                      </TableCell>
                    ))}
                    <TableCell className={cn(TD, 'text-right')}>
                      {item.cogsCents === 0 && item.revenueCents > 0 ? (
                        <Tag tone="warning">{t('finance.products.noCost')}</Tag>
                      ) : item.marginBps === null ? (
                        '—'
                      ) : (
                        `${(item.marginBps / 100).toLocaleString()}%`
                      )}
                    </TableCell>
                    <TableCell className={cn(TD, 'text-right tabular-nums')}>
                      {formatQuantity(item.stockQuantityMilli)}
                      {item.unit === 'KG' && ' kg'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <Pagination
              page={page}
              pageSize={PAGE_SIZE}
              total={data.total}
              onPage={next => onFilters({ page: next })}
            />
          </>
        )}
      </Panel>
    </>
  )
}
