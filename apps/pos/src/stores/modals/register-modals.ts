import NiceModal from '@ebay/nice-modal-react'
import { VariantPickerModal } from '@/components/modals/variant-picker-modal'
import { MODAL_IDS } from './open-modals'

NiceModal.register(MODAL_IDS.variantPicker, VariantPickerModal)
