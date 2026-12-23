# 0003 — Money in integer cents, quantities in thousandths

## Decision

- **Money**: `Int` cents everywhere (`*Cents`). Never `Float`, never `Decimal`
  in application code. Formatting to "R$ 12,34" happens only at the edge (UI,
  receipt) through `@repo/i18n`.
- **Quantity**: `Int` thousandths (`*Milli`). 1 unit = 1000; 1 kg = 1000, so
  1 milli of a KG item is 1 g. One integer type covers items sold per unit and
  per kilogram; `ProductUnit` says how to show it. A UNIT item must have a
  quantity that is a multiple of 1000 (validated in Zod).
- **Prices** are per unit or per kg (`priceCents`), and lines are computed as
  `round(quantityMilli × unitPriceCents / 1000)`.
- **Card fees** in basis points (`feeBasisPoints`, 1 bp = 0.01 %).

`Int` caps a single value at about R$ 21 million, far above any store row.
Totals over long periods are summed in SQL as `bigint`.

## Rounding

One helper (`roundHalfUp`) in a shared package, used by API and POS so the
offline receipt matches the server to the cent.

1. **Line amount** (kg items): half-up to the cent. 0.347 kg × R$ 39,90 =
   1384.53 → 1385 cents.
2. **Percent discount on a line**: computed on the line amount, half-up, then
   stored as `discountCents`. The percent itself is not stored.
3. **Discount on the whole sale**: stored once as `orderDiscountCents` and spread
   across lines proportionally to their amount with the **largest remainder**
   method, so the shares (`orderDiscountShareCents`) add up exactly. This is
   what makes a later partial return refund the right amount.
4. **Return refund**: pro rata of the line total for the returned quantity;
   the last return of a line takes the remainder, so the sum of refunds never
   exceeds what was paid.
5. **Card fee**: half-up on `amount × bp / 10000`.
6. **Change**: exact, `tendered − cash due`. No rounding to 5 or 10 cents: the
   consumer code forbids rounding against the customer. A store that wants it
   can give a discount (in the customer's favour) as a normal discount.

## Alternatives dropped

- **`Decimal(12,3)` for quantities and `Decimal(12,2)` for money.** Exact, but
  Prisma returns `Decimal.js` objects that leak into Zod, JSON and the POS;
  every comparison needs a library call. Integers serialise as plain numbers.
- **Separate columns for units and grams.** Two code paths for every stock
  rule.
- **Banker's rounding.** Correct for statistics, surprising on a receipt.
