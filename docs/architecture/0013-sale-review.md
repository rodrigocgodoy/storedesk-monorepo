# 0013 — Review of sales that skipped a control

## Context

An offline sale already happened, so the server never refuses it for a business
rule (ADR 0004). Before this decision it also did not mark it: discount, price,
item and date controls could be skipped by sending `origin: OFFLINE_SYNC`.

## Decision

- `sales.reviewReasons` lists why an owner or manager has to look at a sale.
  Only `OFFLINE_SYNC` sales get reasons; online sales with the same problem are
  still refused.

| Reason | When |
| --- | --- |
| `DISCOUNT_ABOVE_LIMIT` | above 10 % (line or sale) with no approval |
| `PRICE_MISMATCH` | unit price differs from the catalog at sync time |
| `ITEM_UNAVAILABLE` | archived or inactive variant |
| `OUTSIDE_SESSION_WINDOW` | `occurredAt` more than 5 minutes before the session opened, or ahead of the server |
| `STOCK_CONFLICT` | stock went below zero |

- Offline discount approval: a valid `approval.pin` from a cashier, or an owner
  or manager selling on a session they opened. A manager who sends somebody
  else's queue approves nothing. The role is the one held at sync time, so a
  demoted manager no longer approves.
- `hasStockConflict` keeps its meaning (below zero, any origin). A conflict a
  manager allowed online has no `STOCK_CONFLICT` reason.
- `needsReview` = has reasons and `reviewedAt` is empty. Owner and manager list
  with `GET /sales?needsReview=true` and close with
  `POST /sales/:saleId/review` (once; `reviewedById`, `reviewedAt`,
  `reviewNote`). Cashiers receive none of these fields.
- Existing offline stock conflicts are backfilled by the migration.

## Not covered

- An offline sale whose cash session was already closed is still refused (422
  `cash_session_closed`), to keep the closed expected cash exact.
- Price is compared with the catalog at sync time: a price changed after the
  sale also flags it.
- Older sales are not re-checked for discount, price, item or date.

A manager cannot review a sale they made themselves (403 `sale_review_own`);
the owner can.
