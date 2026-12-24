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

## Starting with no connection

The built POS also **opens** with the API away. `pnpm dev` registers no service
worker, so development never runs from a stale cache.

**What is cached, and how it is invalidated**

| What | Where | Replaced or removed when |
| ---- | ----- | ------------------------ |
| App shell (HTML, JS, CSS, fonts, icons) | Service worker precache | A new build installs and the cashier taps "Atualizar" (or every tab is closed); old entries are deleted on activation |
| Product photos already seen | `catalog-photos` cache, at most 150, 30 days | Least recently used first; a new photo has a new address |
| Operator: user id and name, store id and name, role, session expiry | IndexedDB | Sign-out, sign-in, or the server answering "no session" |
| Open cash session, catalog, categories | IndexedDB (as before) | Every successful read; closing the session empties it |

The service worker never caches API answers, and no password, token or cookie is
stored by the app.

**When the device may open offline**

Only when the session check gets no answer (network error, timeout, `502`,
`503`, `504`; not `429` or `500`), the saved operator has not passed the server
session expiry, and that store had an open cash session. Otherwise the "could
not open the register" page is shown.

**Reconnecting** happens in place, with no reload. If the server no longer knows
the session, the cashier is asked to sign in; queued sales stay on the device.

**Signing out with the API away** forgets the operator at once and records that
the server session is still to be ended. It is ended before any session is
trusted again.

**Limits**: a session revoked or a role changed on the server is only noticed
when the API answers. Until then the device sells under the saved operator, and
the server applies its own checks when the queue is sent.
