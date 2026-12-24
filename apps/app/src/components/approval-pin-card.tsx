import {
  useGetApprovalPinStatus,
  useSetApprovalPin,
} from '@repo/api-client/hooks'
import { Button } from '@repo/ui/components/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@repo/ui/components/card'
import { Input } from '@repo/ui/components/input'
import { Label } from '@repo/ui/components/label'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { useStoreRole } from '@/lib/use-store-role'

/** Owner/manager sets the PIN that approves risky actions at the register. */
export function ApprovalPinCard() {
  const { t } = useTranslation('account')
  const { canManage } = useStoreRole()
  const status = useGetApprovalPinStatus({ query: { enabled: canManage } })
  const save = useSetApprovalPin()
  const [pin, setPin] = useState('')

  if (!canManage) return null

  const isSet = status.data?.data.isSet === true
  const valid = /^\d{4,8}$/.test(pin)

  async function submit() {
    if (!valid) return
    try {
      await save.mutateAsync({ data: { pin } })
      setPin('')
      toast.success(t('approvalPin.saved'))
      await status.refetch()
    } catch {
      toast.error(t('approvalPin.failed'))
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('approvalPin.title')}</CardTitle>
        <CardDescription>{t('approvalPin.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="flex flex-col gap-3"
          onSubmit={event => {
            event.preventDefault()
            void submit()
          }}
        >
          <p className="text-muted-foreground text-sm">
            {isSet
              ? t('approvalPin.status_set')
              : t('approvalPin.status_unset')}
          </p>
          <Label htmlFor="approval-pin">{t('approvalPin.pin')}</Label>
          <Input
            id="approval-pin"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={8}
            value={pin}
            onChange={event => setPin(event.target.value.replace(/\D/g, ''))}
          />
          {pin !== '' && !valid && (
            <p role="alert" className="text-destructive text-sm">
              {t('approvalPin.invalid')}
            </p>
          )}
          <div>
            <Button type="submit" disabled={!valid || save.isPending}>
              {isSet
                ? t('approvalPin.action_change')
                : t('approvalPin.action_set')}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
