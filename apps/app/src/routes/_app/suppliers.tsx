import { useListSuppliers } from '@repo/api-client/hooks'
import { Button } from '@repo/ui/components/button'
import { Input } from '@repo/ui/components/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@repo/ui/components/table'
import { cn } from '@repo/ui/lib/utils'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EmptyState,
  ErrorState,
  Page,
  PageHead,
  Pagination,
  Panel,
  PILL,
  TableSkeleton,
  TD,
  TH,
  TR,
} from '@/components/page'
import { NoAccess } from '@/components/role-gate'
import { useDebounced } from '@/lib/use-debounced'
import { useStoreRole } from '@/lib/use-store-role'
import { openStockEntry, openSupplier } from '@/stores/modals/open-modals'

const PAGE_SIZE = 20

export const Route = createFileRoute('/_app/suppliers')({
  component: SuppliersPage,
})

/** 12345678000190 → 12.345.678/0001-90; 11 digits are formatted as CPF. */
function formatDocument(document: string | null) {
  if (!document) return '—'
  return document.length === 14
    ? document.replace(
        /^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,
        '$1.$2.$3/$4-$5',
      )
    : document.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')
}

/**
 * 5511999990101 → +55 (11) 99999-0101; 11999990101 → (11) 99999-0101.
 * Anything else is shown as stored.
 */
function formatPhone(digits: string | null) {
  if (!digits) return '—'
  return digits
    .replace(/^55(\d{2})(\d{4,5})(\d{4})$/, '+55 ($1) $2-$3')
    .replace(/^(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3')
}

function SuppliersPage() {
  const { t, i18n } = useTranslation('backoffice')
  const day = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
    dateStyle: 'short',
  })
  const [selectedId, setSelectedId] = useState<string>()
  const { canManage, isPending } = useStoreRole()
  const [term, setTerm] = useState('')
  const [page, setPage] = useState(1)
  const q = useDebounced(term.trim()) || undefined
  const suppliers = useListSuppliers(
    { q, page, pageSize: PAGE_SIZE },
    { query: { enabled: canManage } },
  )
  const data = suppliers.data?.data
  const selected =
    data?.items.find(item => item.id === selectedId) ?? data?.items[0]

  if (!isPending && !canManage) return <NoAccess reason="managerOnly" />

  const newSupplier = (
    <Button className={PILL} onClick={() => openSupplier()}>
      <Plus aria-hidden className="size-4" />
      {t('suppliers.new')}
    </Button>
  )

  return (
    <Page>
      <PageHead
        title={t('suppliers.title')}
        subtitle={data && t('suppliers.count', { count: data.total })}
      >
        {newSupplier}
      </PageHead>

      <div className="relative max-w-sm">
        <Search
          aria-hidden
          className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="search"
          aria-label={t('suppliers.search')}
          placeholder={t('suppliers.search')}
          className="bg-card pl-9"
          value={term}
          onChange={event => {
            setTerm(event.target.value)
            setPage(1)
          }}
        />
      </div>

      <div className="flex flex-col items-start gap-4 xl:flex-row">
        <Panel className="w-full min-w-0 xl:flex-1">
          {suppliers.isError ? (
            <ErrorState onRetry={() => suppliers.refetch()} />
          ) : !data ? (
            <TableSkeleton />
          ) : data.items.length === 0 ? (
            q ? (
              <EmptyState message={t('products.noResults')}>
                <Button
                  variant="secondary"
                  className={PILL}
                  onClick={() => setTerm('')}
                >
                  {t('state.clearFilters')}
                </Button>
              </EmptyState>
            ) : (
              <EmptyState message={t('suppliers.empty')}>
                {newSupplier}
              </EmptyState>
            )
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow className="border-border">
                    <TableHead className={TH}>
                      {t('suppliers.fields.name')}
                    </TableHead>
                    <TableHead className={TH}>
                      {t('suppliers.columns.contact')}
                    </TableHead>
                    <TableHead className={TH}>
                      {t('suppliers.fields.whatsapp')}
                    </TableHead>
                    <TableHead className={cn(TH, 'text-right')}>
                      {t('suppliers.columns.products')}
                    </TableHead>
                    <TableHead className={cn(TH, 'text-right')}>
                      {t('suppliers.columns.leadTime')}
                    </TableHead>
                    <TableHead className={TH}>
                      {t('suppliers.columns.lastPurchase')}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map(supplier => (
                    <TableRow
                      key={supplier.id}
                      className={cn(
                        TR,
                        'cursor-pointer',
                        supplier.id === selected?.id && 'bg-secondary',
                      )}
                      onClick={() => setSelectedId(supplier.id)}
                    >
                      <TableCell className={TD}>
                        <button
                          type="button"
                          aria-pressed={supplier.id === selected?.id}
                          className="block max-w-[220px] truncate text-left font-medium"
                        >
                          {supplier.name}
                        </button>
                      </TableCell>
                      <TableCell className={cn(TD, 'whitespace-nowrap')}>
                        {supplier.contactName ?? '—'}
                      </TableCell>
                      <TableCell className={cn(TD, 'whitespace-nowrap')}>
                        {formatPhone(supplier.whatsapp)}
                      </TableCell>
                      <TableCell className={cn(TD, 'text-right')}>
                        {supplier.productsCount}
                      </TableCell>
                      <TableCell
                        className={cn(TD, 'whitespace-nowrap text-right')}
                      >
                        {supplier.leadTimeDays === null
                          ? '—'
                          : t('suppliers.leadDays', {
                              count: supplier.leadTimeDays,
                            })}
                      </TableCell>
                      <TableCell
                        className={cn(
                          TD,
                          'whitespace-nowrap text-muted-foreground',
                        )}
                      >
                        {supplier.lastPurchaseAt
                          ? day.format(new Date(supplier.lastPurchaseAt))
                          : t('suppliers.never')}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Pagination
                page={page}
                pageSize={PAGE_SIZE}
                total={data.total}
                onPage={setPage}
              />
            </>
          )}
        </Panel>
        {selected && (
          <Panel className="flex w-full flex-col gap-4 p-5 xl:w-[340px] xl:shrink-0">
            <header className="flex items-center justify-between gap-3">
              <h2 className="truncate font-[640]">{selected.name}</h2>
              <Button
                variant="secondary"
                className="press h-8 rounded-full px-3 text-xs"
                onClick={() => openSupplier(selected)}
              >
                {t('suppliers.editShort')}
              </Button>
            </header>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              {(
                [
                  ['document', formatDocument(selected.document)],
                  ['contactName', selected.contactName ?? '—'],
                  ['whatsapp', formatPhone(selected.whatsapp)],
                  ['phone', selected.phone ?? '—'],
                  ['email', selected.email ?? '—'],
                  [
                    'leadTimeDays',
                    selected.leadTimeDays === null
                      ? '—'
                      : t('suppliers.leadDays', {
                          count: selected.leadTimeDays,
                        }),
                  ],
                ] as const
              ).map(([field, value]) => (
                <div key={field} className="contents">
                  <dt className="text-muted-foreground">
                    {field === 'leadTimeDays'
                      ? t('suppliers.columns.leadTime')
                      : t(`suppliers.fields.${field}`)}
                  </dt>
                  <dd className="min-w-0 break-words">{value}</dd>
                </div>
              ))}
            </dl>
            {selected.notes && (
              <p className="text-muted-foreground text-xs">{selected.notes}</p>
            )}
            <div className="flex flex-col gap-2">
              <Button
                className="press h-[38px] rounded-full"
                onClick={() => openStockEntry(selected.id)}
              >
                {t('suppliers.panel.entry')}
              </Button>
              <Link
                to="/products"
                search={{ supplier: selected.id }}
                className="press inline-flex h-[38px] items-center justify-center rounded-full bg-secondary font-medium text-sm"
              >
                {t('suppliers.panel.products')}
              </Link>
            </div>
          </Panel>
        )}
      </div>
    </Page>
  )
}
