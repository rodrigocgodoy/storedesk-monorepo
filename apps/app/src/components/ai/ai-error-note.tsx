import { TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { type AiErrorKey, aiErrorKey } from '@/lib/ai'

/** A failed AI call, said in the screen language and tied to its code. */
export function AiErrorNote({
  error,
  override,
}: {
  error: unknown
  /** A screen can word one failure its own way (the demo has no key: 404). */
  override?: Partial<Record<AiErrorKey, AiErrorKey>>
}) {
  const { t } = useTranslation('assistant')
  const key = aiErrorKey(error)
  const shown = override?.[key] ?? key
  return (
    <p
      role="alert"
      data-error={shown}
      className="flex items-start gap-2 rounded-md border border-destructive/40 p-3 text-destructive text-sm"
    >
      <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{t(`errors.${shown}`)}</span>
    </p>
  )
}
