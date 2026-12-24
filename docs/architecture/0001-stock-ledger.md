# 0001 — Stock is a movement ledger

## Decision

Stock is never stored as a number someone edits. Every change is a row in
`stock_movements` (append-only): `OPENING`, `PURCHASE`, `SALE`, `SALE_CANCEL`,
`RETURN`, `ADJUSTMENT`, `LOSS`, `INVENTORY_COUNT`. `quantityMilli` is signed
(in > 0, out < 0). Rows are never updated or deleted; a mistake is fixed by a
new `ADJUSTMENT` with a reason.

The balance is `SUM(quantityMilli)` per variant. To read it fast we keep a
projection, `stock_levels` (one row per variant), and update it **in the same
transaction** that inserts the movement. Each movement also stores
`balanceAfterMilli`, so the history screen needs no window function.

Every movement links to its source (`saleItemId`, `purchaseItemId`,
`returnItemId`, `inventoryCountItemId`) with a unique `(source, type)` pair.
Replaying the same source (retry, offline sync) hits the unique index and is a
no-op instead of a double count.

## Reading the balance

- POS, product list, low-stock alert: `stock_levels` (indexed by
  `organizationId, quantityMilli`). One indexed read, no aggregation.
- History and audit: `stock_movements` by `(organizationId, variantId, occurredAt)`.
- Trust check: a nightly job compares `stock_levels` with
  `SUM(stock_movements)` per variant and reports any drift. It never fixes it
  silently: drift means a bug that wrote one table without the other.

## Inventory count

Each counted item stores `expectedMilli` (balance when it was counted) and
`countedMilli`. Applying the count writes `counted − expected` as an
`INVENTORY_COUNT` movement. Writing "set balance to counted" instead would
erase sales made between counting and applying.

## Alternatives dropped

- **Editable `quantity` column on the variant.** Simplest, but no history,
  no "why is stock 3?", and every bug corrupts data with no trail.
- **Balance computed on every read (no projection).** Correct by construction,
  but a sum over a growing table on each scan at the POS, and nothing to lock
  for the concurrency rule in ADR 0002.
- **Database trigger keeps `stock_levels`.** Works, but hides logic from the
  service layer and from tests that run against Prisma; revisit if drift ever
  shows up.

## Cost

Two writes per stock change, and the rule "never write one without the other"
lives in one service (`stock`), which is the only code allowed to insert
movements.

## Addendum: stock never counted

A product registered at the counter has no balance to trust. Its variant is
`stockPending`: online sales are not refused for stock and do not count as a
conflict. The first movement that is not a sale or a cancellation (purchase,
adjustment, count) clears the flag.
