# M2 notes: catalog and stock (decisions to review)

- **Roles**: `owner`, `manager`, `cashier` live in `packages/utils/src/permissions.ts`. Default member role is `cashier` (migration sets the column default). Resources: `catalog`, `supplier`, `stock` (`read`, `history`, `adjust`), `stockCost` (`read`). Cashier: catalog read and stock read only, never costs. Platform `user.role = admin` is separate and untouched.
- **Store scope**: `requireStore` (`apps/api/src/utils/store.ts`) takes the active organization from the session. 401 without session, 403 without active store or too low a role, 404 (never 403) for rows of another store. Bodies never carry `organizationId`.
- **Errors**: `DomainError(status, i18nKey, data)` is translated by the error handler. Stock shortage is `409` with `code: "stock_insufficient"` and `variants[]` listing every short variant.
- **Ledger**: `modules/stock/ledger.ts` is the only writer of `stock_movements` (guarded by `stock-ledger-only.test.ts`). The demo seed is the one exception: it runs outside the API.
- **Last-unit rule**: `applyMovement` runs the conditional `UPDATE ... AND "quantityMilli" + delta >= 0` first and only creates the `stock_levels` row when the UPDATE touched nothing and the row does not exist. Doing the INSERT first made the second writer wait on the INSERT and broke the ordering; the concurrency test (two sales of the last unit, exactly one wins) covers it. Multi-line decrements lock in `variantId` order (no deadlock) and are all-or-nothing.
- **allowNegativeStock**: read from `store_settings`; defaults to `false` when there is no settings row. Selling without stock needs a manager override (the PIN flow itself waits for M3).
- **Quantities**: integer thousandths; `UNIT` products accept whole quantities only. Money: integer cents (`@repo/money`).
- **AI reader role**: migration creates `storedesk_ai_reader` without password (read-only, no `customers` PII columns). Deploy sets the password with `ALTER ROLE` from `DATABASE_AI_READER_URL`.
- **Deferred**: product image upload endpoint; manager PIN; purchases receiving.
- **Seed**: `pnpm db:seed:demo` (optional `SEED_OWNER_EMAIL` to make an existing user owner). Idempotent by slug, name, sku and barcode.
