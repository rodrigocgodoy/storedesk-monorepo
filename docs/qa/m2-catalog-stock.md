# QA report: M2 backend (catalog, suppliers, stock ledger, demo seed)

- **Branch under test:** `feat/catalog-stock`, head `be43256` (6 commits on top of `main` `417e0d8`)
- **QA branch:** `qa/m2-catalog-stock` (this report and `apps/api/test/qa-m2-catalog-stock.int.test.ts`)
- **Date:** 2026-12-23
- **Verdict:** **merge after fixes** (D1 and D2 before merge; D8 before the first sale route in M3; the rest can be follow-ups, see the table)

Nothing was found in the three areas that would block a merge outright: store isolation, cashier
cost visibility and the last-unit rule all held under every attempt made over HTTP. The defects
are about bad input turning into 500, two rules that are wrong at the edges, and two latent gaps
that become real when sales and store deletion are used.

## How it was tested

- Own worktree, own database: Postgres 16 in a throwaway container (`qa-sd-pg`, port 55451,
  database `storedesk_qa`), 9 migrations applied from zero. The project's own containers
  (`storedesk-postgres`, `storedesk-redis`) and other projects were not touched.
- **Real API** (`apps/api` started from the worktree on `127.0.0.1:3349`, `REDIS_URL` empty,
  `RATE_LIMIT_MAX` raised for the fuzz), **real sessions**: users signed up through Better Auth,
  stores created through the organization routes, members invited and accepted. No test headers.
  The harness and each script are in the evidence folder (`lib.mjs`, `t1`…`t6`).
- The project's integration suite (`pnpm test:db`) for the automated part, plus 10 tests added on
  the QA branch.
- Evidence (scripts and logs): `/Users/rodrigocgodoy/OpenBot/Shared/projetos/storedesk/qa-m2/`.

## Claims rechecked (priority 6)

| Claim | Result | Evidence |
| --- | --- | --- |
| Lint clean | **Exit 0**, 268 files. Not zero warnings: 11 warnings + 1 info. Three of the warnings are in the new tests (`noExplicitAny` at `catalog.int.test.ts:12`, `stock.int.test.ts:13`, `suppliers.int.test.ts:12`); the rest were already on `main`. | `lint.log` |
| Build 11/11 | Confirmed, forced, 0 cached. | `build-force.log` |
| `pnpm test:db` green, api 145 | Confirmed, forced: api 31 files / 145 tests, ui 19, env 5, admin 5, app 15, no skips. | `test-db-force.log` |
| Migration applies on a clean DB | Confirmed: 9 migrations, `migrate diff` reports no difference. All 41 `*Cents` / `*Milli` / `*BasisPoints` columns are `integer`; no `numeric` or float column. | `migrate-clean.log` |
| Seed idempotent, 40 products / 191 variants | Confirmed: two runs, both exit 0, same counts (40 products, 191 variants, 191 barcodes, 191 levels, 170 movements, 4 suppliers, 8 categories), sum of levels = sum of movements = 773500, no drift. | `seed-1.log`, `seed-2.log` |
| Concurrency test fails without the guard | Confirmed: with `AND "quantityMilli" + delta >= 0` removed from `ledger.ts`, `stock-concurrency.int.test.ts` fails 3 of 6, `stock.int.test.ts` fails 1, and the 2 HTTP last-unit tests added here fail. Restored afterwards (`git checkout`), everything green again. | `sabotage-guard.log` |
| OpenAPI spec in sync | `pnpm openapi` regenerates `apps/api/openapi.yaml` with no diff. | `openapi.log` |

With the QA test file added: api 32 files / 155 tests pass (`test-db-with-qa-tests.log`); lint
count unchanged (`lint-with-qa-tests.log`).

## Results by priority

### 1. Store isolation: 144 checks, 0 failures (`t1-isolation.log`)

Two stores, each with owner, manager and cashier, same SKUs, barcodes and category names in both.

- Lists and filters (`/categories`, `/products`, `/suppliers`, `/stock`, `/stock/movements`,
  with `q`, `categoryId`, `supplierId`, `variantId` of the other store): only own rows, or empty.
- By id (product, variant, barcode, supplier, category of the other store) on every read and
  write route: **404, identical to an unknown id**. No row of the other store changed.
- Cross-references in a body (other store's `categoryId`, `supplierId`, `parentId`,
  `variantId` in an adjustment): 404, nothing written.
- `organizationId` sent in the body is ignored. `GET /barcodes/:code` with a code that exists
  only in the other store: 404.
- Forged `x-test-user` / `x-test-org` headers against the real API: 401. A user who is not a
  member cannot set the other store as active. A removed member gets 403 on the next request.
- All 22 new routes without a session: 401.

### 2. Roles: every new route × owner / manager / cashier (`t2-roles.log`, `t2b-cost-probe.log`)

- All 22 routes (25 variants with filters) returned the expected status for the three roles.
  Cashier: 200 on reads of categories, products, product detail, barcode lookup and stock; 403 on
  every write, on all of `/suppliers` and on `/stock/movements`. A refused write never changed data.
- Cashier never receives `costCents`, `supplierId` or the cost value in any response (probe with
  a distinctive cost, 918273; also asserted in the QA test file by key name and by value).
- Unknown or legacy `member.role` strings (`member`, `admin`, empty, `OWNER`, `superuser`) behave
  as cashier. A demoted manager loses write access and cost on the next request.
- Cashier cannot invite, promote itself or create an API key (403).
- Findings: R1, R2 and I1 below.

### 3. Last unit (`t3-last-unit.log`)

- 60 rounds of two concurrent `-1000` on stock 1000, by two different users: always one 201 and
  one 409 `stock_insufficient` (with `variants: [{ variantId, quantityMilli: 1000 }]`), level 0,
  ledger sum 0.
- 25 concurrent × 5 rounds: one 201, twenty-four 409. 30 concurrent on stock 5: exactly five 201,
  balances 4000…0.
- 120 concurrent mixed adjustments: only 201 or 409, final level = start + applied, ledger sum =
  level, no balance below zero at any point.
- A refused adjustment leaves no movement. `UNIT` refuses fractions (400), `KG` accepts them.
  `LOSS` positive and zero quantity: 400.
- `allowNegativeStock=true`: `-4` on stock 1 is accepted (balance -3000); back to `false`, a
  further decrement is 409.
- Whole store after all rounds: 0 variants where ledger sum ≠ level, 0 orphan movements.
- One failure: D3 below.

### 4. Numbers (`t4-numbers.log`, 1093 odd-input requests)

- Every number in every response is an integer. Decimals, numeric strings, `null`, booleans,
  arrays, negatives where not allowed, `1e999`, `NaN`, hex: 400. Malformed JSON, wrong content
  type, empty body, bad path parameters: 4xx. The API stayed up and ledger = level afterwards.
- **42 responses were 500**: D1 and D2 below.

### 5. Edges (`t5-edges.log`, `t6-misc.log`)

- Duplicate SKU (create product, add variant, update variant, with surrounding spaces): 409.
  Same SKU or barcode twice in one request: 400, nothing created. Duplicate barcode: 409, product
  not created. Bad barcode characters or 65 characters: 400.
- 12 concurrent creates with the same SKU, the same barcode and the same category name: exactly
  one 201 and eleven 409 each time, no orphan rows.
- There is no delete for products or variants (404), only archive. Archiving a product with
  movements: product and variants inactive, level and movements kept, hidden from `/products`
  (visible with `includeArchived=true`), barcode lookup 404, hidden from `/stock`, history still
  in `/stock/movements`.
- Categories: self-parent and descendant-parent refused (400), duplicate name 409, deleting a
  middle category detaches children and keeps products.
- Pagination: page past the end is 200 with empty `items` and the right `total`; `pageSize` 100
  accepted, 101 refused, default 50; `/stock` and `/stock/movements` return every row exactly once.
- Search: case-insensitive, finds SKU fragments and full barcodes, a product with two matching
  variants is counted once.
- Failures: D4, D5, D6, D7, D9 below.

## Defects

Severity is the QA view; "when" is a suggestion.

| Id | Severity | Summary | When |
| --- | --- | --- | --- |
| D1 | Medium | Quantities above 32-bit integer return 500 | Before merge |
| D2 | Medium | NUL character (or lone surrogate) in any text returns 500, for any signed-in user | Before merge |
| D8 | Medium (latent) | Ledger `decrement` does not check that the variant belongs to the store | Before the first sale route (M3) |
| D3 | Medium/low | Strict store refuses a stock entry on a negative balance | Follow-up |
| D4 | Medium/low | `/products` and `/suppliers` pages repeat and skip rows when names tie | Follow-up |
| D9 | Medium (pre-existing) | Deleting a store leaves its catalog, stock and suppliers behind | Decision needed |
| R1 | Medium (decision) | Manager can manage the team and store settings; ADR 0005 says owner only | Decision needed |
| D6 | Low/medium | Two concurrent re-parent requests create a category cycle | Follow-up |
| D5 | Low | `%` and `_` in `q` act as wildcards in `/products` and `/suppliers` | Follow-up |
| D7 | Low | A variant added to an archived product is active and shows in `/stock` | Follow-up |
| R2 | Low | Body validation runs before the session and role check | Follow-up |
| I1 | Low | `/stock/movements` has no tiebreaker, so the history can show an impossible balance order | Follow-up |

### D1. Quantities above 32-bit integer return 500 (medium)

`minStockMilli` and `openingStockMilli` are `int().min(0)` with no maximum, and the adjustment
`quantityMilli` has no bounds, while the columns are `integer` (max 2147483647).

Reproduce, as owner or manager:

- `POST /products` with a variant `"openingStockMilli": 2147483648` (or `"minStockMilli": 3000000000`) → 500.
- `POST /products/:productId/variants` and `PATCH /variants/:variantId` with the same values → 500.
- `POST /stock/adjustments` with `"quantityMilli": 2147483648`, `-2147483649` or `3000000000` → 500.
- Sum overflow: a variant created with `"openingStockMilli": 2147483647` (accepted, 201), then
  `POST /stock/adjustments` `"quantityMilli": 1` → 500. Also `+2147483647` on a balance of 5000.

Server log: Postgres `22003` "out of range for type integer". State is unchanged after the 500
(the transaction rolls back). Expected: 400 for out-of-range input, and 409 or 422 for a sum
that does not fit. Covered by `it.fails('DEFECT D1 …')`.

### D2. NUL character or lone surrogate in text returns 500 (medium)

Any string field or `q` parameter with `\u0000` reaches Postgres, which refuses it (`22021`
"invalid byte sequence for encoding UTF8: 0x00").

Reproduce:

- `POST /categories` `{"name":"a\u0000b"}` → 500. Same for product name and description, SKU,
  variant name, supplier name and notes, adjustment `reason`, a value inside `attributes`.
- `GET /products?q=%00`, `GET /suppliers?q=%00`, `GET /stock?q=%00` → 500.
- `GET /barcodes/%00` → 500. **This one works for a cashier** (anonymous gets 401).
- `"attributes": {"cor": "\ud800"}` (lone surrogate in a JSON column) → 500 ("unsupported
  Unicode escape sequence").

Expected: 400. One shared string refinement in the schemas would cover all of them. Covered by
`it.fails('DEFECT D2 …')`.

### D3. Strict store refuses a stock entry on a negative balance (medium/low)

The guard is `quantityMilli + delta >= 0`, applied to every movement, including positive ones.

Reproduce: set `allowNegativeStock=true`, adjust `-4000` on stock 1000 (balance -3000), set
`allowNegativeStock=false`, then `POST /stock/adjustments` `"quantityMilli": 1000` → 409
"Not enough stock". Only an entry that reaches zero or more in one step (`+3000`) is accepted.

Impact: after the setting is turned off, a partial receipt cannot be recorded, and the same guard
would block a purchase or a return on that variant in M3. Expected: a movement that raises the
balance is always accepted. Covered by `it.fails('DEFECT D3 …')`.

### D4. `/products` and `/suppliers` pages repeat and skip rows when names tie (medium/low)

Both lists order by `name` only. With 25 products of the same name and `pageSize=5`, walking the
pages returned 37 rows, 35 unique: 2 products appeared twice and 2 never appeared. `/suppliers`:
12 rows seen, 11 unique. `/stock` (`ORDER BY p.name, v.sku`) and `/stock/movements` walked clean.

Expected: a unique last sort key (`id`). Not in an automated test: it depends on the planner.

### D5. `%` and `_` in `q` act as wildcards (low)

`GET /products?q=%25` and `?q=_` return every product (4 of 4); same in `/suppliers` (3 of 3).
`q=\` finds nothing even when a name contains a backslash. `/stock` escapes these correctly.
Not a leak (the store filter still applies), only wrong results. Covered by `it.fails('DEFECT D5 …')`.

### D6. Concurrent re-parenting creates a category cycle (low/medium)

`assertNoCycle` reads before the update, with no lock. Two categories A and B, both at the root:
send `PATCH /categories/A {"parentId": B}` and `PATCH /categories/B {"parentId": A}` at the same
time. Both return 200 and A ↔ B point at each other in **14 of 15 rounds**. Sent one after the
other, the second request is refused (400).

Impact: both categories lose their root, and any tree walk in a screen can loop. Needs two
managers or a double submit, so low likelihood. Not in an automated test: timing dependent.

### D7. A variant added to an archived product is active and shows in `/stock` (low)

Archive a product, then `POST /products/:productId/variants` → 201 with `isActive: true`.
`GET /stock` then lists it (owner and cashier), while `/products` hides the product and
`GET /barcodes/:code` is 404. `/stock` filters on `v."isActive"` only. Expected: refuse the
variant (409) or filter `/stock` by the product too. Related: `POST /stock/adjustments` on an
archived variant is accepted (201). Covered by `it.fails('DEFECT D7 …')`.

### D8. Ledger `decrement` does not check variant ownership (medium, latent)

No HTTP route calls `StockService.decrement` in M2, so this cannot be reached from outside today.
At service level: `decrement(storeA, [{ variantId: <variant of store B with no stock_levels row> }], { managerOverride: true })`
resolves, writes a movement and creates a level of -1000 **owned by A for B's variant**. After
that, B's own `+5000` adjustment on the variant is refused (409) and B's `/stock` shows -1000.

Limits: when B's variant already has a level row the call is refused and B is untouched; without
the override it is refused. Every variant created through the API or the seed has a level row
(0 without one in the QA database), so it needs a variant inserted another way. `createAdjustment`
does check ownership. Still, the function that sales will call trusts its caller on the one rule
that matters most here; it should check `variant.organizationId` itself. The `/stock` join
(`LEFT JOIN stock_levels l ON l."variantId" = v."id"`, no store filter on `l`) is the reason the
foreign row shows up. Covered by `it.fails('DEFECT D8 …')`.

### D9. Deleting a store leaves its data behind (medium, pre-existing schema)

Owner deletes the store through Better Auth (200): the `organization` row is gone, members get
403, but products, variants, barcodes, suppliers, stock levels and movements stay (1 of each in
the check). The domain tables have no foreign key to `organization` (from M1;
`test/helpers/db.ts` says so). Not reachable by another store, since ids are random. It is an
erasure question (LGPD) and a decision: cascade, soft delete, or block deletion while data exists.

### R1. Manager can manage the team and store settings (medium, decision)

ADR 0005: "Team, store settings, card fees, delete store" is owner only. `permissions.ts` says
the manager covers "members/invites". Observed with a manager session:

- invite a new manager → 200; promote a cashier to manager → 200;
- rename the store → 200; create an API key → 200;
- invite an owner, promote itself to owner, delete the store → 403.

One of the two (code or ADR) should change before team screens are built.

### R2. Validation before authentication (low)

With an invalid body, an anonymous request gets 400 on 4 of 5 routes tried (instead of 401), and
a cashier gets 400 on write routes it may not use (instead of 403). No data is exposed beyond the
field names already in the public OpenAPI spec.

### I1. Movement history has no tiebreaker (low)

`/stock/movements` orders by `occurredAt desc, createdAt desc`. In the concurrent runs, 84
movements shared 79 timestamps, and the listed order did not reproduce the running balance. The
ledger itself is correct. A third key (a sequence, or `id` if monotonic) fixes the display.

## Notes (not defects, for a product decision)

- SKU, barcode and category-name uniqueness is case-sensitive: `cam-az-p` and `CAM-AZ-P` both
  accepted; barcode lookup is exact (`abcdef` does not find `ABCDEF`).
- A barcode may equal another variant's SKU. The create route caps barcodes at 10 per variant;
  `POST /variants/:variantId/barcodes` accepts the 11th.
- Archived SKUs and barcodes stay reserved (409) and there is no unarchive route (`PATCH` with
  `isActive: true` is ignored, 200). Archiving twice overwrites `archivedAt`. An archived product
  can still be edited. Archiving the only variant leaves an active product with no variants.
- Search is accent-sensitive (`algodao` does not find `Algodão`), needs adjacent words, and does
  not match partial barcodes; `/stock` does not search barcodes at all.
- `isLow` is true when stock is 0 and the minimum is 0. `lowStock=false` returns all rows.
- Two suppliers may share a document number or a name. A new product can link to an archived supplier.
- A cashier can filter `/products?supplierId=` (and so learn which products share a supplier)
  although it cannot list suppliers.
- `{"name":"\ud800"}` (lone surrogate) is accepted in plain text columns (201/200), unlike in `attributes` (D2).
- Role strings are trimmed and the first known role in a comma list wins (`"manager,cashier"` is
  manager, `"cashier,manager"` is cashier).
- A 2 MB body resets the connection instead of answering 413 (2 cases); the API stays up.
- `/stock/movements` with `from` after `to` returns 200 with no rows.

## Not tested

- Screens, cashier sales, finance, AI (out of scope).
- Product image upload (deferred in M2).
- Redis-backed paths: the API ran with an empty `REDIS_URL` (in-memory rate limit and cache).
- Better Auth session cookie cache beyond the role-change checks above.
- Load beyond 120 concurrent requests on one variant; no production-like volume.
- D4 and D6 have no automated test (planner and timing dependent); the scripts `t5-edges.mjs`
  reproduce them against a running API.

## Tests added on this branch

`apps/api/test/qa-m2-catalog-stock.int.test.ts`, 10 tests:

- Pass: 20 concurrent decrements on stock 1 over HTTP; a storm of mixed adjustments keeps
  ledger = level and never goes below zero; no cost value, cost key or supplier id in any cashier
  response; odd values in money and quantity fields are refused with 400.
- `it.fails` (each one documents a defect and will turn red when the defect is fixed, which is
  the signal to switch it to `it`): D1, D2, D3, D5, D7, D8. Each was also run as a plain `it` to
  confirm it fails for the documented reason and not for another one (`qa-tests-reasons.log`,
  `qa-tests-d8.log`).
