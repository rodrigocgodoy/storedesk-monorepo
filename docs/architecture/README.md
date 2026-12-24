# Architecture decisions — Storedesk

Short decision records (one page each). Each one states the decision, the
alternative we dropped and what it costs us. Code follows these; if the code
needs to break one, change the record first.

| # | Decision | Status |
|---|---|---|
| [0001](./0001-stock-ledger.md) | Stock is an append-only movement ledger with a balance projection | Accepted |
| [0002](./0002-last-unit-concurrency.md) | Selling the last unit: one conditional `UPDATE` decides | Accepted |
| [0003](./0003-money-and-quantities.md) | Integer cents, integer thousandths, and how we round | Accepted |
| [0004](./0004-offline-pos.md) | Offline POS: local queue, idempotency key, stock conflicts | Accepted |
| [0005](./0005-store-scope-and-roles.md) | Store scope on every query; owner, manager, cashier | Accepted |
| [0006](./0006-cash-session.md) | Cash session: float, sangria, suprimento, blind count | Accepted |
| [0007](./0007-ai-data-access.md) | AI reads through a read-only role and writes only drafts | Accepted |
| [0008](./0008-barcode-lookup.md) | Barcode suggestion from public bases (ODbL) and in-house EAN-13 | Accepted |
| [0009](./0009-purchase-receiving-and-cost.md) | Receiving purchases and weighted average cost | Accepted |
| [0010](./0010-sales-cash-and-approval.md) | Cashier sales, cash session guards and manager approval | Accepted |
| [0011](./0011-qa-m2-fixes.md) | M2 QA fixes: stock count, audit trail, rate limit | Accepted |
| [0012](./0012-finance-and-reports.md) | Finance and reports: what counts, fees, cash flow and month result | Accepted |
| [0013](./0013-sale-review.md) | Review of sales that skipped a control | Accepted |
| [0014](./0014-sale-returns.md) | Returns of completed sales | Accepted |

Other documents:

- [api-map.md](./api-map.md): API modules, operationIds and required roles.
- [ai.md](./ai.md): how the AI works, limits, cost and the demo cache.
- [tech-debt.md](./tech-debt.md): known debt and the milestone it must be paid by.

Schema: `packages/database/prisma/schema.prisma`, section "Storedesk domain models".
Fiscal documents (NFC-e, SAT, NF-e), TEF, SaaS billing and a native app are out
of scope for the portfolio version.
