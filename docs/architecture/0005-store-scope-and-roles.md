# 0005 — Store scope and roles

## Store scope

A store is a Better Auth organization. The active store comes from
`session.activeOrganizationId`, and membership is checked on every request.

- **Every domain table has `organizationId`**, including child tables
  (`sale_items`, `stock_movements`…). Any query can filter by store directly,
  without trusting a join.
- Services take `organizationId` as their **first argument** and every
  `where` includes it. A record of another store is answered as `404`, never
  `403`, so ids do not leak existence.
- Request bodies never carry `organizationId`; it always comes from the session.
- Unique keys are per store (`@@unique([organizationId, sku])`, barcodes,
  sale code, `clientRequestId`).
- Test rule: each module has one test that creates two stores and proves store
  B cannot read or change A's records through any route of the module.

Row Level Security is not used now: it adds a per-request `SET` and fights
with the pooled Prisma client. The read-only AI role (ADR 0007) is the place to
add it first if we ever do.

## Roles

Better Auth organization roles, replacing the boilerplate's
`owner | admin | member` in `@repo/utils/permissions` (M2):

| Area | owner | manager | cashier |
|---|---|---|---|
| POS: sell, discount within limit, sangria/suprimento | ✓ | ✓ | ✓ |
| POS: discount above limit, sell without stock, cancel sale | ✓ | ✓ | — (needs manager approval) |
| Catalog: read names, prices, barcodes, stock | ✓ | ✓ | ✓ |
| Catalog: costs, margins, edit | ✓ | ✓ | — |
| Purchases, counts, adjustments | ✓ | ✓ | — |
| Sales list, returns | ✓ | ✓ | own session only |
| Cash: see expected amount and difference | ✓ | ✓ | — |
| Finance, reports, dashboard, AI chat | ✓ | ✓ | — |
| Team, store settings, card fees, delete store | ✓ | — | — |

The cashier never receives cost or finance data: catalog responses use two Zod
schemas (`…PublicSchema` without `costCents`, `…Schema` with it) and the route
picks by role. Hiding a field in the UI is not enough.

A manager approval at the POS is a manager typing their PIN or password on the
cashier's device; the request carries the approver id and goes to the audit log.

## Alternatives dropped

- **Store id in the URL (`/stores/:id/products`).** Explicit, but makes it
  easy to forget the membership check; the session already has the store.
- **Filtering only on parent tables.** Child-table queries (stock history,
  items report) would rely on a join to stay in scope.
