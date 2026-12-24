import { NoWrap } from '@repo/ui/components/money'
import { Fragment, type ReactNode } from 'react'

/** Amounts the model writes ("R$ 1.250,00", "US$ 4,90") never break across lines. */
const AMOUNT = /((?:R|US)\$\s?-?\d[\d.,]*)/g

/** Plain text only: the answer is never read as HTML or Markdown. */
export function AiText({ children }: { children: string }) {
  const parts: ReactNode[] = children.split(AMOUNT).map((part, index) =>
    index % 2 === 1 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: the split is positional
      <NoWrap key={index}>{part}</NoWrap>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: the split is positional
      <Fragment key={index}>{part}</Fragment>
    ),
  )
  return <>{parts}</>
}
