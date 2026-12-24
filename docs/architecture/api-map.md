# API map

Who builds what, so Bruce (API) and Peter (screens) can work in parallel
without editing the same files. Routes are **not** implemented yet; this map is
the contract for M2–M4. Rules from `CONVENTIONS.md` apply: one folder per
module (`route.ts`, `schemas.ts`, `service.ts`), `operationId` on every route,
errors as Problem Details.

Roles: **O** owner, **M** manager, **C** cashier (ADR 0005). Every route
resolves the store from the session; none takes `organizationId` in the body.

## Shared files (one owner each, to avoid conflicts)

| File | Owner | Note |
|---|---|---|
| `packages/database/prisma/schema.prisma` | Tony | Changes go through a short PR; migrations by Bruce after Steve's base. |
| `packages/utils/src/permissions.ts` | Bruce (M2, first PR) | Roles and resources below. |
| `apps/api/src/routes.ts`, `apps/api/src/services.ts` | each module adds its own lines | Append only, one line per module, to keep merges trivial. |
| `packages/money` (new: `roundHalfUp`, `lineAmount`, `allocateLargestRemainder`) | Bruce | Used by API and POS (ADR 0003). |
| `packages/i18n` | each screen adds its own namespace file | One namespace per module. |

## Modules

### `catalog/` — M2 · API Bruce · screens Peter (`apps/app`)

| operationId | Method and path | Roles |
|---|---|---|
| `listProducts` | GET `/products` | O M C (C gets the public schema, no cost) |
| `getProduct` | GET `/products/:productId` | O M C (same) |
| `createProduct` | POST `/products` | O M |
| `updateProduct` | PATCH `/products/:productId` | O M |
| `archiveProduct` | POST `/products/:productId/archive` | O M |
| `createVariant` | POST `/products/:productId/variants` | O M |
| `updateVariant` | PATCH `/variants/:variantId` | O M |
| `archiveVariant` | POST `/variants/:variantId/archive` | O M |
| `addBarcode` | POST `/variants/:variantId/barcodes` | O M |
| `removeBarcode` | DELETE `/barcodes/:barcodeId` | O M |
| `findVariantByBarcode` | GET `/barcodes/:code` | O M C |
| `listCategories` | GET `/categories` | O M C |
| `createCategory` | POST `/categories` | O M |
| `updateCategory` | PATCH `/categories/:categoryId` | O M |
| `deleteCategory` | DELETE `/categories/:categoryId` | O M |
| `createProductImageUpload` | POST `/products/:productId/image-upload` | O M (uses `storage/`) |

### `catalog-import/` — M2 · API Bruce · screen Peter

| operationId | Method and path | Roles |
|---|---|---|
| `createCatalogImport` | POST `/catalog-imports` | O M |
| `getCatalogImport` | GET `/catalog-imports/:importId` (preview + errors) | O M |
| `applyCatalogImport` | POST `/catalog-imports/:importId/apply` | O M |

### `suppliers/` — M2 · Bruce · Peter

| operationId | Method and path | Roles |
|---|---|---|
| `listSuppliers` | GET `/suppliers` | O M |
| `createSupplier` | POST `/suppliers` | O M |
| `updateSupplier` | PATCH `/suppliers/:supplierId` | O M |
| `archiveSupplier` | POST `/suppliers/:supplierId/archive` | O M |

### `stock/` — M2 · Bruce · Peter

Only module allowed to insert `stock_movements` (ADR 0001); others call its service.

| operationId | Method and path | Roles |
|---|---|---|
| `listStockLevels` | GET `/stock` (filters: low stock, category) | O M C (C: no cost) |
| `listStockMovements` | GET `/stock/movements` (by variant, type, period) | O M |
| `createStockAdjustment` | POST `/stock/adjustments` (ADJUSTMENT or LOSS, reason required) | O M |
| `listStockConflicts` | GET `/stock/conflicts` (offline sales below zero, ADR 0004) | O M |

### `purchases/` — M2 · Bruce · Peter

| operationId | Method and path | Roles |
|---|---|---|
| `listPurchases` | GET `/purchases` | O M |
| `getPurchase` | GET `/purchases/:purchaseId` | O M |
| `createPurchase` | POST `/purchases` | O M |
| `updatePurchase` | PATCH `/purchases/:purchaseId` (DRAFT only) | O M |
| `orderPurchase` | POST `/purchases/:purchaseId/order` | O M |
| `receivePurchase` | POST `/purchases/:purchaseId/receive` | O M |
| `cancelPurchase` | POST `/purchases/:purchaseId/cancel` | O M |

### `inventory-counts/` — M2 · Bruce · Peter

| operationId | Method and path | Roles |
|---|---|---|
| `listInventoryCounts` | GET `/inventory-counts` | O M |
| `createInventoryCount` | POST `/inventory-counts` | O M |
| `getInventoryCount` | GET `/inventory-counts/:countId` | O M |
| `recordInventoryCountItem` | PUT `/inventory-counts/:countId/items/:variantId` | O M |
| `applyInventoryCount` | POST `/inventory-counts/:countId/apply` | O M |
| `cancelInventoryCount` | POST `/inventory-counts/:countId/cancel` | O M |

### `registers/` and `cash-sessions/` — M3 · Bruce · Peter (`apps/pos` + `apps/app`)

| operationId | Method and path | Roles |
|---|---|---|
| `listRegisters` | GET `/registers` | O M C |
| `createRegister` | POST `/registers` | O |
| `updateRegister` | PATCH `/registers/:registerId` | O |
| `openCashSession` | POST `/cash-sessions` (409 `cash_register_busy` carries `holder` name and time) | O M C |
| `getCurrentCashSession` | GET `/cash-sessions/current` (operator's own session) | O M C (C: no expected amount) |
| `addCashMovement` | POST `/cash-sessions/:sessionId/movements` (sangria/suprimento, idempotent) | O M C |
| `closeCashSession` | POST `/cash-sessions/:sessionId/close` (blind count) | O M C (C: own only; response hides the difference from C) |
| `listCashSessions` | GET `/cash-sessions` | O M |
| `getCashSession` | GET `/cash-sessions/:sessionId` | O M |
| `saveCashSessionSummary` | PUT `/cash-sessions/:sessionId/summary` | O M |

### `sales/` and `returns/` — M3 · Bruce · Peter

| operationId | Method and path | Roles |
|---|---|---|
| `createSale` | POST `/sales` (idempotent by `clientRequestId`, ADR 0002/0004) | O M C |
| `listSales` | GET `/sales` (filters include `registerId`, `paymentMethod`; `needsReview`: O M) | O M; C only own session |
| `getSale` | GET `/sales/:saleId` | O M; C only own session |
| `createSaleReturn` | POST `/sales/:saleId/returns` (idempotent by `clientRequestId`, ADR 0014) | O M (C with manager PIN) |
| `cancelSale` | POST `/sales/:saleId/cancel` | O M (C with manager approval) |
| `reviewSale` | POST `/sales/:saleId/review` (flagged sales, ADR 0013) | O M |
| `getSaleReceipt` | GET `/sales/:saleId/receipt` (authenticated receipt data, ADR 0010) | O M C |
| `getPublicReceipt` (not built) | GET `/receipts/:receiptToken` (no session, rate limited) | public |
| `createReturn` | POST `/sales/:saleId/returns` (idempotent) | O M (C with manager approval) |
| `listReturns` | GET `/returns` | O M |

### `pos/` — M3 · Bruce · Peter (`apps/pos`)

| operationId | Method and path | Roles |
|---|---|---|
| `getPosCatalog` | GET `/pos/catalog?since=` (snapshot for offline use, no cost) | O M C |
| `checkApprovalPin` | POST `/approvals/check`; `setApprovalPin` PUT `/approval-pin`; `getApprovalPinStatus` GET `/approval-pin` (built instead of the token flow, ADR 0010) | O M C |
| `approveWithManager` (not built) | POST `/pos/manager-approvals` (PIN check, returns a short-lived approval token) | O M C (the approver must be O/M) |

### `customers/` — M3 · Bruce · Peter

| operationId | Method and path | Roles |
|---|---|---|
| `listCustomers` | GET `/customers` | O M C (C: search only, name and phone) |
| `createCustomer` | POST `/customers` | O M C |
| `updateCustomer` | PATCH `/customers/:customerId` | O M |
| `archiveCustomer` | POST `/customers/:customerId/archive` | O M |

### `finance/` — M4 · Bruce · Peter

| operationId | Method and path | Roles |
|---|---|---|
| `listFinancialEntries` | GET `/financial-entries` (direction, status, due period) | O M |
| `createFinancialEntry` | POST `/financial-entries` | O M |
| `updateFinancialEntry` | PATCH `/financial-entries/:entryId` | O M |
| `settleFinancialEntry` | POST `/financial-entries/:entryId/settle` | O M |
| `cancelFinancialEntry` | POST `/financial-entries/:entryId/cancel` | O M |
| `listFinancialCategories` | GET `/financial-categories` | O M |
| `createFinancialCategory` | POST `/financial-categories` | O M |
| `updateFinancialCategory` | PATCH `/financial-categories/:categoryId` | O M |
| `listCardFeeRules` | GET `/card-fee-rules` | O M |
| `upsertCardFeeRule` | PUT `/card-fee-rules` | O |
| `deleteCardFeeRule` | DELETE `/card-fee-rules/:ruleId` | O |
| `getCashFlow` | GET `/finance/cash-flow` | O M |
| `getProfitAndLoss` | GET `/finance/profit-and-loss?month=` | O M |

### `reports/` — M4 · Bruce + Vision (shared with the AI tools) · Peter (dashboard)

| operationId | Method and path | Roles |
|---|---|---|
| `getDashboard` | GET `/reports/dashboard` | O M |
| `getSalesSummary` | GET `/reports/sales-summary` | O M |
| `getTopProducts` | GET `/reports/top-products` | O M |
| `getProductProfit` | GET `/reports/product-profit` | O M |
| `getLowStock` | GET `/reports/low-stock` | O M |

### `store-settings/` — M2 · Bruce · Peter

| operationId | Method and path | Roles |
|---|---|---|
| `getStoreSettings` | GET `/store-settings` | O M C (C: receipt fields only) |
| `updateStoreSettings` | PATCH `/store-settings` | O |

### `ai/` — M5 · Vision · Peter (screens)

Cashier gets 403 on everything except the public demo. Without
`ANTHROPIC_API_KEY` the AI routes answer 503 `ai:disabled` (closing summary and
restock still return their fixed, computed content). Details: [ai.md](./ai.md).

| operationId | Method and path | Roles |
|---|---|---|
| `getAiStatus` | GET `/ai/status` | O M |
| `askStore` | POST `/ai/chat` | O M |
| `createAiExtraction` | POST `/ai/extractions` | O M |
| `getAiDraft` | GET `/ai/drafts/:draftId` | O M |
| `confirmAiDraft` | POST `/ai/drafts/:draftId/confirm` | O M |
| `discardAiDraft` | POST `/ai/drafts/:draftId/discard` | O M |
| `createClosingSummary` | POST `/ai/closing-summary` | O M |
| `saveClosingSummary` | POST `/ai/closing-summary/save` | O M |
| `createRestockSuggestion` | POST `/ai/restock` | O M |
| `getAiDemoQuestions` | GET `/ai/demo/questions` | public |
| `askAiDemo` | POST `/ai/demo/ask` | public |

### Existing boilerplate modules (unchanged)

`me/`, `audit/`, `api-keys/`, `notifications/`, `storage/`, `entitlements/`
(see `tech-debt.md`), `queues/`. `payment/` and `subscription/` are SaaS
billing and out of scope; leave them untouched.
