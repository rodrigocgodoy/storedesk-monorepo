# AI in Storedesk

What the AI does, what it can never do, what it costs and how it is limited.
Code: `packages/ai` (client, prompts, schemas, eval) and `apps/api/src/modules/ai`.
Decision record: [0007](./0007-ai-data-access.md).

## Features

| Feature | Route | Plan metric | Who decides |
|---|---|---|---|
| Ask your store | `POST /ai/chat` | `aiChat` | The model picks a read-only tool; the server runs it for the session store. |
| Photo / invoice | `POST /ai/extractions`, then `confirm` | `aiExtraction` | The model only reads text. The code converts money and quantities, sums the items, matches products. A person reviews, then confirms. |
| Closing summary | `POST /ai/closing-summary` | `aiSummary` | The server computes the facts. The model words them. Any number not in the facts discards the text and a fixed text is returned. |
| Restock | `POST /ai/restock` | `aiRestock` | Quantities are computed in code (28-day window). The model only orders and explains. |

Cashier gets 403. Nothing the model produces is written without a person's
confirmation, and confirmed writes go through the normal services and are audited
with `origin: "ai"`.

## Safety rules

- Tools are typed functions scoped by `organizationId` from the session. The model
  never sends a store id. (ADR 0007 proposes a read-only database role as a second
  fence; it is not built yet, see "Left out".)
- A bad `stop_reason` (`refusal`, `max_tokens`, `schema_enforcement_failed`) throws
  the response away.
- The photo is never stored. Only magic bytes are accepted (JPEG, PNG, WebP; 10 MB).
- Sale price of a new product is never filled by the AI.
- `/entitlements/track` accepts `apiCalls` only. The `ai*` metrics are measured by
  the server.

## Limits and cost

- Monthly quota per plan: `aiChat`, `aiExtraction`, `aiSummary`, `aiRestock`.
- Spend cap per store per month: `min(plan aiSpendMicroUsd, AI_STORE_MONTHLY_BUDGET_USD)`
  (default US$ 2). An estimated worst-case cost is reserved atomically BEFORE the
  call and settled with the real `usage` afterwards. A failed call gives back its
  count. Every call writes one `ai_calls` row (tokens, estimated cost, outcome).
- A plan that does not declare an `ai*` metric blocks it (fail closed).
- Prices live in `packages/ai/src/models.ts`. Costs are ESTIMATES from `usage`;
  the real bill is the Anthropic console.

## Public demo

`AI_DEMO_ORG_ID` points to a demonstration store. Suggested questions are answered
from a generated cache (`demo-cache.ts`) at zero cost. Typed questions use the model,
limited per visitor per day (`AI_DEMO_FREE_QUESTIONS`) and by a daily cap
(`AI_DEMO_DAILY_BUDGET_USD`). There is no free upload.

Fill the cache once the key exists (one small paid round, stops at `--max-usd`):

```bash
ANTHROPIC_API_KEY=... AI_DEMO_ORG_ID=<demo store id> \
  pnpm --filter @repo/api ai:fill-demo-cache -- --max-usd 0.5
```

## Tests and eval

- Unit and integration tests use `FakeAiClient`: no network, no cost.
- `pnpm --filter @repo/ai eval:ai` runs the eval cases against the real model. It
  refuses to run without a key and stops above US$ 3.

## Left out (known)

- Read-only Postgres role for the tools (typed, store-scoped functions only for now).
- Background jobs: extraction runs inside the request.
- EXIF stripping and resizing of photos; PDF invoices.
- Purge of `ai_chat_messages` after 30 days.
- Purchase-order creation from a restock plan (the plan is saved as a draft).
- Per-user concurrency limit (only the rate limit on the demo routes).
- The chat cap is soft by about one call: the estimate is settled after the call.
