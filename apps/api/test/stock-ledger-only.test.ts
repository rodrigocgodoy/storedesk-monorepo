import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { expect, it } from 'vitest'

const SRC = join(__dirname, '..', 'src')

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : [path]
  })
}

/** ADR 0001: only the stock module may insert movements. */
it('nothing outside modules/stock/ledger.ts writes stock_movements', () => {
  const offenders = files(SRC)
    .filter(f => f.endsWith('.ts') && !f.endsWith(join('stock', 'ledger.ts')))
    .filter(f =>
      /stockMovements\s*\.\s*(create|createMany|update|updateMany|upsert|delete|deleteMany)\b|(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+"?stock_movements/i.test(
        readFileSync(f, 'utf8'),
      ),
    )
    .map(f => relative(SRC, f))
  expect(offenders).toEqual([])
})
