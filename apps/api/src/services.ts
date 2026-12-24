import type { FastifyInstance } from 'fastify'
import { ApiKeyService } from '@/modules/api-keys/service.js'
import { ApprovalService } from '@/modules/approvals/service.js'
import { AuditService } from '@/modules/audit/service.js'
import { BarcodeService } from '@/modules/barcodes/service.js'
import { BetterAuthService } from '@/modules/better-auth/service.js'
import { CashSessionService } from '@/modules/cash-sessions/service.js'
import { CatalogService } from '@/modules/catalog/service.js'
import { EntitlementsService } from '@/modules/entitlements/service.js'
import { FinanceService } from '@/modules/finance/service.js'
import { MeService } from '@/modules/me/service.js'
import { NotificationService } from '@/modules/notifications/service.js'
import { PaymentService } from '@/modules/payment/service.js'
import { PurchaseService } from '@/modules/purchases/service.js'
import { SaleService } from '@/modules/sales/service.js'
import { StockService } from '@/modules/stock/service.js'
import { StorageService } from '@/modules/storage/service.js'
import { SubscriptionService } from '@/modules/subscription/service.js'
import { SupplierService } from '@/modules/suppliers/service.js'
import { tp } from '@/utils/fastify.js'

declare module 'fastify' {
  interface FastifyInstance {
    services: {
      auth: BetterAuthService
      payment: PaymentService
      subscription: SubscriptionService
      entitlements: EntitlementsService
      audit: AuditService
      apiKeys: ApiKeyService
      me: MeService
      notifications: NotificationService
      storage: StorageService
      catalog: CatalogService
      barcodes: BarcodeService
      suppliers: SupplierService
      stock: StockService
      purchases: PurchaseService
      approvals: ApprovalService
      cashSessions: CashSessionService
      sales: SaleService
      finance: FinanceService
    }
  }
}

export const servicePlugin = tp(async scope => {
  scope.decorate('services', createServices())
})

export function createServices(): FastifyInstance['services'] {
  const subscription = new SubscriptionService()
  const stock = new StockService()
  const approvals = new ApprovalService()
  return {
    auth: new BetterAuthService(),
    payment: new PaymentService(),
    subscription,
    // Reusa a mesma instância de SubscriptionService (resolve o plano ativo).
    entitlements: new EntitlementsService(subscription),
    audit: new AuditService(),
    apiKeys: new ApiKeyService(),
    me: new MeService(),
    notifications: new NotificationService(),
    storage: new StorageService(),
    catalog: new CatalogService(),
    barcodes: new BarcodeService(),
    suppliers: new SupplierService(),
    stock,
    purchases: new PurchaseService(),
    approvals,
    cashSessions: new CashSessionService(approvals),
    sales: new SaleService(approvals, stock),
    finance: new FinanceService(),
  }
}
