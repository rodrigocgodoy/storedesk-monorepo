import { useListCashSessions, useListRegisters } from '@repo/api-client/hooks'
import { Button } from '@repo/ui/components/button'
import { Input } from '@repo/ui/components/input'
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
  TD,
  TH,
  TR,
} from '@/components/page'
import { Difference } from '@/components/registers/difference'
import { RoleGate } from '@/components/role-gate'
import { dayBound, useDateFormat } from '@/lib/dates'
import { formatCents } from '@/lib/money'

const PAGE_SIZE = 20

const searchSchema = z.object({
  register: z.string().optional().catch(undefined),
  status: z.enum(['OPEN', 'CLOSED']).optional().catch(undefined),
  differences: z.boolean().optional().catch(undefined),
  from: z.string().optional().catch(undefined),
  to: z.string().optional().catch(undefined),
  page: z.number().int().min(1).optional().catch(undefined),
})

type RegistersSearch = z.infer<typeof searchSchema>

export const Route = createFileRoute('/_app/registers/')({
  validateSearch: searchSchema,
  component: () => (
    <RoleGate allow="manager">
      <RegistersPage />
    </RoleGate>
  ),
})

const money = (cents: number | null | undefined) =>
  cents === null || cents === undefined ? '—' : formatCents(cents)

function RegistersPage() {
  const { t } = useTranslation('backoffice')
  const format = useDateFormat()
  const search = Route.useSearch()
  const navigate = useNavigate()
  const page = search.page ?? 1

  function update(patch: Partial<RegistersSearch>) {
    navigate({
      to: '/registers',
      search: { ...search, page: undefined, ...patch },
      replace: true,
    })
  }

  const sessions = useListCashSessions({
    page,
    pageSize: PAGE_SIZE,
    registerId: search.register,
    status: search.status,
    onlyDifferences: search.differences ? 'true' : undefined,
    from: dayBound(search.from, '00:00:00'),
    to: dayBound(search.to, '23:59:59.999'),
  })
  const registers = useListRegisters()
  const items = sessions.data?.data.items ?? []
  const filtered = !!(
    search.register ||
    search.status ||
    search.differences ||
    search.from ||
    search.to
  )

  return (
    <Page>
      <PageHead
        title={t('registers.title')}
        subtitle={t('registers.subtitle')}
      />

      <div className="flex flex-wrap items-center justify-end gap-2">
        <label className="mr-auto flex h-9 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={!!search.differences}
            onChange={e =>
              update({ differences: e.target.checked || undefined })
            }
          />
          {t('registers.onlyDifferences')}
        </label>
        <span className="w-44">
          <NativeSelect
            aria-label={t('registers.columns.register')}
            value={search.register ?? ''}
            onChange={e => update({ register: e.target.value || undefined })}
          >
            <option value="">{t('registers.allRegisters')}</option>
            {registers.data?.data.items.map(register => (
              <option key={register.id} value={register.id}>
                {register.name}
              </option>
            ))}
          </NativeSelect>
        </span>
        <span className="w-40">
          <NativeSelect
            aria-label={t('registers.columns.status')}
            value={search.status ?? ''}
            onChange={e =>
              update({
                status: (e.target.value ||
                  undefined) as RegistersSearch['status'],
              })
            }
          >
            <option value="">{t('sales.allStatus')}</option>
            <option value="OPEN">{t('registers.status.OPEN')}</option>
            <option value="CLOSED">{t('registers.status.CLOSED')}</option>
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
              onChange={e => update({ [bound]: e.target.value || undefined })}
            />
          </span>
        ))}
      </div>

      <Panel>
        {sessions.isError ? (
          <ErrorState onRetry={() => sessions.refetch()} />
        ) : sessions.isPending ? (
          <TableSkeleton />
        ) : items.length === 0 ? (
          <EmptyState
            message={t(
              filtered || page > 1 ? 'products.noResults' : 'registers.empty',
            )}
          >
            {(filtered || page > 1) && (
              <Button
                variant="secondary"
                className={PILL}
                onClick={() => navigate({ to: '/registers', search: {} })}
              >
                {t('state.clearFilters')}
              </Button>
            )}
          </EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className={TR}>
                <TableHead className={TH}>
                  {t('registers.columns.register')}
                </TableHead>
                <TableHead className={TH}>
                  {t('registers.columns.opened')}
                </TableHead>
                <TableHead className={TH}>
                  {t('registers.columns.closed')}
                </TableHead>
                <TableHead className={cn(TH, 'text-right')}>
                  {t('registers.columns.expected')}
                </TableHead>
                <TableHead className={cn(TH, 'text-right')}>
                  {t('registers.columns.counted')}
                </TableHead>
                <TableHead className={TH}>
                  {t('registers.columns.difference')}
                </TableHead>
                <TableHead className={cn(TH, 'text-right')}>
                  {t('registers.columns.grossProfit')}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map(session => (
                <TableRow key={session.id} className={TR}>
                  <TableCell className={TD}>
                    <Link
                      to="/registers/$sessionId"
                      params={{ sessionId: session.id }}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {session.registerName}
                    </Link>
                    <p className="text-muted-foreground text-xs">
                      {session.openedBy.name}
                    </p>
                  </TableCell>
                  <TableCell className={cn(TD, 'whitespace-nowrap')}>
                    {format.dateTime(session.openedAt)}
                  </TableCell>
                  <TableCell className={cn(TD, 'whitespace-nowrap')}>
                    {session.closedAt
                      ? format.dateTime(session.closedAt)
                      : t('registers.status.OPEN')}
                  </TableCell>
                  <TableCell className={cn(TD, 'text-right tabular-nums')}>
                    {money(session.expectedCents)}
                  </TableCell>
                  <TableCell className={cn(TD, 'text-right tabular-nums')}>
                    {money(session.countedCents)}
                  </TableCell>
                  <TableCell className={TD}>
                    <Difference cents={session.differenceCents} />
                  </TableCell>
                  <TableCell className={cn(TD, 'text-right tabular-nums')}>
                    {money(session.grossProfitCents)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pagination
          page={page}
          pageSize={PAGE_SIZE}
          total={sessions.data?.data.total ?? 0}
          onPage={next => update({ page: next })}
        />
      </Panel>
    </Page>
  )
}
