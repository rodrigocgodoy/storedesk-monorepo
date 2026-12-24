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
import { DemoOff } from '@/components/demo-off'
import { useDemoConfig } from '@/hooks/use-demo-config'
import { apiProblem, errorMessage } from '@/lib/api-error'
import { useStoreRole } from '@/lib/use-store-role'

/** Owner/manager sets the PIN that approves risky actions at the register. */
export function ApprovalPinCard() {
  const { t } = useTranslation('account')
  const { t: td } = useTranslation('demo')
  const { canManage } = useStoreRole()
  const status = useGetApprovalPinStatus({ query: { enabled: canManage } })
  const demo = useDemoConfig()
  const save = useSetApprovalPin()
  const [pin, setPin] = useState('')
  const [proof, setProof] = useState('')
  const [byPassword, setByPassword] = useState(false)
  const [error, setError] = useState<string>()

  if (!canManage) return null

  const isSet = status.data?.data.isSet === true
  const valid = /^\d{4,8}$/.test(pin)
  const proven = !isSet || (byPassword ? proof !== '' : /^\d{4,8}$/.test(proof))
  const ready = !demo && status.data !== undefined && valid && proven

  async function submit() {
    if (!ready) return
    setError(undefined)
    try {
      await save.mutateAsync({
        data: {
          pin,
          ...(isSet &&
            (byPassword ? { password: proof } : { currentPin: proof })),
        },
      })
      setPin('')
      setProof('')
      toast.success(t('approvalPin.saved'))
    } catch (failure) {
      setError(
        apiProblem(failure).code === 'approval_pin_confirmation_invalid'
          ? t(byPassword ? 'approvalPin.wrongPassword' : 'approvalPin.wrongPin')
          : errorMessage(failure, t('approvalPin.failed')),
      )
    }
    await status.refetch()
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
          {isSet && (
            <>
              <Label htmlFor="approval-proof">
                {t(
                  byPassword
                    ? 'approvalPin.password'
                    : 'approvalPin.currentPin',
                )}
              </Label>
              <Input
                id="approval-proof"
                type="password"
                inputMode={byPassword ? 'text' : 'numeric'}
                autoComplete={byPassword ? 'current-password' : 'off'}
                maxLength={byPassword ? 200 : 8}
                value={proof}
                onChange={event =>
                  setProof(
                    byPassword
                      ? event.target.value
                      : event.target.value.replace(/\D/g, ''),
                  )
                }
              />
              <button
                type="button"
                className="self-start text-sm underline underline-offset-4"
                onClick={() => {
                  setByPassword(!byPassword)
                  setProof('')
                  setError(undefined)
                }}
              >
                {t(
                  byPassword
                    ? 'approvalPin.useCurrentPin'
                    : 'approvalPin.usePassword',
                )}
              </button>
            </>
          )}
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
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          {demo?.managerPin && (
            <p data-testid="demo-pin" className="text-sm tabular-nums">
              {td('managerPin', { pin: demo.managerPin })}
            </p>
          )}
          <DemoOff />
          <div>
            <Button type="submit" disabled={!ready || save.isPending}>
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
