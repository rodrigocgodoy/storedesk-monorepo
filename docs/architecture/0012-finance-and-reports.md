# 0012 — Finance and reports

## Context

M4 server side: the `finance/` and `reports/` modules of the API map. The
dashboard must match the sales of the store, and the report functions are
reused by the AI tools (ADR 0007).

## Decision

**Sales figures** (dashboard, sales summary, product reports, session profit)
- Only `COMPLETED` sales count. A cancelled sale counts for nothing.
- Revenue is the sale total (after line and sale discounts). Gross profit is
  revenue minus the cost recorded on each sale item; today's cost is not used.
- **Card fees do not reduce** revenue or gross profit in these figures, so the
  product lines add up to the dashboard. The sales summary reports the fees in
  a separate field.
- Days and hours are those of the store time zone.
- The dashboard compares with the same number of days right before the period,
  cut at the same time of day (`previous.until`). `month` on day 24 compares
  with the 24 days before the 1st, not with the same days of last month.
- Product reports carry the current photo and stock of the active variants.
- Report functions are read-only, take the store id as first argument and know
  nothing about HTTP (`modules/reports/service.ts`).
- The session gross profit exists only in the owner and manager view of a cash
  session. The cashier schema has no such field.

**Profit and loss (month)**
- Revenue, then card fees, net revenue, cost of goods sold, margin, other
  income, expenses by category and result. This is the only place where fees
  reduce revenue.
- Entries count in the month of their **due date** (paid amount once paid).
- Supplier payments (category `suppliers` or linked to a purchase) are not
  expenses: the goods are already in the cost of goods sold.
- Receivables in the `sales` category are not added: sales come from the POS.

**Cash flow (per day, at most 93 days)**
- Forecast: entries not cancelled, on their due date. Realized: paid entries,
  on the day they were paid.
- With the opening balance, an entry counts once: paid before the range, it is
  not forecast again; paid in the range and due outside it, it is forecast on
  the payment day; open and overdue before the range, it is forecast on the
  first day of the range. A paid entry counts what was really paid (interest,
  discount), in the forecast and in the opening balance of the next range.
- Sale money is derived from the payments, net of the fee recorded at the sale,
  on sale day + `settlementDays` of the current rule (0 without rule). No
  financial entry is created for card or Pix sales.

**Entries, categories, fee rules**
- Payable goes with an expense category, receivable with an income one.
- Only open entries can be edited or settled. Open and paid ones can be
  cancelled, which is how a wrong settlement is undone.
- Default categories are created per store on first use. They cannot be
  archived.
- Installment ranges of the same method cannot overlap; only credit has more
  than one installment. A new rule does not change the fee of past sales.

## Dropped

- Creating one receivable per card sale: a ledger to reconcile with no bank
  integration behind it.
- Net-of-fee gross profit everywhere: product and order figures would need the
  fee split across items.

## Cost

- A sale payment freezes its card fee (`feeCents`) and its settlement time
  (`settlementDays`) when the sale is made. The cash flow, realized and
  forecast, reads these, not the current rule: changing a rule only affects
  later sales. The migration filled old payments with the rule in force at that
  moment.
- Supplier entries typed by hand in another category count as expense again.
- Receiving a purchase creates a payable only when the request sends `payable`
  (due date, optional amount); `clientRequestId` makes a resend a no-op.
- Returns (ADR 0014) are subtracted: revenue is net of returns made in the
  range, the cost of restocked items comes back, and the cash flow counts the
  money given back on the day of the return.
