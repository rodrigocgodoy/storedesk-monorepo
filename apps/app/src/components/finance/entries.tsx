import {
  useCancelFinancialEntry,
  useListFinancialCategories,
  useListFinancialEntries,
} from '@repo/api-client/hooks'
import { Button } from '@repo/ui/components/button'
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
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { DateField } from '@/components/finance/date-field'
import {
  type Direction,
  type Entry,
  EntryForm,
} from '@/components/finance/entry-form'
import { SettleForm } from '@/components/finance/settle-form'
import {
  EmptyState,
  ErrorState,
  Pagination,
  Panel,
  PILL,
  TableSkeleton,
  Tag,
  TD,
  TH,
  TR,
} from '@/components/page'
import { SideSheet } from '@/components/side-sheet'
import { errorMessage } from '@/lib/api-error'
import { useDateFormat } from '@/lib/dates'
import { useReloadFinance } from '@/lib/finance'
import { loadFailed } from '@/lib/load-failed'
import { formatCents } from '@/lib/money'

const PAGE_SIZE = 20

export interface EntryFilters {
  direction?: Direction
  status?: 'PAID' | 'CANCELLED' | 'ALL'
  overdue?: boolean
  category?: string
  from?: string
  to?: string
  page?: number
}

type Action =
  | { type: 'new' }
  | { type: 'edit' | 'settle' | 'cancel'; entry: Entry }

export function Entries({
  filters,
  onFilters,
}: {
  filters: EntryFilters
  onFilters: (patch: EntryFilters) => void
}) {
  const { t } = useTranslation('backoffice')
  const format = useDateFormat()
  const reload = useReloadFinance()
  const cancel = useCancelFinancialEntry()
  const [action, setAction] = useState<Action>()
  const direction = filters.direction ?? 'PAYABLE'
  const page = filters.page ?? 1
  const query = useListFinancialEntries({
    page,
    pageSize: PAGE_SIZE,
    direction,
    // Open entries are what somebody has to act on: the default.
    status: filters.status === 'ALL' ? undefined : (filters.status ?? 'OPEN'),
    overdue: filters.overdue ? 'true' : undefined,
    categoryId: filters.category,
    dueFrom: filters.from,
    dueTo: filters.to,
  })
  const categories = useListFinancialCategories({
    kind: direction === 'PAYABLE' ? 'EXPENSE' : 'INCOME',
    includeArchived: 'true',
  })
  const data = query.data?.data
  const filtered = !!(
    filters.status ||
    filters.overdue ||
    filters.category ||
    filters.from ||
    filters.to
  )
  const change = (patch: EntryFilters) =>
    onFilters({ page: undefined, ...patch })
  const close = () => setAction(undefined)

  async function confirmCancel(entry: Entry) {
    try {
      await cancel.mutateAsync({ entryId: entry.id })
      toast.success(t('finance.entries.cancelled'))
    } catch (error) {
      toast.error(errorMessage(error, t('state.saveError')))
    }
    await reload()
    close()
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {(['PAYABLE', 'RECEIVABLE'] as const).map(item => (
          <Button
            key={item}
            variant={item === direction ? 'secondary' : 'ghost'}
            className={PILL}
            aria-pressed={item === direction}
            onClick={() => change({ direction: item, category: undefined })}
          >
            {t(`finance.entries.direction.${item}`)}
          </Button>
        ))}
        <span className="w-48">
          <NativeSelect
            aria-label={t('finance.entries.status')}
            value={filters.status ?? ''}
            onChange={event =>
              change({
                status: (event.target.value ||
                  undefined) as EntryFilters['status'],
              })
            }
          >
            <option value="">{t('finance.entries.statuses.OPEN')}</option>
            <option value="PAID">
              {t(
                direction === 'PAYABLE'
                  ? 'finance.entries.statuses.PAID'
                  : 'finance.entries.receivedPlural',
              )}
            </option>
            <option value="CANCELLED">
              {t('finance.entries.statuses.CANCELLED')}
            </option>
            <option value="ALL">{t('finance.entries.statuses.ALL')}</option>
          </NativeSelect>
        </span>
        <span className="w-48">
          <NativeSelect
            aria-label={t('finance.entries.category')}
            value={filters.category ?? ''}
            onChange={event =>
              change({ category: event.target.value || undefined })
            }
          >
            <option value="">{t('finance.entries.allCategories')}</option>
            {categories.data?.data.items.map(item => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </NativeSelect>
        </span>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={!!filters.overdue}
            onChange={event =>
              change({ overdue: event.target.checked || undefined })
            }
          />
          {t('finance.entries.onlyOverdue')}
        </label>
        <span className="flex flex-wrap items-center gap-2">
          {(['from', 'to'] as const).map(key => (
            <DateField
              key={key}
              label={t(`finance.entries.${key}`)}
              value={filters[key] ?? ''}
              onChange={value => change({ [key]: value })}
            />
          ))}
        </span>
        <Button
          className={cn(PILL, 'ml-auto')}
          onClick={() => setAction({ type: 'new' })}
        >
          <Plus aria-hidden className="size-4" />
          {t(`finance.entries.new.${direction}`)}
        </Button>
      </div>

      <Panel>
        {loadFailed(query) ? (
          <ErrorState onRetry={() => query.refetch()} />
        ) : !data ? (
          <TableSkeleton />
        ) : data.items.length === 0 ? (
          <EmptyState
            message={t(
              filtered ? 'finance.entries.noResults' : 'finance.entries.empty',
            )}
          />
        ) : (
          <>
            <p className="px-4 py-3 text-muted-foreground text-xs">
              {t('finance.entries.total', {
                value: formatCents(data.amountCents),
              })}
            </p>
            <Table>
              <TableHeader>
                <TableRow className="border-border">
                  <TableHead className={TH}>
                    {t('finance.entries.description')}
                  </TableHead>
                  <TableHead className={TH}>
                    {t('finance.entries.dueDate')}
                  </TableHead>
                  <TableHead className={cn(TH, 'text-right')}>
                    {t('finance.entries.amount')}
                  </TableHead>
                  <TableHead className={TH}>
                    {t('finance.entries.status')}
                  </TableHead>
                  <TableHead className={TH}>
                    <span className="sr-only">
                      {t('finance.entries.actions')}
                    </span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map(entry => (
                  <TableRow key={entry.id} className={TR}>
                    <TableCell className={TD}>
                      <span className="block font-medium">
                        {entry.description}
                      </span>
                      <span className="block text-muted-foreground text-xs">
                        {[entry.categoryName, entry.supplierName]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </TableCell>
                    <TableCell className={cn(TD, 'whitespace-nowrap')}>
                      {format.day(entry.dueDate, {
                        day: '2-digit',
                        month: '2-digit',
                        year: '2-digit',
                      })}
                    </TableCell>
                    <TableCell
                      className={cn(TD, 'whitespace-nowrap text-right')}
                    >
                      <Money
                        cents={entry.paidAmountCents ?? entry.amountCents}
                      />
                      {entry.paidAmountCents != null &&
                        entry.paidAmountCents !== entry.amountCents && (
                          <span className="block text-muted-foreground text-xs">
                            {t('finance.entries.original', {
                              amount: formatCents(entry.amountCents),
                            })}
                          </span>
                        )}
                    </TableCell>
                    <TableCell className={TD}>
                      <Tag
                        tone={
                          entry.overdue
                            ? 'danger'
                            : entry.status === 'PAID'
                              ? 'success'
                              : entry.status === 'OPEN'
                                ? 'warning'
                                : 'muted'
                        }
                      >
                        {t(
                          entry.overdue
                            ? 'finance.entries.overdue'
                            : entry.status === 'PAID' &&
                                entry.direction === 'RECEIVABLE'
                              ? 'finance.entries.received'
                              : `finance.entries.state.${entry.status}`,
                        )}
                      </Tag>
                    </TableCell>
                    <TableCell className={cn(TD, 'text-right')}>
                      <span className="flex justify-end gap-1">
                        {entry.status === 'OPEN' && (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              className="press rounded-full"
                              onClick={() =>
                                setAction({ type: 'settle', entry })
                              }
                            >
                              {t(`finance.entries.settle.${entry.direction}`)}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="press rounded-full"
                              onClick={() => setAction({ type: 'edit', entry })}
                            >
                              {t('finance.entries.edit')}
                            </Button>
                          </>
                        )}
                        {entry.status !== 'CANCELLED' && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="press rounded-full"
                            onClick={() => setAction({ type: 'cancel', entry })}
                          >
                            {t('finance.entries.cancel')}
                          </Button>
                        )}
                      </span>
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

      <SideSheet
        open={!!action}
        onClose={close}
        title={
          !action
            ? ''
            : action.type === 'new'
              ? t(`finance.entries.new.${direction}`)
              : t(`finance.entries.titles.${action.type}`)
        }
        description={
          action && action.type !== 'new'
            ? `${action.entry.description} · ${formatCents(action.entry.amountCents)}`
            : t('finance.entries.newDescription')
        }
      >
        {action?.type === 'new' && (
          <EntryForm direction={direction} onDone={close} />
        )}
        {action?.type === 'edit' && (
          <EntryForm
            direction={action.entry.direction}
            entry={action.entry}
            onDone={close}
          />
        )}
        {action?.type === 'settle' && (
          <SettleForm entry={action.entry} onDone={close} />
        )}
        {action?.type === 'cancel' && (
          <div className="flex flex-col gap-4 p-5">
            <p className="text-sm">
              {t(
                action.entry.status === 'PAID'
                  ? 'finance.entries.cancelPaidText'
                  : 'finance.entries.cancelText',
              )}
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" className={PILL} onClick={close}>
                {t('finance.entries.keep')}
              </Button>
              <Button
                variant="destructive"
                className={PILL}
                disabled={cancel.isPending}
                onClick={() => confirmCancel(action.entry)}
              >
                {t('finance.entries.confirmCancel')}
              </Button>
            </div>
          </div>
        )}
      </SideSheet>
    </>
  )
}
