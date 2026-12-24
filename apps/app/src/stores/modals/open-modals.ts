import NiceModal from '@ebay/nice-modal-react'
import { MODAL_ID as CATEGORY } from '@/components/modals/category-modal'
import {
  MODAL_ID as CONFIRM,
  type ConfirmProps,
} from '@/components/modals/confirm-modal'
import { MODAL_ID as CREATE_ORGANIZATION } from '@/components/modals/create-organization-modal'
import { MODAL_ID as PURCHASE_DETAIL } from '@/components/modals/purchase-detail-modal'
import { MODAL_ID as STOCK_ADJUST } from '@/components/modals/stock-adjust-modal'
import { MODAL_ID as STOCK_ENTRY } from '@/components/modals/stock-entry-modal'
import {
  MODAL_ID as SUPPLIER,
  type Supplier,
} from '@/components/modals/supplier-modal'
import type { StockLevel } from '@/components/stock/levels-table'

/**
 * Wrappers finos para abrir cada modal.
 *
 * A regra é: **nunca chamar `NiceModal.show('id')` espalhado pelo código**. O id
 * é uma string mágica — se ela vaza para dez arquivos, renomear um modal vira
 * caça ao texto, e um typo falha em silêncio (o modal simplesmente não abre).
 * Concentrando aqui, o resto do app chama uma função tipada.
 */

type Organization = { id: string; name: string; slug: string }

/**
 * Abre o modal de criar organização. A promise resolve com a organização criada
 * (quem chamou pode usar o retorno) ou nunca resolve, se o usuário fechar.
 */
export const openCreateOrganization = (): Promise<Organization> =>
  NiceModal.show(CREATE_ORGANIZATION) as Promise<Organization>

/** Resolves with true when the user accepts. */
export const openConfirm = (props: ConfirmProps): Promise<boolean> =>
  NiceModal.show(CONFIRM, { ...props }) as Promise<boolean>

/** Resolves with the new category id; never resolves if dismissed. */
export const openCreateCategory = (): Promise<string> =>
  NiceModal.show(CATEGORY) as Promise<string>

/** `supplierId` preselects the supplier (from the suppliers screen). */
export const openStockEntry = (supplierId?: string) => {
  NiceModal.show(STOCK_ENTRY, { supplierId })
}

export const openStockAdjust = (level?: StockLevel) => {
  NiceModal.show(STOCK_ADJUST, { level })
}

export const openSupplier = (supplier?: Supplier) => {
  NiceModal.show(SUPPLIER, { supplier })
}

export const openPurchaseDetail = (purchaseId: string) => {
  NiceModal.show(PURCHASE_DETAIL, { purchaseId })
}
