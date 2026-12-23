# 0002 — Two cashiers, one last unit

## Decision

The stock decrement for an online sale is one conditional statement on the
projection row, inside the sale transaction:

```sql
UPDATE stock_levels
   SET "quantityMilli" = "quantityMilli" - $qty, "updatedAt" = now()
 WHERE "variantId" = $variant
   AND "organizationId" = $org
   AND "quantityMilli" >= $qty
RETURNING "quantityMilli";
```

- 1 row back: stock taken; insert the `SALE` movement with
  `balanceAfterMilli` from `RETURNING`.
- 0 rows back: not enough stock; the whole sale rolls back and the API answers
  `409` (`stock_insufficient`, with the variants that failed).

Postgres row locks do the queueing: the second cashier's `UPDATE` waits for the
first transaction, then re-checks the `WHERE` against the committed value and
gets 0 rows. No `SELECT … FOR UPDATE`, no retry loop, no isolation level change.

To avoid deadlocks when two sales share several variants, the service always
updates variants **sorted by id**.

## Exceptions

- `StoreSettings.allowNegativeStock = true`: the condition is dropped (some
  stores prefer to sell and fix stock later).
- Manager override: the POS shows "stock says 0, sell anyway?"; a manager
  approves, the sale is sent again with `stockOverrideById` and skips the
  condition. The goods are physically in the customer's hand, so the system
  must not block a real sale forever.
- Offline sales are never rejected for stock (ADR 0004).

## Test (README highlight)

Integration test with two connections and forced ordering, not timing:
connection A takes the row lock and waits on a barrier; connection B starts its
sale and is observed waiting in `pg_stat_activity`; A commits; B must get
`409`, and the final balance is 0 with exactly one `SALE` movement. The test
must fail if the `AND "quantityMilli" >= $qty` condition is removed.

## Alternatives dropped

- **Read balance, check in code, then write.** The classic race: both read 1,
  both sell.
- **`SERIALIZABLE` transactions with retry.** Correct but makes every sale pay
  for retries and spreads retry handling through the code.
- **Optimistic `version` column.** Same result as the conditional update with
  one more column and a retry loop.
- **Postgres `CHECK (quantityMilli >= 0)`.** Would also block the exceptions
  above, and turns a business answer into a constraint error.
