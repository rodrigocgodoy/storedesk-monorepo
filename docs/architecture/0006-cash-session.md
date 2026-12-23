# 0006 — Cash session

## Decision

A cash session is one shift of one register (`cash_sessions`). At most one
`OPEN` session per register, enforced by a partial unique index written by hand
in the migration (Prisma cannot express it):

```sql
CREATE UNIQUE INDEX cash_sessions_one_open_per_register
  ON cash_sessions ("registerId") WHERE status = 'OPEN';
```

Every cash in or out of the drawer is a signed row in `cash_movements`:

| Type | Sign | When |
|---|---|---|
| `OPENING_FLOAT` | + | opening, the counted change float |
| `SALE` | + | cash part of a sale, net of change |
| `REFUND` | − | cash refund for a cancellation or return |
| `WITHDRAWAL` (sangria) | − | cash taken to the safe; reason required |
| `SUPPLY` (suprimento) | + | more change put in; reason required |

**Expected cash = `SUM(amountCents)` of the session.** Pix and card are not in
the drawer and are not part of the expected amount; they are reported per
method from `sale_payments`.

## Flow

1. **Open**: cashier counts the float; the row and its `OPENING_FLOAT`
   movement are created together. Needs network.
2. **During the shift**: sales and refunds write cash movements in the same
   transaction as the sale. Sangria above a store limit asks for a manager
   (`approvedById`). All of these can be queued offline (ADR 0004).
3. **Close (blind count)**: the cashier types the counted amount, optionally
   per note and coin (`countBreakdown`), **without seeing the expected
   amount**. The API freezes `expectedCents` and `differenceCents`
   (`counted − expected`, negative = missing) and answers the cashier with
   "closed", not with the numbers. Owner and manager see the difference.
4. **Summary**: after closing, a summary (AI or fixed template) can be shown to
   owner or manager and attached with "save" (`closingSummary`). Never before
   the blind count, so it cannot reveal the expected amount.

A closed session is immutable. A correction after closing is an audit-logged
note, not an edit of the counted value.

## Alternatives dropped

- **Show expected cash during close.** Easier, but the count stops being a
  check: the cashier just types the number on screen.
- **Store only totals on the session (no movements table).** Loses who did
  each sangria and when, which is what a manager asks first.
- **One session per user instead of per register.** A drawer is physical:
  two cashiers on the same drawer would split the money but not the count.
