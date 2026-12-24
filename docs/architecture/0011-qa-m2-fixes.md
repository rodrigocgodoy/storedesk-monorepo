# 0011 — Fixes from the M2 QA round: stock count, audit trail, rate limit

## Context

Natasha's second QA round on M2 (`qa-m2-front/REPORT.md`) found three high
findings. This records the choice made for each and why.

## Decision

**H1 — a stock count is authoritative on the server**
- `POST /stock/adjustments` takes `countedMilli` (the quantity found on the
  shelf) as an alternative to `quantityMilli` (a delta). Exactly one of the two.
- With a count, the server locks the stock row (`FOR UPDATE`), computes
  `delta = counted - balance` itself and writes that movement. The balance ends
  at the count, whatever happened while the drawer was open.
- Why not "409 if the balance moved" (expected-balance precondition): the
  person at the shelf has counted the real thing; refusing makes them count
  again for no gain, and the ledger keeps the difference as a movement anyway.
- A count equal to the balance at lock time answers 409 `stock_count_unchanged`
  with `currentMilli`. The response lets the client see the balance before
  (`balanceAfterMilli - quantityMilli`); the drawer then says the system balance
  had changed and shows both numbers.
- Delta mode stays for callers that really mean "add 3" (receiving, loss).

**H2 — audit trail**
- Rows come only from performed actions: the Better Auth after-hook skips
  errors and non-OK responses, requires an author, and requires the author to be
  a member of the store the row is filed under (except actions that end the
  membership: create, delete, leave, remove).
- A created store is filed under its own id (the response), not the store that
  was active before.
- Reading is a permission, `audit:read`, held by the owner only; `limit` is a
  validated query parameter (1 to 200, default 50).
- Entries carry `actorName` and `targetLabel` so the page shows names, not ids.

**H3 — rate limit and sign-out on 429**
- One page load makes 7 to 13 requests and a shop shares one public address, so
  a flat 100/min per address blocked normal use.
- Requests carrying a session cookie get their own bucket per address with a
  larger ceiling (`RATE_LIMIT_SESSION_MAX`, default 1500/min). Anonymous
  traffic and the sign-in family of `/auth/*` keep the strict
  `RATE_LIMIT_MAX` (100/min), even when a cookie is attached.
- The bucket is keyed by address, not by cookie: a client cannot open fresh
  budgets by inventing cookies, and the limiter does not hit the database to
  validate sessions. A forged cookie only reaches the large budget on routes
  that still answer 401.
- Every 429 has `Retry-After`. A `DomainError` with `retryAfterSeconds` sets
  the header too (used by the barcode lookup limit).
- The back-office session guard never reads 429, a 5xx or a network failure as
  "no session": it retries, then shows a "server busy" screen with a retry
  button. Only a real answer of "no session" goes to the login.

## Also decided

- Product photos are checked by content (first 16 bytes) when the key is
  attached to a product; a file that is not a PNG, JPEG or WebP matching the
  key is deleted from the bucket and refused (400).
- Cashier and manager cannot list members or invitations, nor API keys; a
  refused team action answers 403 (Better Auth answered 401).
  Known gap: `get-full-organization`, used by the app, still returns members and
  invitations to every member; hiding it needs the screen guard (front, M4).
- Purchases refuse receipts older than five years and archived variants.

## Follow-up (`fix/m2-qa-2`)

- `get-full-organization` is still answered to every member (the cashier app and
  the store switcher need the store), but `members` and `invitations` come back
  empty for everyone except the owner.
- Removing or replacing a product photo deletes the stored file once no product
  or variant of the store points at it. Deletion is best-effort: a storage
  failure leaves an orphan file and the request still succeeds.
- The larger rate-limit budget now needs a live session: the cookie signature is
  checked first, then the session row, cached for 60 s. A revoked session can
  keep the larger budget for up to that minute; the routes reject it anyway.
- Purchases carry `receivedByName`, looked up from `receivedById`.
