import { useCloseCashSession } from '@repo/api-client/hooks'
import { Button } from '@repo/ui/components/button'
import { Label } from '@repo/ui/components/label'
import { Textarea } from '@repo/ui/components/textarea'
import { useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { MoneyInput } from '@/components/decimal-input'
import { PILL } from '@/components/page'
import { SideSheet } from '@/components/side-sheet'
import { apiProblem } from '@/lib/api-error'
import { formatCents } from '@/lib/money'

/**
 * Closes a register somebody left open. Count first, then confirm: closing
 * cannot be undone. The server computes the difference and audits who did it.
 */
export function CloseSession({
  session,
}: {
  session: { id: string; registerName: string; openedBy: { name: string } }
}) {
  const { t } = useTranslation('backoffice')
  const queryClient = useQueryClient()
  const close = useCloseCashSession()
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [counted, setCounted] = useState<number | null>(null)
  const [notes, setNotes] = useState('')
  const countedId = useId()
  const notesId = useId()

  function dismiss() {
    setOpen(false)
    setConfirming(false)
    setCounted(null)
    setNotes('')
  }

  async function reload() {
    await queryClient.invalidateQueries({
      predicate: query => {
        const url = (query.queryKey[0] as { url?: string } | undefined)?.url
        return (
          !!url?.startsWith('/cash-sessions') || url === '/reports/dashboard'
        )
      },
    })
  }

  async function confirm() {
    if (counted === null) return
    try {
      await close.mutateAsync({
        sessionId: session.id,
        data: { countedCents: counted, notes: notes.trim() || undefined },
      })
      toast.success(t('registers.close.done'))
    } catch (error) {
      // 409: somebody closed it first. The reload shows their numbers.
      if (apiProblem(error).status !== 409) {
        toast.error(t('state.saveError'))
        return
      }
      toast.info(t('registers.close.alreadyClosed'))
    }
    await reload()
    dismiss()
  }

  return (
    <>
      <Button className={PILL} onClick={() => setOpen(true)}>
        {t('registers.close.action')}
      </Button>
      <SideSheet
        open={open}
        onClose={dismiss}
        title={t('registers.close.title', { register: session.registerName })}
        description={t('registers.close.description', {
          name: session.openedBy.name,
        })}
      >
        <form
          className="flex flex-col gap-4 overflow-y-auto p-5"
          onSubmit={event => {
            event.preventDefault()
            if (counted === null) return
            if (confirming) confirm()
            else setConfirming(true)
          }}
        >
          {confirming && counted !== null ? (
            <p role="alert" className="text-sm">
              {t('registers.close.confirmText', {
                value: formatCents(counted),
                name: session.openedBy.name,
              })}
            </p>
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={countedId}>
                  {t('registers.close.counted')}
                </Label>
                <MoneyInput
                  id={countedId}
                  value={counted}
                  onValueChange={setCounted}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={notesId}>{t('registers.close.notes')}</Label>
                <Textarea
                  id={notesId}
                  maxLength={500}
                  value={notes}
                  onChange={event => setNotes(event.target.value)}
                />
              </div>
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              className={PILL}
              onClick={confirming ? () => setConfirming(false) : dismiss}
            >
              {t(confirming ? 'registers.close.back' : 'actions.cancel')}
            </Button>
            {/* A new button per step: a double click cannot skip the confirmation. */}
            <Button
              key={confirming ? 'confirm' : 'review'}
              type="submit"
              className={PILL}
              disabled={counted === null || close.isPending}
            >
              {t(
                confirming
                  ? 'registers.close.confirm'
                  : 'registers.close.continue',
              )}
            </Button>
          </div>
        </form>
      </SideSheet>
    </>
  )
}
