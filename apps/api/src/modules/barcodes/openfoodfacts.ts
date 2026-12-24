import {
  type BarcodeProvider,
  type ProviderResult,
  ProviderUnavailable,
} from './provider.js'

export type OpenFoodFactsOptions = {
  baseUrl: string
  userAgent: string
  timeoutMs: number
  fetchImpl?: typeof fetch
}

const MAX_TEXT = 200

/** Trim, drop control characters and cap the length. */
export function cleanText(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = Array.from(value, ch => {
    const c = ch.charCodeAt(0)
    return c < 32 || c === 127 ? ' ' : ch
  })
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
  return text ? text.slice(0, MAX_TEXT) : null
}

/** Only https image URLs are passed on. */
export function cleanImageUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

type OffBody = {
  status?: number
  product?: {
    product_name?: unknown
    product_name_pt?: unknown
    brands?: unknown
    image_front_url?: unknown
    image_url?: unknown
  }
}

/**
 * Open Food Facts product read (no account). Data is under the ODbL licence:
 * see docs/architecture/0008-barcode-lookup.md for the attribution duty.
 */
export class OpenFoodFactsProvider implements BarcodeProvider {
  readonly source = 'openfoodfacts'

  constructor(private readonly options: () => OpenFoodFactsOptions) {}

  async lookup(code: string): Promise<ProviderResult> {
    const { baseUrl, userAgent, timeoutMs, fetchImpl } = this.options()
    const url = `${baseUrl.replace(/\/$/, '')}/api/v2/product/${encodeURIComponent(code)}?fields=code,product_name,product_name_pt,brands,image_front_url,image_url`
    let res: Response
    try {
      res = await (fetchImpl ?? fetch)(url, {
        headers: { 'User-Agent': userAgent, Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      throw new ProviderUnavailable(
        error instanceof Error ? error.message : 'request failed',
      )
    }
    if (res.status === 404) return { kind: 'not_found' }
    if (!res.ok) throw new ProviderUnavailable(`HTTP ${res.status}`)

    let body: OffBody
    try {
      body = (await res.json()) as OffBody
    } catch {
      throw new ProviderUnavailable('invalid JSON')
    }
    // Unknown codes come back as HTTP 200 with status 0.
    if (body.status !== 1 || !body.product) return { kind: 'not_found' }

    const p = body.product
    const name = cleanText(p.product_name_pt) ?? cleanText(p.product_name)
    if (!name) return { kind: 'not_found' }
    const brand = cleanText(p.brands)?.split(',')[0]?.trim() || null
    return {
      kind: 'found',
      product: {
        name,
        brand,
        imageUrl:
          cleanImageUrl(p.image_front_url) ?? cleanImageUrl(p.image_url),
      },
    }
  }
}
