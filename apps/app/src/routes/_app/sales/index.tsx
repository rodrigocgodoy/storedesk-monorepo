import { useListRegisters, useListSales } from '@repo/api-client/hooks'
import { Button } from '@repo/ui/components/button'
import { Input } from '@repo/ui/components/input'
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
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Search, X } from 'lucide-react'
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
  Tag,
  TD,
  TH,
  TR,
} from '@/components/page'
import { RoleGate } from '@/components/role-gate'
import { ReviewForm } from '@/components/sales/review-form'
import { SaleTags } from '@/components/sales/sale-tags'
import { SideSheet } from '@/components/side-sheet'
import { dayBound, useDateFormat } from '@/lib/dates'
import { useDebounced } from '@/lib/use-debounced'

const PAGE_SIZE = 20

const searchSchema = z.object({
  tab: z.enum(['review']).optional().catch(undefined),
  q: z.string().optional().catch(undefined),
  status: z.enum(['COMPLETED', 'CANCELLED']).optional().catch(undefined),
  session: z.string().optional().catch(undefined),
  register: z.string().optional().catch(undefined),
  method: z
    .enum(['CASH', 'PIX', 'DEBIT_CARD', 'CREDIT_CARD'])
    .optional()
    .catch(undefined),
  from: z.string().optional().catch(undefined),
  to: z.string().optional().catch(undefined),
  page: z.number().int().min(1).optional().catch(undefined),
})

type SalesSearch = z.infer<typeof searchSchema>

export const Route = createFileRoute('/_app/sales/')({
  validateSearch: searchSchema,
  component: () => (
    <RoleGate allow="manager">
      <SalesPage />
    </RoleGate>
  ),
})

function SalesPage() {
  const { t } = useTranslation('backoffice')
  const format = useDateFormat()
  const search = Route.useSearch()
  const navigate = useNavigate()
  const page = search.page ?? 1
  const reviewing = search.tab === 'review'
  const [selected, setSelected] = useState<string>()

  function update(patch: Partial<SalesSearch>) {
    navigate({
      to: '/sales',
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

  const sales = useListSales({
    page,
    pageSize: PAGE_SIZE,
    q: search.q,
    status: search.status,
    cashSessionId: search.session,
    registerId: search.register,
    paymentMethod: search.method,
    needsReview: reviewing ? 'true' : undefined,
    from: dayBound(search.from, '00:00:00'),
    to: dayBound(search.to, '23:59:59.999'),
  })
  const registers = useListRegisters()
  const pending = useListSales({ needsReview: 'true', pageSize: 1 })

  const items = sales.data?.data.items ?? []
  const total = sales.data?.data.total ?? 0
  const filtered = !!(
    search.q ||
    search.status ||
    search.session ||
    search.register ||
    search.method ||
    search.from ||
    search.to
  )
  const current = items.find(sale => sale.id === selected)

  const tabs = [
    { tab: undefined, label: t('sales.tabs.all') },
    {
      tab: 'review' as const,
      label: t('sales.tabs.review'),
      badge: pending.data?.data.total,
    },
  ]

  return (
    <Page>
      <PageHead title={t('sales.title')} subtitle={t('sales.subtitle')} />

      <div className="flex flex-wrap items-center gap-2">
        <nav aria-label={t('sales.title')} className="flex gap-1">
          {tabs.map(item => (
            <button
              key={item.label}
              type="button"
              aria-current={search.tab === item.tab ? 'page' : undefined}
              className={cn(
                'press h-9 rounded-full px-4 font-medium text-sm',
                search.tab === item.tab
                  ? 'bg-secondary text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
              onClick={() => {
                setTerm('')
                navigate({ to: '/sales', search: { tab: item.tab } })
              }}
            >
              {item.label}
              {!!item.badge && (
                <span className="ml-1.5 text-warning">{item.badge}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          {search.session && (
            <button
              type="button"
              className="press inline-flex h-9 items-center gap-1.5 rounded-full bg-secondary px-3 text-sm"
              onClick={() => update({ session: undefined })}
            >
              {t('sales.oneSession')}
              <X aria-hidden className="size-3.5" />
            </button>
          )}
          <div className="relative w-36">
            <Search
              aria-hidden
              className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="search"
              aria-label={t('sales.findCode')}
              placeholder={t('sales.findCode')}
              className="bg-card pl-9"
              value={term}
              onChange={event => setTerm(event.target.value)}
            />
          </div>
          {!reviewing && (
            <span className="w-36">
              <NativeSelect
                aria-label={t('sales.columns.status')}
                value={search.status ?? ''}
                onChange={e =>
                  update({
                    status: (e.target.value ||
                      undefined) as SalesSearch['status'],
                  })
                }
              >
                <option value="">{t('sales.allStatus')}</option>
                <option value="COMPLETED">{t('sales.status.COMPLETED')}</option>
                <option value="CANCELLED">{t('sales.status.CANCELLED')}</option>
              </NativeSelect>
            </span>
          )}
          <span className="w-36">
            <NativeSelect
              aria-label={t('sales.register')}
              value={search.register ?? ''}
              onChange={e => update({ register: e.target.value || undefined })}
            >
              <option value="">{t('sales.allRegisters')}</option>
              {registers.data?.data.items.map(register => (
                <option key={register.id} value={register.id}>
                  {register.name}
                </option>
              ))}
            </NativeSelect>
          </span>
          <span className="w-36">
            <NativeSelect
              aria-label={t('sales.method')}
              value={search.method ?? ''}
              onChange={e =>
                update({
                  method: (e.target.value ||
                    undefined) as SalesSearch['method'],
                })
              }
            >
              <option value="">{t('sales.allMethods')}</option>
              {(['CASH', 'PIX', 'DEBIT_CARD', 'CREDIT_CARD'] as const).map(
                method => (
                  <option key={method} value={method}>
                    {t(`paymentMethods.${method}`)}
                  </option>
                ),
              )}
            </NativeSelect>
          </span>
          {(['from', 'to'] as const).map(bound => (
            <span
              key={bound}
              className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-muted-foreground text-xs"
            >
              <span aria-hidden>{t(`stock.${bound}`)}</span>
              <Input
                type="date"
                aria-label={t(`stock.${bound}`)}
                className="w-[8.75rem] bg-card"
                value={search[bound] ?? ''}
                onChange={e => update({ [bound]: e.target.value || undefined })}
              />
            </span>
          ))}
        </div>
      </div>

      <Panel>
        {sales.isError ? (
          <ErrorState onRetry={() => sales.refetch()} />
        ) : sales.isPending ? (
          <TableSkeleton />
        ) : items.length === 0 ? (
          <EmptyState
            message={
              filtered || page > 1
                ? t('products.noResults')
                : t(reviewing ? 'sales.emptyReview' : 'sales.empty')
            }
          >
            {(filtered || page > 1) && (
              <Button
                variant="secondary"
                className={PILL}
                onClick={() => {
                  setTerm('')
                  navigate({ to: '/sales', search: { tab: search.tab } })
                }}
              >
                {t('state.clearFilters')}
              </Button>
            )}
          </EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className={TR}>
                <TableHead className={TH}>{t('sales.columns.code')}</TableHead>
                <TableHead className={TH}>{t('sales.columns.when')}</TableHead>
                <TableHead className={TH}>
                  {t('sales.columns.operator')}
                </TableHead>
                <TableHead className={TH}>
                  {t('sales.columns.register')}
                </TableHead>
                <TableHead className={TH}>
                  {t('sales.columns.payment')}
                </TableHead>
                {reviewing ? (
                  <TableHead className={TH}>
                    {t('sales.columns.reasons')}
                  </TableHead>
                ) : (
                  <>
                    <TableHead className={cn(TH, 'text-right')}>
                      {t('sales.columns.items')}
                    </TableHead>
                    <TableHead className={TH}>
                      {t('sales.columns.status')}
                    </TableHead>
                  </>
                )}
                <TableHead className={cn(TH, 'text-right')}>
                  {t('sales.columns.total')}
                </TableHead>
                {reviewing && <TableHead className={TH} />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map(sale => (
                <TableRow key={sale.id} className={TR}>
                  <TableCell className={TD}>
                    <Link
                      to="/sales/$saleId"
                      params={{ saleId: sale.id }}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {sale.code}
                    </Link>
                    {reviewing && sale.status === 'CANCELLED' && (
                      <span className="ml-2">
                        <Tag tone="danger">{t('sales.status.CANCELLED')}</Tag>
                      </span>
                    )}
                  </TableCell>
                  <TableCell className={cn(TD, 'whitespace-nowrap')}>
                    {format.dateTime(sale.occurredAt)}
                  </TableCell>
                  <TableCell className={TD}>{sale.cashierName}</TableCell>
                  <TableCell className={TD}>{sale.registerCode}</TableCell>
                  <TableCell className={cn(TD, 'whitespace-normal')}>
                    {sale.paymentMethods
                      .map(method => t(`paymentMethods.${method}`))
                      .join(', ') || '—'}
                  </TableCell>
                  {reviewing ? (
                    <TableCell className={cn(TD, 'whitespace-normal')}>
                      <span className="flex flex-wrap gap-1">
                        {sale.reviewReasons?.map(reason => (
                          <Tag key={reason} tone="warning">
                            {t(`sales.reasons.${reason}`)}
                          </Tag>
                        ))}
                      </span>
                    </TableCell>
                  ) : (
                    <>
                      <TableCell className={cn(TD, 'text-right tabular-nums')}>
                        {sale.itemsCount}
                      </TableCell>
                      <TableCell className={TD}>
                        <SaleTags sale={sale} />
                      </TableCell>
                    </>
                  )}
                  <TableCell className={cn(TD, 'text-right tabular-nums')}>
                    <Money cents={sale.totalCents} />
                  </TableCell>
                  {reviewing && (
                    <TableCell className={cn(TD, 'text-right')}>
                      <Button
                        variant="secondary"
                        size="sm"
                        className="press rounded-full"
                        onClick={() => setSelected(sale.id)}
                      >
                        {t('sales.review.action')}
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pagination
          page={page}
          pageSize={PAGE_SIZE}
          total={total}
          onPage={next => update({ page: next })}
        />
      </Panel>

      <SideSheet
        open={!!current}
        onClose={() => setSelected(undefined)}
        title={t('sales.review.title', { code: current?.code ?? '' })}
        description={t('sales.review.description')}
      >
        {current && (
          <div className="flex flex-col gap-4 overflow-y-auto p-5">
            {current.status === 'CANCELLED' && (
              <p>
                <Tag tone="danger">{t('sales.status.CANCELLED')}</Tag>
              </p>
            )}
            <ul className="flex flex-col gap-2 text-sm">
              {current.reviewReasons?.map(reason => (
                <li key={reason}>
                  <p className="font-medium">{t(`sales.reasons.${reason}`)}</p>
                  <p className="text-muted-foreground text-xs">
                    {t(`sales.reasonHelp.${reason}`)}
                  </p>
                </li>
              ))}
            </ul>
            <Link
              to="/sales/$saleId"
              params={{ saleId: current.id }}
              className="text-sm underline underline-offset-4"
            >
              {t('sales.review.open')}
            </Link>
            <ReviewForm
              key={current.id}
              saleId={current.id}
              onDone={() => setSelected(undefined)}
            />
          </div>
        )}
      </SideSheet>
    </Page>
  )
}
