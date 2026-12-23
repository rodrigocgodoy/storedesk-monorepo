# 0007 — AI data access

Context: the AI spec lives in the Storedesk project folder
(`SPEC.md`, owner: Vision). This record covers only what the data model and the
database give to it.

## Decision

1. **The AI never writes domain tables.** Anything it proposes is an
   `ai_drafts` row (`CATALOG_EXTRACTION`, `RESTOCK_PLAN`) with the validated
   model output, status `PENDING` and a 7-day `expiresAt`. A person reviews and
   confirms; the normal services (products, purchases) then run with the draft
   id as the idempotency key (`purchases.aiDraftId` is unique). Confirmed
   actions go to the existing audit log marked as AI origin.
2. **Read tools use a separate read-only Postgres role** (`storedesk_ai_reader`:
   `CONNECT`, `USAGE` on the schema, `SELECT` on domain tables only, no
   `users`, `sessions`, `accounts`, `api_keys`, `customers` contact columns).
   Created by a migration with a placeholder password set from the environment
   (`DATABASE_AI_READER_URL`, optional; without it the AI is off). It limits
   damage from a bug, not store scope: scope is still `organizationId` as the
   first argument of every report service (ADR 0005).
3. **Data the AI needs, already in the schema**: `sale_items.unitCostCents`
   (cost at the time of sale, for margin), `store_settings.timezone` (day cut),
   `cash_sessions.closingSummary`, `products.supplierId` (group restock by
   supplier), and purchase orders as `purchases` with status `ORDERED` (on-order
   quantity for restock).

## Alternatives dropped

- **Separate `purchase_orders` + `purchase_order_items` tables.** The order and
  the entry have the same lines; one table with `DRAFT → ORDERED → RECEIVED`
  avoids copying lines and keeps "on order" a single query. Cost: partial
  receipt is not modelled in M2 (receive all or edit the lines first).
- **Supplier on the variant.** More precise, but stores buy a product from
  one supplier; the variant can get its own field later.
- **Same database role as the API.** Free, but one prompt-injection bug in a
  tool would have write access.
