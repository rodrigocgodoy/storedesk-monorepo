import { Input } from '@repo/ui/components/input'
import { useNavigate } from '@tanstack/react-router'
import { ScanBarcode } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { errorMessage } from '@/lib/api-error'
import { findBarcodeOwner } from '@/lib/barcode'
import { BARCODE_PATTERN } from '@/lib/variant-grid'

/**
 * One field for a scanned or typed code (a USB scanner ends with Enter): opens
 * the product that has it, or a new product with the code filled in.
 */
export function AddByBarcode() {
  const { t } = useTranslation('backoffice')
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit() {
    const value = code.trim()
    if (!value || busy) return
    if (value.length > 64 || !BARCODE_PATTERN.test(value)) {
      toast.error(t('form.errors.barcode'))
      return
    }
    setBusy(true)
    try {
      const owner = await findBarcodeOwner(value)
      if (owner) {
        navigate({
          to: '/products/$productId',
          params: { productId: owner.productId },
        })
      } else {
        navigate({ to: '/products/new', search: { barcode: value } })
      }
    } catch (error) {
      toast.error(errorMessage(error, t('state.loadError')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      onSubmit={event => {
        event.preventDefault()
        submit()
      }}
      className="relative w-64"
    >
      <ScanBarcode
        aria-hidden
        className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        aria-label={t('products.addByBarcode')}
        placeholder={t('products.addByBarcode')}
        className="h-[38px] rounded-full bg-card pl-9"
        autoComplete="off"
        value={code}
        readOnly={busy}
        onChange={event => setCode(event.target.value)}
      />
    </form>
  )
}
