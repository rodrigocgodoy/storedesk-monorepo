/**
 * A public product base. Open Food Facts is the first one; a Brazilian base
 * (Cosmos Bluesoft, needs a token) can be added later by implementing this
 * interface and listing it in the service.
 */
export type ProviderProduct = {
  name: string
  brand: string | null
  imageUrl: string | null
}

export type ProviderResult =
  | { kind: 'found'; product: ProviderProduct }
  | { kind: 'not_found' }

/** The base could not answer (timeout, outage, rate limit, bad payload). */
export class ProviderUnavailable extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProviderUnavailable'
  }
}

export interface BarcodeProvider {
  /** Stored in the cache and returned as `source`. */
  readonly source: string
  /** `code` is already in the provider's form (see `toProviderCode`). */
  lookup(code: string): Promise<ProviderResult>
}
