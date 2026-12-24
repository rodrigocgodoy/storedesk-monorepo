# 0014 — Returns of completed sales

## Context

Cancelling a sale is all-or-nothing and is blocked once a return exists. Stores
need to take back some items of a finished sale, put them back on the shelf and
give the money back.

## Decision

- `POST /sales/:saleId/returns` returns whole or part of the items of a
  `COMPLETED` sale. Idempotent by `clientRequestId` (same body replays with 200;
  the same id on another sale or by another cashier is a 409).
- Per line the server keeps `returnedQuantityMilli`; asking for more than what
  is left is a 422 with `remainingMilli`. The refund is pro rata of the line
  total (what the customer really paid, discount included); the last unit takes
  the cents left over. The sale row is locked, so two returns cannot overlap.
- Stock: each line with `restock: true` becomes a `RETURN` movement in the
  stock ledger (still the only writer of `stock_movements`). `restock: false`
  (damaged item) gives the money back but not the stock.
- Money: `CASH` writes a `REFUND` movement in the cash drawer (negative amount),
  on the original session when it is still open, otherwise on the caller's open
  session (409 `sale:noSessionForRefund` if there is none). `PIX` and
  `CARD_REVERSAL` are a registered manual refund: no drawer movement
  (`handledBy: MANUAL`). Pix needs a Pix payment on the sale, card reversal
  needs a card payment.
- Who: owner and manager, or a cashier with the manager PIN (reason `return`,
  same lockout rules as ADR 0010). `returns.approvedById` records who approved.
- Audit: `sale.return` with items, total, method and approver.
- Reports: revenue is net of returns made in the range (by return date), cost
  of restocked items comes back, the dashboard and sales summary expose
  `returnsCents`. The cash flow counts the refund (cash, Pix or card) as an
  outflow on the day of the return, in forecast and realized, and in the
  opening balance of later ranges. Sales by hour stays an activity chart and
  does not subtract returns.

## Consequences

- A sale with returns still cannot be cancelled (`sale_has_returns`).
- Card fees already charged are not given back by this feature.
- `cardFee` of the original sale is not reduced on partial returns.
