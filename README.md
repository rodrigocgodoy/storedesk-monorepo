# Storedesk

Point of sale and back office for small retail stores: a cashier that keeps
selling when the connection drops, stock kept as a ledger, and the store's
finances in one place. Built as a portfolio project, end to end, in a
TypeScript monorepo.

**Live demo:** [back office](https://storedesk.orodrigogodoy.com.br) ·
[cashier](https://storedesk-pos.orodrigogodoy.com.br). No account needed, see
[Try the demo](#try-the-demo).

![Back office dashboard](./docs/media/dashboard.jpg)

> **Status:** the cashier, catalog, stock, finance, returns and dashboard are
> done, covered by tests and running in the public demo. The AI features are
> built and tested against a fake model; the demo runs without a model key, so
> they show their "off" state there. See [Roadmap](#roadmap).

## Try the demo

Both sign-in screens have one-click buttons for the demo accounts, so there is
nothing to type. The manager PIN asked by the cashier for discounts and other
sensitive actions is `2468`.

- The store is "Trama Moda", a clothing shop seeded with a catalog with photos
  and about five weeks of sales.
- Sell something in the cashier, then open the back office: the sale is in the
  sales list, the stock ledger and the dashboard.
- Everything goes back to the starting point once a day, so feel free to
  change things.
- Closed in the demo: sign-up, social sign-in, account and team changes, and
  anything that sends e-mail.

A sale in the cashier, from the product grid to the Pix payment
([full walk-through, 49 s](./docs/media/demo.mp4)):

![A sale in the cashier](./docs/media/cashier.gif)

| | |
|---|---|
| ![Cashier](./docs/media/pos.jpg) | ![Payment](./docs/media/pos-payment.jpg) |
| ![Products](./docs/media/products.jpg) | ![Stock](./docs/media/stock.jpg) |
| ![Finance](./docs/media/finance.jpg) | |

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
- Sales list with review, cancellation and returns, per register and payment
  method
- Finance: payables and receivables, card fee rules, cash flow with forecast
  and realized amounts
- Dashboard and reports: revenue, gross profit, average ticket, payment mix,
  best sellers, low stock
- Roles (owner, manager, cashier) and an audit log of who did what
- Portuguese (Brazil), English and Spanish

**AI (`apps/api/src/modules/ai`, back office page "Assistente")**: four
features, all optional. Without `ANTHROPIC_API_KEY` they are off and the rest
of the system works the same.

- Ask your store a question in plain words; the model picks a read-only tool
  and the server computes the numbers
- Register products from a photo or a supplier invoice, reviewed by a person
  before anything is saved
- A written summary of the cash closing
- Restock suggestion: quantities computed in code, the model only orders and
  explains them

Spending is capped per store per month. When AI is off, the page points to the
manual way of doing the same. Details and limits in [`docs/architecture/ai.md`](./docs/architecture/ai.md).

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

Demo sign-in after `pnpm db:seed:demo`: `owner@trama-moda.test`,
`manager@trama-moda.test` or `cashier@trama-moda.test`, password
`demo-trama-123`.

To put it on a server with Docker Compose, see
[`docs/deploy-vps.md`](./docs/deploy-vps.md).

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
- [x] Sale returns
- [x] Public demo, reset every day
- [x] AI: ask your store, register products from a photo or supplier invoice,
      closing summary, restock suggestion (server, screens and tests with a
      fake model)
- [ ] AI answering with a real model in the public demo
- [ ] Customers and the store-wide search in the back office

## About the code

The project started from my own SaaS boilerplate (auth, contract generation,
tooling). Planning, review and part of the implementation were done with AI
coding agents under my direction; commits that had agent help carry a
co-author trailer.

## License

MIT. See [`LICENSE`](./LICENSE).
