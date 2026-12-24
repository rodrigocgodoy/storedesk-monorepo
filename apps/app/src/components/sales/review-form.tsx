import { useReviewSale } from '@repo/api-client/hooks'
import { Button } from '@repo/ui/components/button'
import { Label } from '@repo/ui/components/label'
import { Textarea } from '@repo/ui/components/textarea'
import { useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { PILL } from '@/components/page'
import { apiProblem } from '@/lib/api-error'

/**
 * Marks a flagged sale as checked, with an optional note. Somebody else may
 * have done it in the meantime: the lists are reloaded in that case too.
 */
export function ReviewForm({
  saleId,
  onDone,
}: {
  saleId: string
  onDone?: () => void
}) {
  const { t } = useTranslation('backoffice')
  const queryClient = useQueryClient()
  const review = useReviewSale()
  const [note, setNote] = useState('')
  const noteId = useId()
  const [ownSale, setOwnSale] = useState(false)

  async function reload() {
    await queryClient.invalidateQueries({
      predicate: query => {
        const url = (query.queryKey[0] as { url?: string } | undefined)?.url
        return url === '/sales' || url === '/sales/:saleId'
      },
    })
  }

  async function submit() {
    try {
      await review.mutateAsync({
        saleId,
        data: { note: note.trim() || undefined },
      })
      toast.success(t('sales.review.done'))
    } catch (error) {
      const { code } = apiProblem(error)
      if (code === 'sale_review_own') {
        setOwnSale(true)
        return
      }
      if (
        code !== 'sale_already_reviewed' &&
        code !== 'sale_nothing_to_review'
      ) {
        toast.error(t('state.saveError'))
        return
      }
      toast.info(t(`sales.review.${code}`))
    }
    await reload()
    onDone?.()
  }

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={event => {
        event.preventDefault()
        submit()
      }}
    >
      <Label htmlFor={noteId}>{t('sales.review.note')}</Label>
      <Textarea
        id={noteId}
        maxLength={500}
        value={note}
        placeholder={t('sales.review.notePlaceholder')}
        onChange={event => setNote(event.target.value)}
      />
      {ownSale && (
        <p role="alert" className="text-sm text-warning">
          {t('sales.review.ownSale')}
        </p>
      )}
      <Button
        type="submit"
        className={PILL}
        disabled={review.isPending || ownSale}
      >
        {t('sales.review.submit')}
      </Button>
    </form>
  )
}
