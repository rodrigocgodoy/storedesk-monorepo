# Known debt

Debt we know about and the milestone that must pay it. Add a row when you find
one; remove it in the PR that fixes it.

## Entitlements module (inherited from the boilerplate) — fix before M5 (AI)

Found by the AI spec review (section 4.1). The AI usage caps depend on
`apps/api/src/modules/entitlements`, which has three problems. Not fixed in M1.

| # | Problem | Where | Why it matters for Storedesk | Fix |
|---|---|---|---|---|
| 1 | A metric missing from the plan is **unlimited**: `numericLimit` returns `null` and `evaluateQuota` treats `null` as no limit. | `entitlements/quota.ts` | A plan that forgets `aiChat` gives a store unlimited AI spend. | For `ai*` metrics, `null` must block. Seed the AI metrics into every plan, including the default `starter` plan used without a subscription. |
| 2 | `consume` is **not atomic**: it reads `used`, checks, then writes `used = used + amount` as an absolute value inside an interactive transaction at READ COMMITTED. Two concurrent calls both read the same value; both pass, and the second write overwrites the first (lost update). | `entitlements/service.ts` (`consume`) | Parallel AI requests can pass the cap and under-count usage. | Reserve with one conditional statement: `updateMany({ where: { …, used: { lte: limit - amount } }, data: { used: { increment: amount } } })` (upsert the row first), before calling the model; refund if the call fails. Test with forced ordering, as in ADR 0002. |
| 3 | `POST /entitlements/track` accepts **any metric name** from the client. | `entitlements/route.ts`, `schemas.ts` (`metric: z.string()`) | A visitor of the public demo store could burn its AI quota by posting `aiChat`. | Allow-list the client-trackable metrics in the Zod schema (`z.enum`), and reject `ai*`. |

## Schema notes for the first domain migration (M2)

- Add by hand the partial unique index `cash_sessions_one_open_per_register`
  (ADR 0006).
- Create the read-only role for the AI tools (ADR 0007).
- Replace the example `project` resource and the `admin`/`member` roles in
  `@repo/utils/permissions` with `manager`/`cashier` (ADR 0005), and change the
  `Member.role` default from `member` to `cashier`.

## Domain tables have no FK to `organization` (found in M2 QA, D9)

The domain tables carry `organizationId` as a plain column. Better Auth owns the
`organization` table, and the generated migration does not add foreign keys to it.
Consequences: nothing cascades on delete and the database does not stop a row from
pointing at a store that does not exist.

- Store deletion is disabled for now (`disableOrganizationDeletion`), so no row
  can be orphaned through the API.
- Revisit before any "close my store" feature: add FKs with `ON DELETE RESTRICT`
  (or a soft-delete flag on the store) in one migration, after checking that the
  seed and test helpers create the organization first.

## Notes from the M2 close and the M3 server review (24/12/2026)

- **Flaky queue test under load**: `apps/api/test/queue.int.test.ts` ("payload obsoleto no worker vai direto para a DLQ") hit its 5 s timeout once on a loaded machine and passed on the rerun. Raise the timeout or wait on the DLQ event instead of polling.
- **Manager PIN can be guessed over time**: 5 wrong tries per requester in 15 minutes still allows about 480 tries a day against a 4-digit PIN. Add a growing lockout and tell the approver after repeated failures; require 6 digits for new PINs. A right PIN clears the requester's count, so whoever knows one approver's PIN can keep guessing another's.
- **In-memory limiters**: the PIN failure counters and the barcode lookup limiter live in one process and reset on restart. Move them to Redis before running more than one API instance.
- **Barcode suggestion**: the suggested photo is only previewed (not imported into storage), there is no brand column (brand is appended to the name).
- **Purchases**: no purchase orders, partial receiving, undo of a receipt or link to payables.
- **Sales**: no financial entries for card and Pix (the cash flow derives them, ADR 0012), card and Pix refunds on cancel are manual, no public receipt link, no approval for large withdrawals (only after 3 refused ones, ADR 0010), cashiers cannot quick-register a product (owner and manager only).
- **Fresh worktree**: `pnpm api-client` fails before the first build because its typecheck needs `@repo/env` built. Run `pnpm turbo run build` first, or make the script depend on the build.

## Review notes (24/12/2026)

Still open after the M2 QA fixes and the offline start:

- Audit rows of members written before the fix keep raw ids as target labels.
- Offline POS: a device that starts with no connection sells under the saved
  operator until the session expiry date, even when the session was revoked or
  the role changed on the server. The server applies its own checks when the
  queue is sent (ADR 0004).
- Offline POS: the "sale done" screen follows a queued sale only when this tab
  sends it. A sale sent by another tab, or before a reload, keeps the old
  notice; a sale refused by the server still says it will be sent; a
  provisional receipt already open becomes final only when reopened.
- QA round 3 of the cashier (24/12): 2 High, 9 Medium, 11 Low, listed in the
  shared dossier (`qa-m3/REPORT.md`). Both fix branches are merged:
  `fix/sales-review` (server) and `fix/pos-qa-3` (cashier). The demo activity
  seed and the finance API landed after that round and were not part of it.
  Still open from that round: a session left open blocks the register with
  no picker (M3, an owner or manager can now close it from "Caixas"), and the
  lows L3, L5, L7 and L9.
- Builds: `apps/app` and `apps/admin` used to inline the whole root `.env`
  and the build machine's environment into the bundle through the
  `process.env` define inherited from the boilerplate. Both now pass only
  `VITE_` variables, like `apps/pos`. No bundle was ever published. The
  boilerplate still has the old line; nothing checks a built bundle for
  server variables in CI yet.
- QA recheck of the cashier (24/12, `qa-m3/RECHECK.md` in the shared dossier):
  both Highs fixed; the leftovers went into `fix/server-qa-4` and
  `fix/pos-qa-4`, both merged. Checked on the dev stack after the merge: the
  manager PIN on a withdrawal after 3 refusals, changing an existing PIN, the
  sign-in notice when the session ended while offline, the new sales columns,
  the opening balance and the audit labels. Checked only by the author, in a
  browser: opening with a silent API. Not opened in a browser by anyone: the
  cart after a replayed sale, "Ver 0 venda", the provisional receipt header,
  quantity "0", the held sale label, and a queued sale answered with 409
  `sale_request_id_reused`.
- Sessions: the Better Auth cookie cache lasts 5 minutes, so a session ended
  on the server (sign-out on another device, a revoked session) keeps working
  on a device that still has the cookie for up to 5 minutes.
- Cash flow: an open entry due before the range (overdue) is in neither the
  opening balance nor the forecast; it shows only in the overdue entries list.
  Where to forecast it (first day, today) is a product decision.
- Cash flow: the running balance uses the entry amount for what is paid in the
  range on or around its due date, while the next opening balance uses the
  amount actually paid (interest, discount).
- Cashier: a withdrawal above the drawer shows the generic "could not finish"
  message instead of the reason; an amount above the API limit (R$ 1 million)
  does the same; a wrong current PIN on the account page says "wrong
  password".
- Blind count: after 3 refusals withdrawals need a manager, but a patient
  operator can still narrow the drawer down with many accepted withdrawals
  and supplies between the refusals. Every one is in the audit; alert the
  manager, or require approval for supplies too, if it happens.
- Offline POS: the PIN check of a queued discount still reveals to the cashier
  whether the PIN was right (`discountApprovedById`), limited by the PIN
  attempt counter.
- Product categories (not the financial ones) still accept names that differ
  only by case.
- POS: a sale that stalled, was reloaded, had its cart changed and was then
  paid offline lands in the queue as a problem (`sale_already_recorded`),
  because the first attempt may already be recorded with the old items. The
  comparison covers items only, not payments.
- Offline POS: a `429` or a `500` on the session read does not open the
  cashier from the saved copies (by design). Revisit if a real outage answers
  `500`.
- A local `vite build` with the root `.env` in development ships React's
  development build. Production builds need `NODE_ENV=production`.
- Testing the offline start: the OpenBot embedded browser removes service
  workers between page loads. Use a regular Chrome (a headless one with a
  throwaway profile works) against `vite preview`.
