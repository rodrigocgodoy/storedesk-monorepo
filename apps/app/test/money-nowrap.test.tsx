import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { Money } from '@repo/ui/components/money'
import { setMoneyLocale } from '@repo/ui/lib/money'
import { describe, expect, it } from 'vitest'
import { Summary } from '@/components/home/summary'
import { render } from './helpers/render'

const root = resolve(__dirname, '../../..')
const SCANNED = ['apps/app/src', 'apps/pos/src', 'packages/ui/src/components']
/** Receipt sheets get their formatters injected and set their own layout. */
const SKIPPED = ['receipt-sheet.tsx', 'return-receipt-sheet.tsx', 'money.tsx']

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    return statSync(path).isDirectory()
      ? files(path)
      : path.endsWith('.tsx')
        ? [path]
        : []
  })
}

describe('money never breaks in the middle', () => {
  it('no screen renders a formatted amount straight into the page', () => {
    // `{formatCents(...)}` as a JSX child is text that may wrap mid-value:
    // use <Money cents={...} /> (or <NoWrap>) instead.
    const offenders = SCANNED.flatMap(dir =>
      files(join(root, dir))
        .filter(path => !SKIPPED.some(name => path.endsWith(name)))
        .flatMap(path => {
          const source = readFileSync(path, 'utf8')
          const found = [
            ...source.matchAll(
              /(?<![=$\w])\{\s*formatCents\(|(?<!<NoWrap>\s*)\{\s*formatCentsRange\(/g,
            ),
          ]
          return found.map(
            match =>
              `${relative(root, path)}:${source.slice(0, match.index).split('\n').length}`,
          )
        }),
    )
    expect(offenders).toEqual([])
  })

  it('does not use anywhere-breaking wrap on a figure', () => {
    const offenders = SCANNED.flatMap(dir =>
      files(join(root, dir)).filter(path =>
        /overflow-wrap:anywhere|break-all/.test(readFileSync(path, 'utf8')),
      ),
    ).map(path => relative(root, path))
    expect(offenders).toEqual([])
  })

  it.each([
    'pt-BR',
    'en',
    'es',
  ])('<Money> is a no-wrap span in %s', async language => {
    setMoneyLocale(language)
    const { container } = await render(<Money cents={191830} />)
    const span = container.querySelector('[data-money]')
    expect(span).toHaveClass('whitespace-nowrap', 'tabular-nums')
    setMoneyLocale('pt-BR')
  })

  it('every amount of the Painel summary is in a no-wrap element', async () => {
    const data = {
      revenueCents: 12345678,
      returnsCents: 4500,
      grossProfitCents: 5000000,
      salesCount: 321,
      averageTicketCents: 38461,
      previous: {
        revenueCents: 100,
        grossProfitCents: 100,
        salesCount: 1,
        averageTicketCents: 100,
      },
    }
    const { container } = await render(
      <Summary data={data as never} period="today" />,
    )
    const text = container.textContent ?? ''
    expect(text).toMatch(/R\$/)
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)
    const broken: string[] = []
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!/R\$\s?[\d.,]+/.test(node.textContent ?? '')) continue
      if (!node.parentElement?.closest('.whitespace-nowrap')) {
        broken.push(node.textContent ?? '')
      }
    }
    expect(broken).toEqual([])
  })
})
