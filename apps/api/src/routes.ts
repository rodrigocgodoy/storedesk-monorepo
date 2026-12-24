import { aiRoute } from '@/modules/ai/route.js'
import { apiKeysRoute } from '@/modules/api-keys/route.js'
import { approvalsRoute } from '@/modules/approvals/route.js'
import { auditRoute } from '@/modules/audit/route.js'
import { barcodesRoute } from '@/modules/barcodes/route.js'
import { betterAuthRoute } from '@/modules/better-auth/route.js'
import { cashSessionsRoute } from '@/modules/cash-sessions/route.js'
import { catalogRoute } from '@/modules/catalog/route.js'
import { demoRoute } from '@/modules/demo/route.js'
import { entitlementsRoute } from '@/modules/entitlements/route.js'
import { financeRoute } from '@/modules/finance/route.js'
import { meRoute } from '@/modules/me/route.js'
import { notificationsRoute } from '@/modules/notifications/route.js'
import { paymentRoute } from '@/modules/payment/route.js'
import { purchasesRoute } from '@/modules/purchases/route.js'
import { reportsRoute } from '@/modules/reports/route.js'
import { salesRoute } from '@/modules/sales/route.js'
import { stockRoute } from '@/modules/stock/route.js'
import { storageRoute } from '@/modules/storage/route.js'
import { subscriptionRoute } from '@/modules/subscription/route.js'
import { suppliersRoute } from '@/modules/suppliers/route.js'
import { tp } from '@/utils/fastify.js'

export const routesPlugin = tp(async app => {
  await app.register(betterAuthRoute)
  await app.register(meRoute)
  await app.register(demoRoute)
  await app.register(paymentRoute)
  await app.register(subscriptionRoute)
  await app.register(entitlementsRoute)
  await app.register(auditRoute)
  await app.register(apiKeysRoute)
  await app.register(notificationsRoute)
  await app.register(storageRoute)
  await app.register(catalogRoute)
  await app.register(barcodesRoute)
  await app.register(suppliersRoute)
  await app.register(stockRoute)
  await app.register(purchasesRoute)
  await app.register(approvalsRoute)
  await app.register(cashSessionsRoute)
  await app.register(salesRoute)
  await app.register(financeRoute)
  await app.register(reportsRoute)
  await app.register(aiRoute)
})
