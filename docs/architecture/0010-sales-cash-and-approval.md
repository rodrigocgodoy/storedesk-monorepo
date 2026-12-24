# 0010 — Cashier sales, cash session guards and manager approval

## Context

M3 server side. ADRs 0002, 0003, 0004 and 0006 fixed stock, money, offline and
cash sessions. This one records the defaults chosen while building the API.

## Decision

**Cash session**
- One open session per operator per store (partial unique index
  `cash_sessions_one_open_per_operator`) **and** one per register (ADR 0006).
- A store with no register gets `C1` ("Caixa 1") on first use.
- A sale takes the `FOR SHARE` lock of its session row; close takes `FOR UPDATE`.
  Expected cash is therefore exact: a sale is either in the close or refused (422).
- A cashier only sees sessions and sales they opened. Owner and manager see all.

**Sale**
- `clientRequestId` is unique per store. A repeat (also in parallel) returns the
  stored sale with 200; the first call returns 201. The code `<register>-<seq>`
  comes from the device; a clash with another request is 409 `sale_code_taken`.
- Prices: ONLINE must match the catalog (409 `sale_price_changed`, with the
  current prices). OFFLINE_SYNC keeps the price the customer was charged.
- Stock: ONLINE out of stock is 409 `stock_insufficient` (conditional UPDATE,
  ADR 0002). OFFLINE_SYNC is never refused: the balance may go negative and
  the sale is flagged `hasStockConflict` (list with `GET /sales?hasStockConflict=true`).
  Everything else an offline sale skips is marked for review (ADR 0013).
- A withdrawal larger than the expected cash in the drawer is 422
  `cash_withdrawal_above_drawer`, without the expected amount (blind close). It
  takes the session row `FOR UPDATE`, so two cannot spend the same money.
  Refusals are audited, because retrying amounts would reveal the ceiling.
- Payments must add up to the total to the cent. Change exists only for CASH
  (`tenderedCents` - amount). Pix and card are simulated: recorded as approved.
  Card fee is a snapshot of the store rule at the time of sale.
- Items keep their typed order (`position`). The sale discount is spread by
  largest remainder (ADR 0003).

**Approvals (manager PIN)**
- Needed online for: discount above **10 %** (any single line, or the whole
  sale), selling without stock (`stockOverride`), and cancelling (cashier).
- Owner or manager acts alone and is recorded as approver. A cashier sends
  `approval: { pin }`; only PINs of owners/managers of the same store count.
- PIN is 4-8 digits, stored with scrypt (random salt), never logged (log
  redaction of `pin` and `pinHash`).
- Rate limit counts only failures: 5 per requester and 20 per store in 15
  minutes, then 429 `approval_rate_limited` (with `retryAfterSeconds`) even
  for the right PIN. The store limit holds back only requesters with a wrong
  attempt of their own, so one clerk cannot lock the owner out. A right PIN
  clears the requester's count (not the store's). Reaching the requester limit
  locks them for 15 minutes; every new lockout within a day doubles it (30, 60,
  … up to 24 h) and a right PIN does not reset that level. Counters are in memory per process (same trade-off as the
  global rate limit without Redis).
- When several approvers have the same PIN, an owner is picked before a manager,
  and among equals the oldest PIN wins.
- Offline discounts are never blocked; without an approval they are marked for
  review (ADR 0013).

**Cancel**
- Never deletes. The status flips once (`COMPLETED` to `CANCELLED`, a concurrent
  second cancel gets 409), stock returns by `SALE_CANCEL` movements.
- Cash is refunded by a `REFUND` cash movement in the original session if still
  open, else in the canceller's open session, else 409
  `sale_no_session_for_refund`. Pix and card are returned by hand: the response
  lists them as `handledBy: MANUAL` (no gateway in this phase).
- The approver is stored and returned as `cancelApprovedById`.
- A sale with returns cannot be cancelled (409 `sale_has_returns`).

**Cost fields**: `unitCostCents` and `feeCents` are sent only to roles with
`stockCost:read` (owner, manager).

## Addendum (fourth QA round)

- Refusing a withdrawal above the drawer lets the operator probe the expected
  amount. After **3 refusals in one session** every new withdrawal of a cashier
  needs a manager PIN (403 `approval_required`, reason `withdrawal`), whatever
  the amount. The count is stored on the session and changed under its lock.
- Changing an approval PIN needs the current PIN or the account password.
- Over the store limit, a requester is held back only after 2 own wrong PINs.
- A replayed `clientRequestId` returns the sale only to its cashier or to an
  owner or manager.

## Not done (on purpose)

- Fiscal document, real card/Pix, customers, public receipt link
  (`/receipts/:token`): only authenticated receipt data exists.
- Card/Pix financial entries (finance module is out of scope).
- Approval for cash withdrawals (sangria) above a limit.
- `GET /pos/catalog` snapshot and `/pos/manager-approvals` token from the API
  map: replaced by `POST /approvals/check` and the inline `approval.pin`.

## Consequences

- The POS can validate a PIN before submitting (`/approvals/check`), but the
  sale route always verifies it again.
- Approval counters reset on restart.
