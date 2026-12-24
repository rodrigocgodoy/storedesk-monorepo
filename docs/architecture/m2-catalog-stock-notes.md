# M2 notes: catalog and stock (decisions to review)

- **Roles**: `owner`, `manager`, `cashier` live in `packages/utils/src/permissions.ts`. Default member role is `cashier` (migration sets the column default). Resources: `catalog`, `supplier`, `stock` (`read`, `history`, `adjust`), `stockCost` (`read`). Cashier: catalog read and stock read only, never costs. Platform `user.role = admin` is separate and untouched.
- **Store scope**: `requireStore` (`apps/api/src/utils/store.ts`) takes the active organization from the session. 401 without session, 403 without active store or too low a role, 404 (never 403) for rows of another store. Bodies never carry `organizationId`.
- **Errors**: `DomainError(status, i18nKey, data)` is translated by the error handler. Stock shortage is `409` with `code: "stock_insufficient"` and `variants[]` listing every short variant.
- **Ledger**: `modules/stock/ledger.ts` is the only writer of `stock_movements` (guarded by `stock-ledger-only.test.ts`). The demo seed is the one exception: it runs outside the API.
- **Last-unit rule**: `applyMovement` runs the conditional `UPDATE ... AND "quantityMilli" + delta >= 0` first and only creates the `stock_levels` row when the UPDATE touched nothing and the row does not exist. Doing the INSERT first made the second writer wait on the INSERT and broke the ordering; the concurrency test (two sales of the last unit, exactly one wins) covers it. Multi-line decrements lock in `variantId` order (no deadlock) and are all-or-nothing.
- **allowNegativeStock**: read from `store_settings`; defaults to `false` when there is no settings row. Selling without stock needs a manager override (the PIN flow itself waits for M3).
- **Quantities**: integer thousandths; `UNIT` products accept whole quantities only. Money: integer cents (`@repo/money`).
- **AI reader role**: migration creates `storedesk_ai_reader` without password (read-only, no `customers` PII columns). Deploy sets the password with `ALTER ROLE` from `DATABASE_AI_READER_URL`.
- **Deferred**: manager PIN; purchases receiving.
- **Seed**: `pnpm db:seed:demo` (optional `SEED_OWNER_EMAIL` to make an existing user owner). Idempotent by slug, name, sku and barcode. Also uploads product photos from `packages/database/prisma/seed-assets/products/` when `S3_*` is set (skipped with one log line otherwise).

## QA review fixes (decisions)

- **R1 (roles, per ADR 0005)**: team (invite, change role, remove), store settings and API keys are owner only. The manager role no longer carries the Better Auth `adminAc` statements, so it has no `organization`, `member`, `invitation`, `team` or `ac` permission; it keeps catalog, suppliers and stock. API key create/revoke checks `owner`.
- **D9**: store deletion is disabled (`disableOrganizationDeletion: true` in the organization plugin). The domain tables have no FK to `organization` (see tech-debt.md), so a delete would orphan sales, stock and finance rows. A store is closed by an admin job in the future, not by this endpoint.
- **D1**: every quantity field is capped at int4 (2147483647). `applyMovement` does its arithmetic in bigint inside the conditional UPDATE and answers `409 stock_balance_out_of_range` when the resulting balance would not fit.
- **D2**: the `storeGuard` preValidation hook of each store route refuses NUL characters and lone surrogates in body, query and params (keys included) with 400, after the session and role checks.
- **R2**: session and role run in `preValidation`, before body validation: anonymous 401, wrong role 403, never 400. `requireStore` caches the result per request, so handlers do not repeat the lookups.
- **D3**: in a strict store only a movement that makes the balance negative is refused; a positive movement always passes, even when the balance is already negative.
- **D4 / I1**: every list orders by its natural key and then by `id`.
- **D5**: `q` on `/products` and `/suppliers` escapes `%`, `_` and `\` (shared `escapeLike`).
- **D6**: category moves run in a transaction holding `pg_advisory_xact_lock` per store, so the cycle check cannot be raced.
- **D7**: adding a variant to an archived product answers `409 catalog:productArchived` (nothing is created).
- **D8**: `applyMovement` verifies that the variant belongs to the store before it creates a `stock_levels` row, so every stock write is scoped, not only the HTTP ones.
- **Photos**: `POST /products/:id/image-upload` returns a presigned POST (PNG/JPEG/WebP, `PRODUCT_IMAGE_MAX_BYTES`, default 5 MB, enforced by the storage policy; key `stores/<store>/products/<product>/<uuid>.<ext>`). The client uploads, then confirms with `PUT /products/:id/image` or `PUT /variants/:id/image` (`{ key }`, or `null` to remove). The key must belong to that product and store. Owner/manager only; 503 without storage. Product and variant responses carry `imageKey` and `imageUrl`. New column `product_variants.imageKey` (migration `20261225000000_variant_image_key`).
