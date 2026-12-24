import { cn } from '@repo/ui/lib/utils'
import { ImageIcon } from 'lucide-react'
import { useState } from 'react'

/** Photo filling its box (cropped to cover, never letterboxed); placeholder without one. */
export function ProductPhoto({
  url,
  className,
}: {
  url: string | null
  className?: string
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)

  return (
    <span
      className={cn(
        'relative grid place-items-center overflow-hidden bg-photo',
        className,
      )}
    >
      {url && url !== failedUrl ? (
        <img
          src={url}
          alt=""
          loading="lazy"
          onError={() => setFailedUrl(url)}
          className="absolute inset-0 size-full object-cover mix-blend-multiply"
        />
      ) : (
        <ImageIcon
          aria-hidden
          className="size-1/3 max-h-12 max-w-12 text-muted-foreground/45"
          strokeWidth={1.25}
        />
      )}
    </span>
  )
}
