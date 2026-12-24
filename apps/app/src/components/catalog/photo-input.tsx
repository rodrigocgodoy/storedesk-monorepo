import { cn } from '@repo/ui/lib/utils'
import { Camera } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

export const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const

/** Picks a photo; it is only uploaded when the product is saved. */
export function PhotoInput({
  label,
  current,
  file,
  onPick,
  className,
}: {
  label: string
  /** Already stored image. */
  current?: string | null
  file?: File
  onPick: (file: File) => void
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

  const src = preview ?? current

  return (
    <label
      title={t('form.photos.choose', { label })}
      className={cn(
        'press relative flex shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-sm border border-border has-focus-visible:ring-2 has-focus-visible:ring-ring',
        src ? 'bg-photo' : 'bg-secondary',
        className,
      )}
    >
      {src ? (
        <img src={src} alt="" className="size-full object-contain" />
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
  )
}
