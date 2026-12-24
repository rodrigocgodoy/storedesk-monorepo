import { cn } from '@repo/ui/lib/utils'
import type { ReactNode } from 'react'

/**
 * Two states stacked in the same cell: the text never swaps abruptly
 * (design/MOTION.md, rule 2) and the width stays put.
 */
export function Crossfade({
  showSecond,
  first,
  second,
}: {
  showSecond: boolean
  first: ReactNode
  second: ReactNode
}) {
  return (
    <span className="grid">
      {[first, second].map((content, index) => {
        const active = showSecond === (index === 1)
        return (
          <span
            key={index === 0 ? 'first' : 'second'}
            aria-hidden={!active}
            className={cn(
              'col-start-1 row-start-1 transition-opacity duration-[var(--motion-fade)]',
              !active && 'opacity-0',
            )}
          >
            {content}
          </span>
        )
      })}
    </span>
  )
}
