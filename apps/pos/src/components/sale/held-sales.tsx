import { formatCents } from '@repo/ui/lib/money'
import { useTranslation } from 'react-i18next'
import { type HeldSale, saleTotals } from '@/lib/cart'

export function HeldSales({
  held,
  onResume,
}: {
  held: HeldSale[]
  onResume: (number: number) => void
}) {
  const { t } = useTranslation('pos')
  if (held.length === 0) return null

  return (
    <section
      aria-label={t('held.title')}
      className="flex min-h-0 flex-col gap-1.5 max-[1180px]:flex-row"
    >
      <h2 className="px-1.5 font-medium text-2xs text-muted-foreground uppercase tracking-widest max-[1180px]:hidden">
        {t('held.title')}
      </h2>
      <div className="scrollbar-hide flex max-h-36 flex-col gap-1.5 overflow-auto max-[1180px]:max-w-52 max-[1180px]:flex-row">
        {held.map(sale => (
          <button
            key={sale.number}
            type="button"
            onClick={() => onResume(sale.number)}
            className="press flex shrink-0 items-center gap-2 whitespace-nowrap rounded-md border bg-card px-3 py-2.5 font-medium text-xs hover:border-muted-foreground"
          >
            <span aria-hidden className="size-2 rounded-full bg-warning" />
            <span className="max-[1180px]:hidden">
              {t('held.summary', {
                number: sale.number,
                amount: formatCents(
                  saleTotals(sale.lines, sale.orderDiscountCents).totalCents,
                ),
              })}
            </span>
            <span className="min-[1181px]:hidden">
              {t('held.label')} {sale.number}
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}
