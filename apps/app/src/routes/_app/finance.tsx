import { Button } from '@repo/ui/components/button'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { CardFees } from '@/components/finance/card-fees'
import { CashFlow } from '@/components/finance/cash-flow'
import { Categories } from '@/components/finance/categories'
import { Entries } from '@/components/finance/entries'
import { MonthView } from '@/components/finance/month-view'
import { ProductProfit } from '@/components/finance/product-profit'
import { Page, PageHead, PILL } from '@/components/page'
import { RoleGate } from '@/components/role-gate'
import { localDay } from '@/lib/finance'
import { useStoreRole } from '@/lib/use-store-role'

const TABS = ['month', 'entries', 'flow', 'products', 'settings'] as const

const text = z.string().optional().catch(undefined)

const searchSchema = z.object({
  tab: z.enum(TABS).optional().catch(undefined),
  month: z
    .string()
    .regex(/^20\d{2}-(0[1-9]|1[0-2])$/)
    .optional()
    .catch(undefined),
  direction: z.enum(['PAYABLE', 'RECEIVABLE']).optional().catch(undefined),
  status: z.enum(['PAID', 'CANCELLED', 'ALL']).optional().catch(undefined),
  overdue: z.boolean().optional().catch(undefined),
  category: text,
  from: text,
  to: text,
  sort: z.enum(['profit', 'revenue', 'quantity']).optional().catch(undefined),
  page: z.number().int().min(1).optional().catch(undefined),
})

type FinanceSearch = z.infer<typeof searchSchema>

export const Route = createFileRoute('/_app/finance')({
  validateSearch: searchSchema,
  component: () => (
    <RoleGate allow="manager">
      <FinancePage />
    </RoleGate>
  ),
})

function FinancePage() {
  const { t } = useTranslation('backoffice')
  const { isOwner } = useStoreRole()
  const search = Route.useSearch()
  const navigate = useNavigate()
  const tab = search.tab ?? 'month'

  const update = (patch: Partial<FinanceSearch>) =>
    navigate({
      to: '/finance',
      search: { ...search, ...patch },
      replace: true,
    })

  return (
    <Page>
      <PageHead title={t('finance.title')} subtitle={t('finance.subtitle')} />
      <nav aria-label={t('finance.title')} className="flex flex-wrap gap-1">
        {TABS.map(item => (
          <Button
            key={item}
            variant={item === tab ? 'secondary' : 'ghost'}
            className={PILL}
            aria-current={item === tab ? 'page' : undefined}
            // Filters belong to a tab: changing tabs starts clean.
            onClick={() => navigate({ to: '/finance', search: { tab: item } })}
          >
            {t(`finance.tabs.${item}`)}
          </Button>
        ))}
      </nav>

      {tab === 'month' && (
        <MonthView
          month={search.month ?? localDay().slice(0, 7)}
          onMonth={month => update({ month })}
        />
      )}
      {tab === 'entries' && <Entries filters={search} onFilters={update} />}
      {tab === 'flow' && (
        <CashFlow from={search.from} to={search.to} onRange={update} />
      )}
      {tab === 'products' && (
        <ProductProfit filters={search} onFilters={update} />
      )}
      {tab === 'settings' && (
        <>
          <Categories />
          <CardFees canEdit={isOwner} />
        </>
      )}
    </Page>
  )
}
