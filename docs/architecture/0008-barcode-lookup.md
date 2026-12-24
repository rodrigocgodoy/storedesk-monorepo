# 0008 — Barcode lookup and in-house codes

Founder request: "add any product by barcode", not only clothing.

## Endpoints

| Route | Who | What |
| --- | --- | --- |
| `GET /barcodes/:code/suggestion` | owner, manager | Name, brand and photo URL from a public base. Never creates a product. |
| `POST /variants/:variantId/barcodes/generate` | owner, manager | Internal EAN-13 for a variant that has no code. |

Suggestion answers: `200` (`name`, `brand`, `imageUrl`, `source`, `cached`,
`attribution`), `400` invalid GTIN, `404` not found in public bases, `429`
store limit, `503` feature off or public base unavailable. Never `500` for a
base outage.

## Flow

1. Validate the GTIN (EAN-8, UPC-A, EAN-13, GTIN-14, mod-10 check digit).
2. Codes in restricted-circulation ranges (prefix 02, 04, 2x) are answered
   `404` with no network call: they are never public product ids.
3. Look in `barcode_lookups` (global cache, key = GTIN-14). A hit lives 30
   days, a miss 24 hours (`BARCODE_LOOKUP_HIT_TTL_DAYS`, `_MISS_TTL_HOURS`).
4. Otherwise ask the providers in order. Concurrent lookups of one code share
   one outbound call. A failure (timeout, 429, 5xx, bad payload) answers `503`
   and is **not** cached.

Switched off by default: set `BARCODE_LOOKUP_ENABLED=true`.

## Limits

- Per store: `BARCODE_LOOKUP_STORE_LIMIT_PER_MIN` (default 30), `429`.
- Towards the public base: `BARCODE_LOOKUP_OUTBOUND_LIMIT_PER_MIN` (default
  12). Open Food Facts allows 15 product reads per minute per IP.
- Both are in-memory sliding windows, **per process**. With several API
  replicas the ceilings multiply by the replica count; move them to Redis if
  replicas grow.
- Timeout: `BARCODE_LOOKUP_TIMEOUT_MS` (default 4000).

## Providers

`BarcodeProvider` (`apps/api/src/modules/barcodes/provider.ts`) has one method,
`lookup(code)`. Open Food Facts is the first. A Brazilian base (Cosmos
Bluesoft, needs a token) is added by implementing the interface and listing it
in `BarcodeService.providers`; not built yet.

The request carries `BARCODE_LOOKUP_USER_AGENT` (default
`Storedesk/1.0 (barcode-lookup)`), as Open Food Facts asks for a custom one.
Keep it generic or app-owned; never a personal name or e-mail.

## Open Food Facts licence: attribution duty (ODbL)

- Data is under the Open Database License (ODbL): credit "Open Food Facts
  contributors" wherever suggested data is shown, and keep that credit when
  data is stored. The API returns the text in `attribution`; the screen that
  shows a suggestion must display it.
- Share-alike: a database derived from Open Food Facts data must be shared
  under ODbL. Our cache table `barcode_lookups` is a derived extract: do not
  publish or sell it. Suggested values copied into a store's own product are
  the store's catalog and are not the public database.
- Product photos are CC BY-SA: show the credit and do not re-licence them.
  The suggestion only returns the remote image URL; copying it into our
  storage is a separate decision that needs the CC BY-SA credit kept.
- Product reads: 15 requests per minute per IP.

Source: https://world.openfoodfacts.org/terms-of-use

## In-house EAN-13

`040` + 9-digit per-store serial + check digit. GS1 reserves prefixes 040 to
049 for restricted circulation within a company, so the code can never clash
with a real product. Serials come from `barcode_sequences` (one atomic
`INSERT ... ON CONFLICT DO UPDATE ... RETURNING`), and the variant row is
locked while it is assigned, so concurrent requests never share a serial or
give one variant two codes. Capacity: 10^9 codes per store. A code typed by
hand that equals the next serial is skipped.

## Manual check against the real API

Tests stub the provider and never use the network. After changing the
provider run:

```
pnpm --filter @repo/api check:barcode-lookup [code ...]
```
