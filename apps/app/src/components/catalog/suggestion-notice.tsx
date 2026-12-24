import { Loader2, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Suggestion, SuggestionErrorKey } from '@/lib/barcode-suggestion'

export type Lookup =
  | { kind: 'loading'; code: string }
  | { kind: 'error'; key: SuggestionErrorKey | 'needCode' }
  | { kind: 'ok'; data: Suggestion }

/**
 * Result of a barcode lookup, next to the fields it filled. The attribution
 * text is a licence duty (ODbL): it stays visible while the data is shown. The
 * photo is a preview only, it is not copied into our storage.
 */
export function SuggestionNotice({ lookup }: { lookup: Lookup }) {
  const { t } = useTranslation('backoffice')

  if (lookup.kind === 'loading') {
    return (
      <p
        role="status"
        className="flex items-center gap-2 text-muted-foreground text-sm sm:col-span-2"
      >
        <Loader2 aria-hidden className="size-4 animate-spin" />
        {t('form.suggest.loading', { code: lookup.code })}
      </p>
    )
  }

  if (lookup.kind === 'error') {
    return (
      <p
        role="alert"
        className="flex items-start gap-2 rounded-sm bg-secondary px-3 py-2 text-sm sm:col-span-2"
      >
        <TriangleAlert
          aria-hidden
          className="mt-0.5 size-4 shrink-0 text-muted-foreground"
        />
        {lookup.key === 'needCode'
          ? t('form.suggest.needCode')
          : t(`form.suggest.errors.${lookup.key}`)}
      </p>
    )
  }

  return <Found data={lookup.data} />
}

function Found({ data }: { data: Suggestion }) {
  const { t } = useTranslation('backoffice')
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const photo =
    data.imageUrl && data.imageUrl !== failedUrl ? data.imageUrl : null

  return (
    <section
      aria-label={t('form.suggest.title', { code: data.code })}
      className="flex gap-3 rounded-sm bg-secondary p-3 sm:col-span-2"
    >
      <span
        title={photo ? t('form.suggest.photo') : t('form.suggest.noPhoto')}
        className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-photo text-center text-2xs text-muted-foreground"
      >
        {photo ? (
          <img
            src={photo}
            alt={t('form.suggest.photo')}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setFailedUrl(photo)}
            className="size-full object-cover"
          />
        ) : (
          t('form.suggest.noPhoto')
        )}
      </span>
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="truncate font-[640] text-sm">{data.name}</p>
        {data.brand && (
          <p className="text-muted-foreground text-xs">
            {t('form.suggest.brand', { brand: data.brand })}
          </p>
        )}
        {photo && (
          <p className="text-muted-foreground text-xs">
            {t('form.suggest.photo')}
          </p>
        )}
        <p className="text-muted-foreground text-xs">
          {t(
            `form.suggest.attribution.${data.source}` as 'form.suggest.attribution.openfoodfacts',
            {
              defaultValue: data.attribution,
            },
          )}
        </p>
      </div>
    </section>
  )
}
