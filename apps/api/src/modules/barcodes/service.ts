import { prisma } from '@repo/database'
import { DomainError, notFound } from '@/utils/domain-error.js'
import { env } from '@/utils/environment.js'
import {
  buildInternalEan13,
  INTERNAL_MAX_SERIAL,
  isRestrictedCirculation,
  isValidGtin,
  toGtin14,
  toProviderCode,
} from './gtin.js'
import { OpenFoodFactsProvider } from './openfoodfacts.js'
import {
  type BarcodeProvider,
  type ProviderProduct,
  ProviderUnavailable,
} from './provider.js'
import { SlidingWindow } from './rate-window.js'

export type LookupSettings = {
  enabled: boolean
  storeLimitPerMin: number
  outboundLimitPerMin: number
  hitTtlMs: number
  missTtlMs: number
}

export type Suggestion = ProviderProduct & {
  code: string
  source: string
  cached: boolean
  attribution: string
}

const ATTRIBUTION: Record<string, string> = {
  openfoodfacts:
    'Data from Open Food Facts contributors, available under the Open Database License (ODbL). Images: CC BY-SA.',
}

/** Settings are read per call so tests (and ops) can change them live. */
function settingsFromEnv(): LookupSettings {
  return {
    enabled: env.BARCODE_LOOKUP_ENABLED,
    storeLimitPerMin: env.BARCODE_LOOKUP_STORE_LIMIT_PER_MIN,
    outboundLimitPerMin: env.BARCODE_LOOKUP_OUTBOUND_LIMIT_PER_MIN,
    hitTtlMs: env.BARCODE_LOOKUP_HIT_TTL_DAYS * 86_400_000,
    missTtlMs: env.BARCODE_LOOKUP_MISS_TTL_HOURS * 3_600_000,
  }
}

type Found = { product: ProviderProduct; source: string }

export class BarcodeService {
  /** Replaceable in tests; add more providers here (e.g. Cosmos Bluesoft). */
  providers: BarcodeProvider[] = [
    new OpenFoodFactsProvider(() => ({
      baseUrl: env.BARCODE_LOOKUP_BASE_URL,
      userAgent: env.BARCODE_LOOKUP_USER_AGENT,
      timeoutMs: env.BARCODE_LOOKUP_TIMEOUT_MS,
    })),
  ]
  settings: () => LookupSettings = settingsFromEnv

  private perStore = new SlidingWindow()
  private outbound = new SlidingWindow()
  /** Concurrent lookups of the same code share one provider call. */
  private readonly inFlight = new Map<string, Promise<Found | null>>()

  /** Forgets the rate-limit counters (tests). */
  resetLimits() {
    this.perStore = new SlidingWindow()
    this.outbound = new SlidingWindow()
  }

  /**
   * Suggests name, brand and photo for a scanned code. Never creates a product.
   * 400 invalid GTIN, 404 not found, 429 store limit, 503 off or base down.
   */
  async suggest(organizationId: string, code: string): Promise<Suggestion> {
    const cfg = this.settings()
    if (!isValidGtin(code)) throw new DomainError(400, 'barcode:invalidGtin')
    if (!cfg.enabled) throw new DomainError(503, 'barcode:lookupDisabled')
    if (isRestrictedCirculation(code))
      throw new DomainError(404, 'barcode:notFound')

    const key = toGtin14(code)
    const cached = await prisma.barcodeLookups.findUnique({
      where: { code: key },
    })
    if (cached && cached.expiresAt > new Date()) {
      if (!cached.found || !cached.name)
        throw new DomainError(404, 'barcode:notFound')
      return {
        code,
        name: cached.name,
        brand: cached.brand,
        imageUrl: cached.imageUrl,
        source: cached.source,
        cached: true,
        attribution: ATTRIBUTION[cached.source] ?? '',
      }
    }

    // Only a cache miss is charged to the store: answers from the cache cost
    // nothing, so a busy cashier re-scanning known codes never hits the limit.
    if (!this.perStore.take(organizationId, cfg.storeLimitPerMin)) {
      throw new DomainError(429, 'barcode:rateLimited', {
        retryAfterSeconds: this.perStore.retryAfterSeconds(organizationId),
      })
    }

    let pending = this.inFlight.get(key)
    if (!pending) {
      pending = this.fetchAndCache(key, toProviderCode(code), cfg).finally(() =>
        this.inFlight.delete(key),
      )
      this.inFlight.set(key, pending)
    }
    const found = await pending
    if (!found) throw new DomainError(404, 'barcode:notFound')
    return {
      code,
      ...found.product,
      source: found.source,
      cached: false,
      attribution: ATTRIBUTION[found.source] ?? '',
    }
  }

  /** Asks the providers in order and caches the answer (misses too). */
  private async fetchAndCache(
    key: string,
    providerCode: string,
    cfg: LookupSettings,
  ): Promise<Found | null> {
    let unavailable = false
    for (const provider of this.providers) {
      // Global ceiling towards the public base (Open Food Facts: 15/min per IP).
      if (!this.outbound.take(provider.source, cfg.outboundLimitPerMin)) {
        unavailable = true
        continue
      }
      try {
        const result = await provider.lookup(providerCode)
        if (result.kind === 'found') {
          await this.store(key, provider.source, result.product, cfg.hitTtlMs)
          return { product: result.product, source: provider.source }
        }
      } catch (error) {
        if (!(error instanceof ProviderUnavailable)) throw error
        unavailable = true
      }
    }
    // A base that failed may know the product: do not cache a miss then.
    if (unavailable) throw new DomainError(503, 'barcode:lookupUnavailable')
    await this.store(
      key,
      this.providers[0]?.source ?? 'none',
      null,
      cfg.missTtlMs,
    )
    return null
  }

  private async store(
    code: string,
    source: string,
    product: ProviderProduct | null,
    ttlMs: number,
  ) {
    const now = new Date()
    const data = {
      found: product !== null,
      name: product?.name ?? null,
      brand: product?.brand ?? null,
      imageUrl: product?.imageUrl ?? null,
      source,
      fetchedAt: now,
      expiresAt: new Date(now.getTime() + ttlMs),
    }
    await prisma.barcodeLookups.upsert({
      where: { code },
      create: { code, ...data },
      update: data,
    })
  }

  /**
   * Assigns a new in-house EAN-13 (`040` + 9-digit per-store serial + check
   * digit) to a variant without any code. The variant row is locked, so two
   * requests for the same variant serialize; the counter is bumped in a single
   * atomic statement, so different variants never get the same serial.
   * Returns the product id of the variant.
   */
  async generate(organizationId: string, variantId: string): Promise<string> {
    return prisma.$transaction(async tx => {
      const locked = await tx.$queryRaw<
        { productId: string; archivedAt: Date | null }[]
      >`
        SELECT "productId", "archivedAt" FROM product_variants
        WHERE id = ${variantId}::uuid AND "organizationId" = ${organizationId}::uuid
        FOR UPDATE`
      const variant = locked[0]
      if (!variant) throw notFound('catalog:variantNotFound')
      if (variant.archivedAt)
        throw new DomainError(409, 'barcode:variantArchived')
      const existing = await tx.barcodes.count({ where: { variantId } })
      if (existing > 0) throw new DomainError(409, 'barcode:variantHasBarcode')

      for (let attempt = 0; attempt < 5; attempt++) {
        const rows = await tx.$queryRaw<{ serial: bigint }[]>`
          INSERT INTO barcode_sequences ("organizationId", "nextValue")
          VALUES (${organizationId}::uuid, 2)
          ON CONFLICT ("organizationId")
          DO UPDATE SET "nextValue" = barcode_sequences."nextValue" + 1
          RETURNING "nextValue" - 1 AS serial`
        const serial = rows[0]?.serial ?? BigInt(1)
        if (serial > BigInt(INTERNAL_MAX_SERIAL)) {
          throw new DomainError(409, 'catalog:barcodeTaken')
        }
        const code = buildInternalEan13(serial)
        // A code typed by hand may already use this value: take the next one.
        const taken = await tx.barcodes.count({
          where: { organizationId, code },
        })
        if (taken > 0) continue
        await tx.barcodes.create({ data: { organizationId, variantId, code } })
        return variant.productId
      }
      throw new DomainError(409, 'catalog:barcodeTaken')
    })
  }
}
