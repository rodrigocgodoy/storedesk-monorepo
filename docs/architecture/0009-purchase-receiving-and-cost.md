# 0009 — Receiving purchases and the variant cost

## Context

The back office "Entrada" posted a positive `ADJUSTMENT` and never touched the
cost. The schema already modelled purchases (`purchases`, `purchase_items`,
`PURCHASE` movements) and says `costCents` is a moving average, but no ADR
fixed the rule. ADR 0001 left "Cost" open.

## Decision

`POST /purchases` registers goods already received, in one transaction:

1. `purchases` row (`RECEIVED`, `receivedAt`, supplier optional) and its items.
2. One `PURCHASE` movement per item, linked by `purchaseItemId` (unique per
   type, so an item can never post twice), through the ledger (ADR 0001).
3. `stock_levels` is updated by that same movement.
4. `product_variants.costCents` moves to the **weighted average cost**.

Average cost, in integer cents (bigint arithmetic, rounded half up):

```
new = (balanceBefore * oldCost + qty * unitCost) / (balanceBefore + qty)
```

- `balanceBefore` is the balance right before this receipt. When it is zero or
  negative the stock carries no value, so `new = unitCost`.
- A zero unit cost is a valid cost (a gift): it pulls the average down.
- Several lines of one variant in a receipt are applied in order, each seeing
  the balance left by the previous one.
- Sales, losses and adjustments never change the cost.
- The response lists `costChanges` (from and to, per variant) so the screen can
  show what moved.

## Concurrency

Lines are processed sorted by variant id (same lock order, no deadlocks). The
movement's `UPDATE stock_levels` takes the variant's row lock; two receipts of
one variant therefore run one after the other and the second reads the cost the
first committed. A test receives twice at once and checks the result equals the
sequential one.

## Access

Create needs `stock: adjust`; list and detail need `stockCost: read`. That is
owner and manager. A cashier gets 403 on all three, so a cost never reaches
the cashier. Every query carries the store id; another store's purchase is 404.

## Not done (M2)

- Purchase orders (`DRAFT`/`ORDERED`) and partial receiving.
- The payable (`financial_entries`) a purchase could open.
- Undoing a receipt (use a stock adjustment; the cost stays).
- Manually edited variant costs are overwritten by the next receipt's average.
