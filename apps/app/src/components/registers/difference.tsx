import { useTranslation } from 'react-i18next'
import { Tag } from '@/components/page'
import { formatCents } from '@/lib/money'

/** Counted minus expected, in words: the sign alone is easy to misread. */
export function Difference({ cents }: { cents: number | null | undefined }) {
  const { t } = useTranslation('backoffice')
  if (cents === null || cents === undefined) return <span>—</span>
  if (cents === 0) return <Tag tone="success">{t('registers.exact')}</Tag>
  return (
    <Tag tone={cents < 0 ? 'danger' : 'warning'}>
      {t(cents < 0 ? 'registers.short' : 'registers.over', {
        value: formatCents(Math.abs(cents)),
      })}
    </Tag>
  )
}
