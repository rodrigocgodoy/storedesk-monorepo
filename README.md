# Storedesk

Point of sale and back office for small retail stores: a cashier that keeps
selling when the connection drops, stock kept as a ledger, and the store's
finances in one place. Built as a portfolio project, end to end, in a
TypeScript monorepo.

> **Status: in development.** The cashier, catalog, stock, finance and
> dashboard are done and covered by tests. The AI features and the public demo
> are in progress. See [Roadmap](#roadmap).

## What it does

**Cashier (`apps/pos`)**: an installable PWA made for a counter.

- Sell by barcode scanner, search or product grid, with size and color variants
- Split one sale across cash, card and Pix (Pix is simulated)
- Works offline: sales are queued on the device and sent when the connection
  returns. An offline sale is never refused at the counter
- Cash session per register: opening float, supply, withdrawal and a blind
  count at closing
- Discounts and sensitive actions approved with a manager PIN
- Hold a sale, print a receipt, quick-register an unknown barcode (manager)

**Back office (`apps/app`)**: everything the owner or manager controls.

- Products, variants, categories and photos; barcode lookup to prefill a new
  product
- Stock as an append-only ledger: purchases with cost, adjustments, and every
  sale and cancellation as a movement
- Sales list with review and cancellation, per register and payment method
- Finance: payables and receivables, card fee rules, cash flow with forecast
  and realized amounts
- Dashboard and reports: revenue, gross profit, average ticket, payment mix,
  best sellers, low stock
- Roles (owner, manager, cashier) and an audit log of who did what
- Portuguese (Brazil), English and Spanish

**Left out on purpose:** fiscal documents, card terminal integration and real
Pix. Each needs a certificate, a contract or a payment provider account, which
a public demo cannot have.

## How it is built

| Part | Choice |
|---|---|
| Monorepo | pnpm workspaces + Turborepo |
| API (`apps/api`) | Fastify, Zod schemas, Better Auth (a store is an organization), BullMQ |
| Database | PostgreSQL with Prisma |
| Front ends | React 19, Vite, TanStack Router and Query, Tailwind, shadcn/ui |
| Contract | Zod routes generate `openapi.yaml`; Kubb generates the typed client and hooks (`packages/api-client`) |
| Files | S3-compatible storage (MinIO in development) |
| Quality | Biome, Vitest (unit and integration against a real Postgres), Playwright |

A few decisions worth reading, each with its trade-offs, in
[`docs/architecture`](./docs/architecture):

- **Money is integer cents, quantity is thousandths.** No floating point
  anywhere near a price ([ADR 0003](./docs/architecture/0003-money-and-quantities.md)).
- **Stock is a ledger, not a number.** The balance is the sum of movements, so
  every unit can be explained ([ADR 0001](./docs/architecture/0001-stock-ledger.md)),
  and the last unit cannot be sold twice
  ([ADR 0002](./docs/architecture/0002-last-unit-concurrency.md)).
- **Offline first at the counter.** The device queues sales with an idempotency
  key; the server applies its own checks when the queue arrives
  ([ADR 0004](./docs/architecture/0004-offline-pos.md)).
- **Every query is scoped to the store on the server**, never by a value the
  client sends ([ADR 0005](./docs/architecture/0005-store-scope-and-roles.md)).
- **The AI only reads.** It picks from a fixed set of read-only tools; numbers
  are computed by code, never typed by the model
  ([ADR 0007](./docs/architecture/0007-ai-data-access.md)).

Known shortcuts and open issues are listed, not hidden:
[`docs/architecture/tech-debt.md`](./docs/architecture/tech-debt.md).

## Repository layout

```
apps/
  api/      Fastify API, jobs and the OpenAPI contract
  app/      back office
  pos/      cashier (PWA, offline)
  admin/    platform administration
packages/
  api-client/  generated typed client and React Query hooks
  database/    Prisma schema, migrations and the demo seed
  ui/          shared components and design tokens
  i18n/        pt-BR, en, es
  money/       cents and quantity helpers
  env/         environment validation
  jobs/ emails/ utils/ ...
docs/architecture/   decision records, API map, known debt
```

## Running it locally

Requirements: Node `>= 24.10`, pnpm `>= 10.32` and Docker.

```bash
cp .env.example .env     # change the secrets
pnpm install
pnpm dep-up              # Postgres, Redis and MinIO
pnpm db:generate
pnpm db:migrate
pnpm db:seed:demo        # demo store "Trama Moda" with products and sales
pnpm dev
```

| What | Address |
|---|---|
| Back office | http://localhost:5180 |
| Cashier | http://localhost:5182 |
| API | http://localhost:3341 (reference at `/reference`) |

Demo sign-in (local seed only): `owner@trama-moda.test`,
`manager@trama-moda.test` or `cashier@trama-moda.test`, password
`demo-trama-123`.

## Tests

```bash
pnpm lint
pnpm test:db     # starts a throwaway Postgres and runs every package's tests
```

More in [`TESTING.md`](./TESTING.md).

## Roadmap

- [x] Catalog, variants and stock ledger
- [x] Cashier with split payment, cash session and offline queue
- [x] Finance, dashboard and reports
- [ ] AI: ask your store, register products from a photo or supplier invoice,
      closing summary, restock suggestion
- [ ] Sale returns
- [ ] Public demo

## About the code

The project started from my own SaaS boilerplate (auth, contract generation,
tooling). Planning, review and part of the implementation were done with AI
coding agents under my direction; commits that had agent help carry a
co-author trailer.

## License

MIT. See [`LICENSE`](./LICENSE).
