import { useTranslation } from 'react-i18next'
import { Tag } from '@/components/page'

export type SaleFlags = {
  status: 'COMPLETED' | 'CANCELLED'
  hasStockConflict: boolean
  needsReview?: boolean
  reviewedAt?: string | null
  reviewedByName?: string | null
}

export function SaleTags({ sale }: { sale: SaleFlags }) {
  const { t } = useTranslation('backoffice')
  return (
    <span className="flex flex-wrap gap-1">
      <Tag tone={sale.status === 'CANCELLED' ? 'danger' : 'muted'}>
        {t(`sales.status.${sale.status}`)}
      </Tag>
      {sale.hasStockConflict && (
        <Tag tone="danger">{t('sales.stockConflict')}</Tag>
      )}
      {sale.needsReview && <Tag tone="warning">{t('sales.toReview')}</Tag>}
      {sale.reviewedAt && (
        <Tag tone="success">
          {t('sales.reviewedBy', { name: sale.reviewedByName ?? '—' })}
        </Tag>
      )}
    </span>
  )
}
