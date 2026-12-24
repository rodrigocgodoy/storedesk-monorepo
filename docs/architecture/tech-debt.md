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
