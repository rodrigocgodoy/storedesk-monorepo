import NiceModal from '@ebay/nice-modal-react'
import {
  MODAL_ID as CATEGORY,
  CategoryModal,
} from '@/components/modals/category-modal'
import {
  MODAL_ID as CONFIRM,
  ConfirmModal,
} from '@/components/modals/confirm-modal'
import {
  MODAL_ID as CREATE_ORGANIZATION,
  CreateOrganizationModal,
} from '@/components/modals/create-organization-modal'
import {
  MODAL_ID as PURCHASE_DETAIL,
  PurchaseDetailModal,
} from '@/components/modals/purchase-detail-modal'
import {
  MODAL_ID as STOCK_ADJUST,
  StockAdjustModal,
} from '@/components/modals/stock-adjust-modal'
import {
  MODAL_ID as STOCK_ENTRY,
  StockEntryModal,
} from '@/components/modals/stock-entry-modal'
import {
  MODAL_ID as SUPPLIER,
  SupplierModal,
} from '@/components/modals/supplier-modal'

/**
 * Registro dos modais da aplicação — importado **uma vez** no layout raiz.
 *
 * Registrar por id aqui é o que permite abrir um modal de qualquer lugar sem
 * importar o componente. O custo de esquecer o registro é um `show()` que não
 * faz nada, então mantenha este arquivo como a lista completa.
 */
NiceModal.register(CREATE_ORGANIZATION, CreateOrganizationModal)
NiceModal.register(CONFIRM, ConfirmModal)
NiceModal.register(CATEGORY, CategoryModal)
NiceModal.register(STOCK_ENTRY, StockEntryModal)
NiceModal.register(STOCK_ADJUST, StockAdjustModal)
NiceModal.register(SUPPLIER, SupplierModal)
NiceModal.register(PURCHASE_DETAIL, PurchaseDetailModal)
