import NiceModal from '@ebay/nice-modal-react'
import type { VariantPickerModalProps } from '@/components/modals/variant-picker-modal'

export const MODAL_IDS = { variantPicker: 'variant-picker' } as const

export function openVariantPicker(props: VariantPickerModalProps) {
  NiceModal.show(MODAL_IDS.variantPicker, { ...props })
}
