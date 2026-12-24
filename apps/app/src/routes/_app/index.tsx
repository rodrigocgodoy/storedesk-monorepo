import { useGetDashboard } from '@repo/api-client/hooks'
import { Button } from '@repo/ui/components/button'
import { cn } from '@repo/ui/lib/utils'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { ExternalLink, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { Attention } from '@/components/home/attention'
import { HourChart } from '@/components/home/hour-chart'
import { OpenRegisters } from '@/components/home/open-registers'
import { PaymentMix } from '@/components/home/payment-mix'
import { Summary } from '@/components/home/summary'
import { TopProducts } from '@/components/home/top-products'
import {
  ErrorState,
  Page,
  PageHead,
  Panel,
  PILL,
  TableSkeleton,
} from '@/components/page'
import { POS_URL } from '@/lib/config'
import { useDateFormat } from '@/lib/dates'
import { loadFailed } from '@/lib/load-failed'
import { useStoreRole } from '@/lib/use-store-role'
import { openStockEntry } from '@/stores/modals/open-modals'

const PERIODS = ['today', '7d', 'month'] as const

const searchSchema = z.object({
  period: z.enum(['7d', 'month']).optional().catch(undefined),
})

export const Route = createFileRoute('/_app/')({
  validateSearch: searchSchema,
  component: HomePage,
})

/** The home screen shows money and costs: cashiers only get the register. */
function HomePage() {
  const { canManage, isPending } = useStoreRole()

  if (isPending) {
    return (
      <Page>
        <Panel>
          <TableSkeleton />
        </Panel>
      </Page>
    )
  }
  return canManage ? <Dashboard /> : <CashierHome />
}

function OpenRegisterButton() {
  const { t } = useTranslation('backoffice')
  return (
    <Button asChild className={PILL}>
      <a href={POS_URL} target="_blank" rel="noreferrer">
        {t('nav.openRegister')}
        <ExternalLink aria-hidden className="size-4" />
      </a>
    </Button>
  )
}

function CashierHome() {
  const { t } = useTranslation('backoffice')
  return (
    <Page>
      <Panel className="grid justify-items-start gap-3 p-6">
        <h1 className="font-[640] text-lg tracking-[-0.03em]">
          {t('home.cashierTitle')}
        </h1>
        <p className="max-w-md text-muted-foreground text-sm">
          {t('home.cashierBody')}
        </p>
        <OpenRegisterButton />
      </Panel>
    </Page>
  )
}

function Dashboard() {
  const { t } = useTranslation('backoffice')
  const format = useDateFormat()
  const navigate = useNavigate()
  const period = Route.useSearch().period ?? 'today'
  const dashboard = useGetDashboard({ period })
  const data = dashboard.data?.data

  const subtitle = () => {
    if (!data) return undefined
    if (period === 'today') {
      return t('home.partial', {
        day: format.day(data.to, {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
        }),
        time: format.time(new Date(dashboard.dataUpdatedAt || Date.now())),
      })
    }
    return t('home.range', {
      from: format.day(data.from),
      to: format.day(data.to),
    })
  }

  return (
    <Page>
      <PageHead title={t(`home.title.${period}`)} subtitle={subtitle()}>
        <nav aria-label={t('home.period')} className="flex gap-1">
          {PERIODS.map(value => (
            <button
              key={value}
              type="button"
              aria-current={period === value ? 'page' : undefined}
              className={cn(
                'press h-9 rounded-full px-4 font-medium text-sm',
                period === value
                  ? 'bg-secondary text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
              onClick={() =>
                navigate({
                  to: '/',
                  search: { period: value === 'today' ? undefined : value },
                  replace: true,
                })
              }
            >
              {t(`home.periods.${value}`)}
            </button>
          ))}
        </nav>
        <Button className={PILL} onClick={() => openStockEntry()}>
          <Plus aria-hidden className="size-4" />
          {t('stock.entry.title')}
        </Button>
      </PageHead>

      {loadFailed(dashboard) ? (
        <Panel>
          <ErrorState onRetry={() => dashboard.refetch()} />
        </Panel>
      ) : !data ? (
        <Panel>
          <TableSkeleton />
        </Panel>
      ) : (
        <>
          {data.salesCount === 0 ? (
            <Panel className="flex flex-col items-center gap-3 px-4 py-10 text-center">
              <p className="text-muted-foreground">
                {t(`home.empty.${period}`)}
              </p>
              <OpenRegisterButton />
            </Panel>
          ) : (
            <>
              <Summary data={data} period={period} />
              <div className="grid gap-4 min-[1180px]:grid-cols-[1.6fr_1fr]">
                <HourChart
                  hours={data.salesByHour}
                  today={period === 'today'}
                />
                <PaymentMix methods={data.paymentMethods} />
              </div>
            </>
          )}
          <div className="grid items-start gap-4 min-[1180px]:grid-cols-[1fr_1.6fr]">
            <Attention lowStock={data.lowStock} from={data.from} />
            <div className="flex min-w-0 flex-col gap-4">
              {data.salesCount > 0 && (
                <TopProducts products={data.topProducts} />
              )}
              <OpenRegisters sessions={data.openCashSessions} />
            </div>
          </div>
        </>
      )}
    </Page>
  )
}
