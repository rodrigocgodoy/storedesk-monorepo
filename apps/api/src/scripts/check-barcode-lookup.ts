/**
 * Manual, opt-in check of the Open Food Facts provider against the REAL API.
 * Tests never touch the network; run this by hand when changing the provider:
 *
 *   pnpm --filter @repo/api check:barcode-lookup [code ...]
 *
 * Needs the app env (same as the API). Sends one request per code, so keep the
 * list short (Open Food Facts allows 15 product reads per minute per IP).
 */

import { toProviderCode } from '@/modules/barcodes/gtin.js'
import { OpenFoodFactsProvider } from '@/modules/barcodes/openfoodfacts.js'
import { env } from '@/utils/environment.js'

const codes = process.argv.slice(2)
const targets = codes.length ? codes : ['3017620422003', '0000000000017']

const provider = new OpenFoodFactsProvider(() => ({
  baseUrl: env.BARCODE_LOOKUP_BASE_URL,
  userAgent: env.BARCODE_LOOKUP_USER_AGENT,
  timeoutMs: env.BARCODE_LOOKUP_TIMEOUT_MS,
}))

for (const code of targets) {
  const started = Date.now()
  try {
    const result = await provider.lookup(toProviderCode(code))
    console.log(
      `[check] ${code} (${Date.now() - started} ms)`,
      JSON.stringify(result),
    )
  } catch (error) {
    console.log(
      `[check] ${code} unavailable:`,
      error instanceof Error ? error.message : error,
    )
    process.exitCode = 1
  }
}
