# 0004 — Offline POS (`apps/pos`)

## Decision

The POS is a PWA that keeps selling when the network drops. It works from a
local copy and a local outbox, and the server accepts each operation **exactly
once**.

**Local data (IndexedDB)**

- Catalog snapshot: active variants, barcodes, prices, unit, last known stock.
  Refreshed on open and every few minutes while online (`since` cursor).
- Open cash session, register code and the next local sale sequence.
- Outbox: operations in order (`createSale`, `addCashMovement`,
  `createReturn`, `closeCashSession`).

**Idempotency**

- Each operation gets a `clientRequestId` (UUID v7) **when it is created on the
  device**, not when it is sent. It is stored with the row and unique per store
  (`@@unique([organizationId, clientRequestId])`).
- Replay of the same id returns the stored result (`200`, same body), never a
  second sale. Network errors and timeouts are always retried with the same id.
- The sale `code` is generated on the device as `<register code>-<sequence>`
  ("C1-000123") so the offline receipt already has its final number. Unique per
  store, so two devices cannot collide as long as register codes differ.
- Sync sends the outbox **in order**, one at a time; a sale must reach the
  server before the cash movement or return that points to it.

**Stock changed while offline**

An offline sale already happened: the customer left with the goods. So:

- Sales from the outbox are sent with `origin = OFFLINE_SYNC` and are **never
  rejected for stock**. The decrement skips the condition of ADR 0002.
- If the balance goes below zero, the sale is stored with
  `hasStockConflict = true` and appears in a "review" list for managers, who fix
  it with an adjustment or a count.
- Prices: the server keeps the price the POS charged (it is what the customer
  paid) and logs a warning if it differs from the current catalog.
- An offline sale whose variant was archived is still accepted.

**What is rejected** (`422`, the item stays in the outbox marked "needs
attention", and the cashier is told): the cash session was already closed on
the server, the user lost access to the store, or the payload is invalid. These
need a person, not a retry.

**Limits**: offline mode needs an open session that was opened online.
Opening and closing a session, returns of sales the device does not know, and
anything in the back office require network. Card payments offline mean the
terminal worked offline; we only record the authorization code (no TEF).

## Alternatives dropped

- **Block the POS when offline.** Simple, but a portfolio POS that stops on a
  Wi-Fi glitch misses the point.
- **Server-side sequential sale numbers.** Pretty, but an offline receipt
  cannot know its number.
- **Reject offline sales without stock and ask the cashier to fix.** The
  cashier cannot un-sell; the conflict belongs to the stock review.
- **CRDT / full sync engine.** Too heavy; the POS only appends operations.
