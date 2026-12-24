/**
 * Fills the public demo cache with REAL model answers, one small paid round:
 *
 *   DEMO_MODE=true ANTHROPIC_API_KEY=... \
 *     pnpm --filter @repo/api ai:fill-demo-cache [--max-usd 0.50]
 *
 * Run it on a database freshly seeded by `pnpm --filter @repo/api demo:seed`,
 * before any visitor has sold anything, so the numbers are the seed's own. The
 * demo store is found by its seed slug (outside demo mode, set `AI_DEMO_ORG_ID`
 * instead). It asks each suggested question once per language and rewrites
 * `modules/ai/demo-cache.json`, which is committed. It refuses to run without a
 * key, stops when the spend passes the cap, and never writes a partial file.
 */
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { locales } from '@repo/i18n'
import { demoCacheFile } from '@/modules/ai/demo-file.js'
import { resolveDemoOrgId } from '@/modules/ai/demo-org.js'
import {
  DEMO_QUESTION_IDS,
  type DemoCachedAnswer,
  demoCacheKey,
} from '@/modules/ai/demo-types.js'
import { t } from '@/modules/ai/i18n.js'
import { AiService } from '@/modules/ai/service.js'
import { AuditService } from '@/modules/audit/service.js'
import { CatalogService } from '@/modules/catalog/service.js'
import { EntitlementsService } from '@/modules/entitlements/service.js'
import { FinanceService } from '@/modules/finance/service.js'
import { PurchaseService } from '@/modules/purchases/service.js'
import { env } from '@/utils/environment.js'

const arg = (name: string) => {
  const i = process.argv.indexOf(name)
  return i === -1 ? undefined : process.argv[i + 1]
}

const main = async () => {
  if (!env.ANTHROPIC_API_KEY) {
    console.error(
      'ANTHROPIC_API_KEY is not set: nothing was asked, nothing was spent.',
    )
    process.exit(1)
  }
  if (!(await resolveDemoOrgId())) {
    console.error(
      'No demo store: seed the demo (DEMO_MODE=true) or set AI_DEMO_ORG_ID.',
    )
    process.exit(1)
  }
  const maxMicro = Math.round(Number(arg('--max-usd') ?? '0.5') * 1_000_000)
  const ai = new AiService({
    entitlements: new EntitlementsService(),
    audit: new AuditService(),
    catalog: new CatalogService(),
    purchases: new PurchaseService(),
    finance: new FinanceService(),
  })

  const cache: Record<string, DemoCachedAnswer> = {}
  let spent = 0
  for (const locale of locales) {
    for (const id of DEMO_QUESTION_IDS) {
      if (spent > maxMicro) {
        console.error(
          `Stopped: spend passed the cap (US$ ${(maxMicro / 1e6).toFixed(2)}).`,
        )
        process.exit(2)
      }
      const { costMicro, result } = await ai.answerForDemoCache(
        t(locale, `ai:demo.q.${id}`),
        locale,
      )
      spent += costMicro
      cache[demoCacheKey(id, locale)] = result
      console.log(`${id}:${locale} ok (~US$ ${(costMicro / 1e6).toFixed(4)})`)
    }
  }

  const file = fileURLToPath(
    new URL('../modules/ai/demo-cache.json', import.meta.url),
  )
  await writeFile(file, demoCacheFile(cache))
  console.log(
    `Wrote ${Object.keys(cache).length} answers. Estimated spend US$ ${(spent / 1e6).toFixed(4)}.`,
  )
}

main().then(() => process.exit(0))
