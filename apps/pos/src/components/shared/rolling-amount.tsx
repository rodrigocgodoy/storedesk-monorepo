const DIGITS = '0123456789'

/** Odometer: each digit slides inside its own slot (≤200ms, no layout shift). */
export function RollingAmount({ value }: { value: string }) {
  const chars = [...value]

  return (
    <span className="whitespace-nowrap">
      <span className="sr-only">{value}</span>
      <span aria-hidden className="inline-flex h-[1.2em] leading-[1.2em]">
        {chars.map((char, index) => {
          // Keyed from the right so cents keep their slot when the total grows.
          const key = chars.length - index
          const digit = DIGITS.indexOf(char)
          if (digit < 0) return <span key={key}>{char}</span>
          return (
            <span key={key} className="h-[1.2em] overflow-hidden">
              <span
                className="flex flex-col transition-transform duration-[var(--motion-land)] ease-[var(--spring-panel)]"
                style={{ transform: `translateY(${digit * -1.2}em)` }}
              >
                {[...DIGITS].map(option => (
                  <span key={option}>{option}</span>
                ))}
              </span>
            </span>
          )
        })}
      </span>
    </span>
  )
}
