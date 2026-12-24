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
import { createFileRoute, Link, Navigate } from '@tanstack/react-router'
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
import { useDebounced } from '@/lib/use-debounced'
import { useStoreRole } from '@/lib/use-store-role'
import { openSupplier } from '@/stores/modals/open-modals'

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

function SuppliersPage() {
  const { t } = useTranslation('backoffice')
  const { canManage, isPending } = useStoreRole()
  const [term, setTerm] = useState('')
  const [page, setPage] = useState(1)
  const q = useDebounced(term.trim()) || undefined
  const suppliers = useListSuppliers(
    { q, page, pageSize: PAGE_SIZE },
    { query: { enabled: canManage } },
  )
  const data = suppliers.data?.data

  if (!isPending && !canManage) return <Navigate to="/products" />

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

      <Panel>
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
                  {(['name', 'document', 'phone', 'email'] as const).map(
                    field => (
                      <TableHead key={field} className={TH}>
                        {t(`suppliers.fields.${field}`)}
                      </TableHead>
                    ),
                  )}
                  <TableHead className={TH}>
                    <span className="sr-only">{t('suppliers.edit')}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map(supplier => (
                  <TableRow key={supplier.id} className={TR}>
                    <TableCell className={TD}>
                      <span className="block max-w-[260px] truncate font-medium">
                        {supplier.name}
                      </span>
                      {supplier.notes && (
                        <span className="block max-w-[260px] truncate text-muted-foreground text-xs">
                          {supplier.notes}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className={cn(TD, 'whitespace-nowrap')}>
                      {formatDocument(supplier.document)}
                    </TableCell>
                    <TableCell className={cn(TD, 'whitespace-nowrap')}>
                      {supplier.phone ?? '—'}
                    </TableCell>
                    <TableCell className={TD}>
                      {supplier.email ?? '—'}
                    </TableCell>
                    <TableCell
                      className={cn(TD, 'whitespace-nowrap text-right text-xs')}
                    >
                      <Link
                        to="/products"
                        search={{ supplier: supplier.id }}
                        className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                      >
                        {t('suppliers.viewProducts')}
                      </Link>
                      <button
                        type="button"
                        className="press ml-3 font-medium underline-offset-4 hover:underline"
                        onClick={() => openSupplier(supplier)}
                      >
                        {t('suppliers.editShort')}
                      </button>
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
    </Page>
  )
}
