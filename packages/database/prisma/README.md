# Seeds

| Command | What it does | Where it may run |
|---|---|---|
| `pnpm db:seed` | Billing plans (idempotent) | any environment |
| `pnpm db:seed:demo` | Demo store "Trama Moda": catalog, stock, photos, three logins | development / demo only |

`pnpm db:seed:demo` is idempotent: running it again changes nothing. It runs three steps:

1. `seed-demo.ts`: organization, suppliers, categories, 40 products (191 variants), opening stock.
2. Photos from `seed-assets/products/` (needs the `S3_*` block in `.env` and MinIO, see
   `UPGRADES.md`; skipped with one log line otherwise). File naming and licences:
   `seed-assets/products/SOURCES.md`.
3. `apps/api/src/scripts/seed-demo-users.ts`: the demo logins below.

## Demo logins (development only)

These accounts have a **public password**. They are never to exist in production.

| Role | E-mail | Can |
|---|---|---|
| owner | `owner@trama-moda.test` | everything, including team, settings and API keys |
| manager | `manager@trama-moda.test` | catalog, stock, suppliers |
| cashier | `cashier@trama-moda.test` | sell, see prices (never cost) |

Password for all three: `demo-trama-123` (override with `DEMO_USERS_PASSWORD` before running the seed).

- Created through Better Auth's own password hasher, with the e-mail already verified.
- Only member of Trama Moda (no personal organization is created for them).
- Re-running keeps existing users untouched: a password changed in the app is not reset.
- With `ENV=production` the step **refuses** and exits with an error. Override only with
  `DEMO_USERS_ALLOW_PRODUCTION=true` if you really mean it.
