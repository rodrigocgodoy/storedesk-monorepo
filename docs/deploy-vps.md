# Deploying Storedesk on a small VPS

Two ways to run the production stack. Both use the same images and the same
variables (`.env.deploy.example`).

| | Plain Docker Compose | Panel (Dokploy, Coolify) |
|---|---|---|
| File | `docker-compose.prod.yml` | `docker-compose.dokploy.yml` |
| Images | built on the server | pulled from a registry (built by GitHub Actions) |
| HTTPS | bundled Caddy (`--profile proxy`) | the panel's proxy |
| Limits | none by default | memory and CPU limit on every container |

## What runs

`postgres`, `redis`, `minio` (S3 storage for product photos), then one-shot jobs
(`minio-init`, `migrate`, `demo-seed`), then `api`, `worker`, `app` (owner
dashboard) and `pos` (point of sale). `admin` is optional (`--profile admin`).
Migrations run before the API accepts traffic: `api` waits for `migrate` to
finish successfully.

## Requirements

- Linux with Docker Engine and the Compose plugin (v2.20 or newer).
- 2 vCPU and 2 GB RAM is enough for the demo. 4 GB is comfortable for a real
  store. Add 1-2 GB of swap on a 2 GB machine.
- 10 GB of free disk for images and data, 20 GB for a real store with photos.
- **HTTPS is required.** Login cookies are `Secure` and the POS app is a PWA,
  and a service worker only works in a secure context. A plain `http://`
  address cannot sign in. Use a real domain (or a subdomain) with a valid
  certificate.
- Four host names (DNS `A` records pointing at the server): `API_DOMAIN`,
  `APP_DOMAIN`, `POS_DOMAIN`, `STORAGE_DOMAIN` (and `ADMIN_DOMAIN` with the
  admin profile). The storage name must be public because browsers upload
  photos to it directly.

## Variables

Copy `.env.deploy.example` to `.env` and fill it in. Generate every secret with
`openssl rand -hex 32`. Never commit the filled-in file.

| Variable | Meaning |
|---|---|
| `PUBLIC_SCHEME` | `https` (default) or `http` for local tests only |
| `API_DOMAIN`, `APP_DOMAIN`, `POS_DOMAIN`, `STORAGE_DOMAIN` | public host names, no scheme |
| `DB_PASSWORD` | Postgres password |
| `COOKIE_SECRET`, `BETTER_AUTH_SECRET` | session secrets |
| `S3_ACCESS_KEY`, `S3_SECRET_KEY` | storage credentials |
| `DEMO_MODE` | public demo switch, see below |
| `TRUST_PROXY` | `true` in the compose files (the API is behind the proxy): the client address comes from `X-Forwarded-For`. Default in the code is `false`; keep it off if the API is exposed directly |
| `IMAGE_REGISTRY`, `IMAGE_TAG` | panel variant only: where to pull images from |

Front-end addresses (`VITE_API_URL`, `VITE_APP_URL`, `VITE_POS_URL`) are **baked into the
front-end images at build time**. Changing a domain means building those images
again.

## Plain Docker Compose

```sh
cp .env.deploy.example .env        # fill it in
docker compose -f docker-compose.prod.yml --profile proxy up -d --build
docker compose -f docker-compose.prod.yml ps
```

Build the front-end images with the final domains: the compose file passes
them as build arguments. Caddy gets and renews the certificates by itself once
the DNS records point at the server (ports 80 and 443 must be open). If you
already have a reverse proxy, leave `--profile proxy` off and point it at
`api:3333`, `app:8080`, `pos:8080` and `minio:9000`.

## Panel (Dokploy or similar), no build on the server

1. Images are built by the `publish-images` workflow (GitHub Actions) and
   pushed to GitHub Container Registry. Before the first run, set the
   repository variables `DEMO_API_URL`, `DEMO_APP_URL` and `DEMO_POS_URL` (the
   final public addresses, used for the front-end builds), then run the workflow from the
   Actions tab or push a `v*` tag.
2. In the package settings of each image (`storedesk-api`, `storedesk-worker`,
   `storedesk-app`, `storedesk-pos`) set the visibility to **Public**, or add
   registry credentials in the panel. Packages created by Actions are private
   by default.
3. Create a Compose service from `docker-compose.dokploy.yml` and paste the
   variables, including `IMAGE_REGISTRY` (`ghcr.io/<owner>`) and `IMAGE_TAG`.
4. Add one domain per service, with HTTPS on:
   `api` → 3333, `app` → 8080, `pos` → 8080, `minio` → 9000.
5. Deploy. The panel pulls the images; nothing is built on the server.

The memory and CPU limits in that file are sized for the demo (about 1.3 GB in
total at rest). Raise them with `PG_MEM`, `MINIO_MEM`, `API_MEM`, `WORKER_MEM`
if you run a real store.

## Public demo mode

One variable, `DEMO_MODE=true`, turns on:

- first-boot seed of the demo store "Trama Moda" (catalog with photos, about
  five weeks of sales), by the `demo-seed` job;
- a reset every day at `DEMO_RESET_CRON` (UTC, default `0 7 * * *`) by the
  worker: **it truncates every table** and seeds again;
- sign-up and creation of new stores disabled;
- lower request limits (60 per minute per address for anonymous routes);
- `GET /demo/config` returns the demo logins and the manager PIN so the login
  screens can show "Entrar como dono" and "Entrar como caixa" buttons.

### What the demo guard closes

With `DEMO_MODE=true` (and only then) the API answers **403
`demo_action_disabled`** ("Desligado na demonstração") to:

- changing the password, e-mail or name of an account, deleting an account,
  ending other sessions;
- inviting, removing or changing the role of members, renaming or deleting the
  store, creating teams;
- every route that sends e-mail (invitation, password reset, verification,
  one-time codes). As a second lock, nothing is queued as an e-mail in demo
  mode, so no e-mail leaves the server even if a route was missed;
- setting or changing the approval PIN (`PUT /approval-pin`). The demo owner and
  manager share the seeded PIN, shown by `GET /demo/config`;
- the avatar upload.

Anything under `/auth` that changes something is closed unless it is on a short
list (sign in, sign out, choose the active store), so a Better Auth route added
by an upgrade is closed by default.

### Limits of the demo

| What | Limit | Refusal |
|---|---|---|
| Product photo | images only (PNG, JPEG, WebP), 2 MB per file | the signed upload is refused by the bucket |
| Photo uploads | 20 per address per day (UTC) | 429 `demo_upload_limit` |
| Sales in the demo store | 500 per day | 429 `demo_quota_reached` |
| Products in the demo store | 200 per day | 429 `demo_quota_reached` |
| Financial entries in the demo store | 200 per day | 429 `demo_quota_reached` |
| Purchases in the demo store | 100 per day | 429 `demo_quota_reached` |

"Per day" is the last 24 hours. The upload count is kept in the API process
memory (the demo runs one API) and starts again when the process restarts and at
the daily reset. The address is the last entry of `X-Forwarded-For`, which the
proxy (Caddy) writes; keep the API reachable only through the proxy.

The daily reset also empties the bucket: every file under `stores/` and
`avatars/` that is not a photo of the freshly seeded catalog is deleted. Keep
the demo bucket for the demo only.

Code that needs to behave differently in the demo (the AI features, for one)
calls `isDemoMode()` from `apps/api/src/modules/demo/guard.ts`.

### AI in the demo

The AI features (see `docs/architecture/ai.md`) work in the public demo with no
manual store id: with `DEMO_MODE=true` the API finds the demo store by its seed
slug (`trama-moda`) on every request, because the daily reset gives the store a
new id. `AI_DEMO_ORG_ID` is only an optional override for a demo store on a
normal (non-demo) database.

The API reads the key from `ANTHROPIC_API_KEY`: set it in the deploy panel (compose variables), not in the repository. Without it the AI stays off.

Env needed, all in the API container:

| Variable | Value | Note |
|---|---|---|
| `DEMO_MODE` | `true` | already set for the demo |
| `ANTHROPIC_API_KEY` | the key | without it the demo still serves cached answers, typed questions answer 503 |
| `AI_DEMO_DAILY_BUDGET_USD` | `0.25` (default) | daily spend cap for ALL visitors together |
| `AI_DEMO_FREE_QUESTIONS` | `5` (default) | typed questions per visitor per day |
| `AI_MODEL_CHAT` | `claude-haiku-5-5` (default) | the cheap model, keep it for the demo |

What visitors can and cannot do:

- Suggested questions are answered from `apps/api/src/modules/ai/demo-cache.json`
  (committed): no model call, no cost. The reset truncates the database, not
  this file, so it survives.
- Typed questions, and a suggested question whose cached answer is not valid
  today, call the model: counted per visitor and against the daily cap above
  (429 `ai:demoVisitorLimit` / `ai:demoBudgetReached` when reached).
- Photo and invoice reading (`POST /ai/extractions`) is closed for visitors
  (403 `demo_action_disabled`), because each read costs money. Only the sample
  images listed in `DEMO_SAMPLE_IMAGE_SHA256` (`modules/ai/drafts.ts`, empty for
  now) can be read.
- Confirming an AI draft goes through the same services as the normal screens,
  so the daily caps apply: products 200, purchases 100 per day
  (429 `demo_quota_reached`).
- A reset in the middle of a request answers 503 ("try again"), never 500.

Which cached answers stay true after a reseed. The seeded sales are keyed by
calendar date, so a reseed on the same day gives the same numbers, but on
another day the "last 7 days / this month" window moves:

| Question | Valid | Behaviour when not valid |
|---|---|---|
| What is running low in stock? | always (stock is the same at every reseed) | n/a |
| Today, last 7 days, 5 best sellers this month, payments this week, gross profit this month | only on the date the answer was generated (`asOf`) | asked live under the caps above; 404 without a key |

So after the first day only the stock question stays cached; the others cost a
typed-question slot (a fraction of a cent on Haiku) until the file is filled
again. Filling again is optional and paid, never automatic.

One-time commands, run on a developer machine (not on the VPS), with a freshly
seeded local database so the numbers are the seed's own:

```sh
pnpm db:seed:demo
DEMO_MODE=true ANTHROPIC_API_KEY=... \
  pnpm --filter @repo/api ai:fill-demo-cache -- --max-usd 0.5   # about US$ 0.02 to 0.05 on Haiku (estimate)
git add apps/api/src/modules/ai/demo-cache.json && git commit
pnpm --filter @repo/ai eval:ai    # optional quality check, stops above US$ 3, about US$ 0.05 on Haiku (estimate)
```

`ai:fill-demo-cache` asks 6 questions in 3 languages (18 calls), stops when the
spend passes `--max-usd`, and never writes a partial file. The figures are
estimates from the price table in `packages/ai/src/models.ts`; the real bill is
the Anthropic console.

The demo passwords are public by design. Never turn demo mode on for a real
store.

## Backup

```sh
# Database (daily is plenty for a demo; use a cron job)
docker compose exec -T postgres pg_dump -U storedesk -Fc storedesk > backup-$(date +%F).dump

# Photos: the storage volume
docker run --rm -v <project>_minio:/data -v "$PWD":/out alpine \
  tar czf /out/minio-$(date +%F).tgz -C /data .
```

Copy the files off the server. Test a restore once with
`pg_restore --clean -d storedesk backup.dump`.

## Rollback

1. Note the running tag (`IMAGE_TAG`) before every upgrade.
2. To go back, set `IMAGE_TAG` to the previous tag and redeploy. Images are
   immutable, so this is exact.
3. Migrations only go forward. If the new version changed the schema, restore
   the database backup taken before the upgrade, then redeploy the old tag.

## Resource estimate (measured locally, demo data)

| Moment | RAM | Notes |
|---|---|---|
| Idle | about 0.4 GB | api 135 MB, minio 100 MB, worker 70 MB, postgres 25 MB, front-ends 7 MB each |
| Light use | about 0.45 GB | 300 requests in a burst; one core peaks briefly in storage |
| Start-up | up to about 1 GB | migrations and demo seed run once, then exit |

Disk: images about 1.2 GB when layers are shared (API and worker are the same
image, about 680 MB), plus about 80 MB of data for the demo store.
Plan 2-3 GB for the first deploy including the registry pull cache.
