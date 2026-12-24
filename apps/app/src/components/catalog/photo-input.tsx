import { cn } from '@repo/ui/lib/utils'
import { Camera, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

export const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const

/** Picks a photo; it is only uploaded when the product is saved. */
export function PhotoInput({
  label,
  current,
  file,
  onPick,
  onClear,
  className,
}: {
  label: string
  /** Already stored image. */
  current?: string | null
  /** A picked photo, or `null` when the stored one is to be removed. */
  file?: File | null
  onPick: (file: File) => void
  /**
   * Drops the picked file (the stored image comes back) or, with none picked,
   * marks the stored image for removal on save.
   */
  onClear?: () => void
  className?: string
}) {
  const { t } = useTranslation('backoffice')
  const [preview, setPreview] = useState<string | null>(null)

  useEffect(() => {
    if (!file) return setPreview(null)
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const src = file === null ? null : (preview ?? current)

  return (
    <span className="relative inline-flex shrink-0">
      <label
        title={t('form.photos.choose', { label })}
        className={cn(
          'press relative flex shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-sm border border-border has-focus-visible:ring-2 has-focus-visible:ring-ring',
          src ? 'bg-photo' : 'bg-secondary',
          className,
        )}
      >
        {src ? (
          <img src={src} alt="" className="size-full object-cover" />
        ) : (
          <Camera aria-hidden className="size-4 text-muted-foreground" />
        )}
        <input
          type="file"
          className="sr-only"
          accept={PHOTO_TYPES.join(',')}
          aria-label={t('form.photos.choose', { label })}
          onChange={event => {
            const picked = event.target.files?.[0]
            if (picked) onPick(picked)
            event.target.value = ''
          }}
        />
      </label>
      {src && onClear && (
        <button
          type="button"
          onClick={onClear}
          aria-label={t(
            file ? 'form.photos.remove' : 'form.photos.removeSaved',
            { label },
          )}
          className="press absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-sm hover:text-foreground"
        >
          <X aria-hidden className="size-3" />
        </button>
      )}
    </span>
  )
}
