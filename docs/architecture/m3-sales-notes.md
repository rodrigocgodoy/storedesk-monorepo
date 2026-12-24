# M3 sales: notes for the POS front end

Server side of the cashier. Types come from `@repo/api-client`; this file only
explains flows and error codes. Rules and reasons: ADR 0010 (and 0002, 0003, 0004, 0006).

All money is integer cents, quantity is thousandths (1 unit = 1000; 0.347 kg = 347).
Errors are Problem JSON; branch on the `code` field, never on the text.

## Flow

```mermaid
flowchart TD
  A[GET /cash-sessions/current] -->|404 cash_session_none_open| B[POST /cash-sessions]
  A -->|200| C[scan: GET /barcodes/:code]
  B --> C
  C -->|404 unknown| Q[POST /products/quick]
  Q --> C
  C --> D[POST /sales]
  D -->|201 or 200 replay| E[GET /sales/:id/receipt]
  D -->|403 approval_required| P[ask manager PIN, repeat the same body + approval]
  D -->|409 stock_insufficient| S[show variants, offer manager override]
  E --> F[close: POST /cash-sessions/:id/close]
```

## Cash session

- `POST /cash-sessions` `{ registerId?, openingFloatCents }`: 201. Opening again: 409 `cash_session_already_open` (with `cashSessionId`); register in use: 409 `cash_register_busy` (with `holder: { name, openedAt, registerCode }`, for any operator; absent if the session closed meanwhile). Owner and manager may close any operator's session with `POST /cash-sessions/:sessionId/close`.
- `GET /cash-sessions/current`: the operator's open session, or 404 `cash_session_none_open`.
- `POST /cash-sessions/:id/movements` `{ type: SUPPLY | WITHDRAWAL, amountCents, reason, clientRequestId? }`: 201, a repeat with the same `clientRequestId` is 200.
- `POST /cash-sessions/:id/close` `{ countedCents, breakdown? }`: blind count. The cashier gets no expected value or difference; owner/manager read them on `GET /cash-sessions/:id`. A breakdown that does not sum to the count: 400 `cash_count_breakdown_mismatch`.

## Sale: `POST /sales`

```json
{
  "clientRequestId": "uuid, generate once per sale and keep for retries",
  "code": "C1-000123",
  "origin": "ONLINE",
  "items": [{ "variantId": "...", "quantityMilli": 2000, "unitPriceCents": 1990, "discountCents": 0 }],
  "orderDiscountCents": 0,
  "payments": [
    { "method": "PIX", "amountCents": 1000 },
    { "method": "CASH", "amountCents": 2980, "tenderedCents": 3000 }
  ],
  "stockOverride": false,
  "approval": { "pin": "4321" }
}
```

- 201 on the first call, **200 with the same sale on a retry**: on network doubt, resend the identical body.
- `cashSessionId` is optional online (defaults to the operator's open session). For `origin: "OFFLINE_SYNC"` send the session the sale was made in and `occurredAt`.
- Response: items, payments, `changeCents`, `hasStockConflict`, approvers. Cashiers never get `unitCostCents` or `feeCents`.
- Payment methods: `CASH`, `PIX`, `DEBIT_CARD`, `CREDIT_CARD` (+ `installments`, `authorizationCode`). Card and Pix are simulated: always approved.

## Error codes

| Status | `code` | Meaning and what the POS does |
|---|---|---|
| 409 | `stock_insufficient` | `variants[]` lists what is short. Offer the manager override (`stockOverride` + PIN). |
| 409 | `sale_price_changed` | `variants[]` has `currentPriceCents`. Refresh prices and resend with a new `clientRequestId`. |
| 409 | `sale_code_taken` | The device reused a code for another sale. Fix the sequence. |
| 409 | `sale_variant_unavailable` | Product archived. |
| 403 | `approval_required` | `reason`: `discount`, `stock` or `cancel`. Ask for a manager PIN and resend. |
| 403 | `approval_invalid_pin` | Wrong PIN or not a manager of this store. |
| 429 | `approval_rate_limited` | Too many wrong PINs. Wait `retryAfterSeconds`. |
| 422 | `sale_payment_mismatch` | `totalCents` and `paidCents` differ. |
| 422 | `sale_tendered_too_low` / `sale_tendered_only_cash` | Cash handed over is less than due / tendered sent on a non-cash payment. |
| 422 | `sale_discount_too_high` / `sale_total_too_large` | Discount above what it applies to / absurd total. |
| 422 | `sale_variant_not_found` | Variant is not from this store. |
| 422 | `cash_session_closed` | Session already closed on the server (also for offline sales). |
| 404 | `cash_session_none_open` | Open a session first. |

## Offline sync

Replay stored sales as `origin: "OFFLINE_SYNC"` with their original `clientRequestId`, `code`, `occurredAt`, `cashSessionId` and the price charged. They are never refused for stock or price. A sale that drove stock below zero comes back with `hasStockConflict: true`. Only 422 means "lost": closed session, variant of another store, invalid payload.

## After the sale

- `GET /sales` filters: `from`, `to`, `cashSessionId`, `operatorId`, `status`, `hasStockConflict`, `q` (code). Cashiers only see sales of sessions they opened.
- `GET /sales/:id`, `GET /sales/:id/receipt` (store header, items, payments, change; no cost, no fiscal data).
- `POST /sales/:id/cancel` `{ reason, approval? }`: owner/manager alone, cashier needs a PIN. Response has `refunds[]`: `CASH_DRAWER` was taken from the drawer, `MANUAL` (Pix/card) must be returned by hand. Errors: 409 `sale_already_cancelled`, `sale_has_returns`, `sale_no_session_for_refund`.

## Approval PIN

- `PUT /approval-pin` `{ pin }` (owner/manager sets their own, 4-8 digits), `GET /approval-pin` tells whether one exists.
- `POST /approvals/check` `{ pin }` lets the POS validate before submitting; the sale still verifies again.

## Quick registration: `POST /products/quick`

`{ name, priceCents, barcode, unit? }` (owner/manager; cashiers get 403). One request creates product, variant (SKU = barcode) and barcode with zero stock. Barcode already in the store: 409.
