import NiceModal, { useModal } from '@ebay/nice-modal-react'
import { useGetPurchase } from '@repo/api-client/hooks'
import { Money } from '@repo/ui/components/money'
import { useTranslation } from 'react-i18next'
import { ErrorState } from '@/components/page'
import { SideSheet } from '@/components/side-sheet'
import { registeredBy } from '@/components/stock/purchases-table'
import { formatQuantity } from '@/lib/money'

export const MODAL_ID = 'purchase-detail'

/** One received purchase with its items and the cost of each. */
export const PurchaseDetailModal = NiceModal.create(
  ({ purchaseId }: { purchaseId: string }) => {
    const modal = useModal()
    const { t, i18n } = useTranslation('backoffice')
    const query = useGetPurchase(purchaseId)
    const purchase = query.data?.data
    const day = purchase
      ? new Intl.DateTimeFormat(i18n.resolvedLanguage, {
          dateStyle: 'short',
          timeStyle: 'short',
        }).format(new Date(purchase.receivedAt ?? purchase.createdAt))
      : ''

    return (
      <SideSheet
        open={modal.visible}
        onClose={() => modal.remove()}
        title={t('stock.purchases.detail.title', { date: day })}
        description={t('stock.purchases.detail.description')}
      >
        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-5">
          {query.isError ? (
            <ErrorState onRetry={() => query.refetch()} />
          ) : !purchase ? null : (
            <>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                <dt className="text-muted-foreground">
                  {t('stock.purchases.columns.supplier')}
                </dt>
                <dd>
                  {purchase.supplierName ?? t('stock.purchases.noSupplier')}
                </dd>
                <dt className="text-muted-foreground">
                  {t('stock.purchases.detail.invoice')}
                </dt>
                <dd>{purchase.invoiceNumber ?? '—'}</dd>
                {registeredBy(purchase) && (
                  <>
                    <dt className="text-muted-foreground">
                      {t('stock.purchases.detail.registeredBy')}
                    </dt>
                    <dd>{registeredBy(purchase)}</dd>
                  </>
                )}
                {purchase.notes && (
                  <>
                    <dt className="text-muted-foreground">
                      {t('stock.purchases.detail.notes')}
                    </dt>
                    <dd>{purchase.notes}</dd>
                  </>
                )}
              </dl>
              <table className="w-full text-sm">
                <thead className="text-left text-muted-foreground text-xs">
                  <tr>
                    <th className="pb-2 font-medium">
                      {t('products.columns.product')}
                    </th>
                    <th className="pb-2 text-right font-medium">
                      {t('stock.purchases.detail.quantity')}
                    </th>
                    <th className="pb-2 text-right font-medium">
                      {t('stock.purchases.detail.unitCost')}
                    </th>
                    <th className="pb-2 text-right font-medium">
                      {t('stock.purchases.detail.total')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {purchase.items.map(item => (
                    <tr key={item.id} className="border-border border-t">
                      <td className="py-2 pr-2">
                        <span className="block truncate font-medium">
                          {item.productName}
                        </span>
                        <span className="block text-muted-foreground text-xs">
                          {[item.variantName, item.sku]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </td>
                      <td className="whitespace-nowrap py-2 text-right">
                        {formatQuantity(item.quantityMilli)}
                      </td>
                      <td className="whitespace-nowrap py-2 text-right">
                        <Money cents={item.unitCostCents} />
                      </td>
                      <td className="whitespace-nowrap py-2 text-right font-medium">
                        <Money cents={item.totalCents} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
        {purchase && (
          <footer className="flex items-center justify-between border-border border-t p-5">
            <span className="text-muted-foreground text-xs">
              {t('stock.purchases.columns.total')}
            </span>
            <span className="font-[650] text-primary text-xl">
              <Money cents={purchase.totalCents} />
            </span>
          </footer>
        )}
      </SideSheet>
    )
  },
)
