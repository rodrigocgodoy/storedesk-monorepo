import { zodResolver } from '@hookform/resolvers/zod'
import { Button } from '@repo/ui/components/button'
import { Field, FieldError, FieldLabel } from '@repo/ui/components/field'
import { Input } from '@repo/ui/components/input'
import { authClient } from '@repo/utils/auth-client'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter, useSearch } from '@tanstack/react-router'
import { useMemo } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { z } from 'zod'
import { Logo } from '@/components/shared/logo'
import { useDemoConfig } from '@/hooks/use-demo-config'
import { SIGN_IN_PROMPT_ID } from '@/hooks/use-sign-in-prompt'
import {
  clearOperator,
  clearSignOutPending,
  isSignOutPending,
} from '@/lib/offline-session'
import { refreshAuthState } from '@/lib/session'
import { resetSyncBackoff } from '@/lib/sync-outbox'

type SignInValues = { email: string; password: string }

export function LoginForm() {
  const { t } = useTranslation(['pos', 'validation'])
  const router = useRouter()
  const queryClient = useQueryClient()
  const { redirect } = useSearch({ from: '/_auth' })
  const demo = useDemoConfig()

  const schema = useMemo(
    () =>
      z.object({
        email: z.email(t('validation:email')),
        password: z.string().min(8, t('validation:passwordMin', { count: 8 })),
      }),
    [t],
  )

  const form = useForm<SignInValues>({
    resolver: zodResolver(schema),
    mode: 'onTouched',
    defaultValues: { email: '', password: '' },
  })

  /** A sign-out made offline: end that server session before a new one. */
  async function endPendingSession() {
    if (!isSignOutPending()) return true
    try {
      const { error } = await authClient.signOut()
      return !error
    } catch {
      return false
    }
  }

  async function onSubmit(values: SignInValues) {
    if (!(await endPendingSession())) {
      toast.error(t('login.failed'))
      return
    }
    const { error } = await authClient.signIn.email(values)
    if (error) {
      toast.error(t('login.failed'))
      return
    }
    // A new sign-in replaces whatever the device remembered.
    clearSignOutPending()
    await clearOperator()
    // Nothing read for the previous session (or for nobody) may stay.
    queryClient.removeQueries({ queryKey: ['session'] })
    queryClient.removeQueries({ queryKey: ['pos'] })
    refreshAuthState()
    resetSyncBackoff()
    toast.dismiss(SIGN_IN_PROMPT_ID)
    router.history.push(redirect || '/')
  }

  const demoAccounts = (['owner', 'cashier'] as const)
    .map(role => demo?.accounts.find(account => account.role === role))
    .filter(account => account !== undefined)

  return (
    <div className="w-full max-w-sm rounded-xl border bg-card p-8">
      <Logo />
      <h1 className="mt-6 font-semibold text-xl">{t('login.title')}</h1>
      <p className="mt-1 text-muted-foreground text-sm">
        {t('login.subtitle')}
      </p>
      <form
        noValidate
        onSubmit={form.handleSubmit(onSubmit)}
        className="mt-6 flex flex-col gap-4"
      >
        {(['email', 'password'] as const).map(name => (
          <Controller
            key={name}
            control={form.control}
            name={name}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor={name}>{t(`login.${name}`)}</FieldLabel>
                <Input
                  {...field}
                  id={name}
                  type={name}
                  autoComplete={name === 'email' ? 'email' : 'current-password'}
                  aria-invalid={fieldState.invalid}
                  className="h-11"
                />
                <FieldError errors={[fieldState.error]} />
              </Field>
            )}
          />
        ))}
        <Button
          type="submit"
          disabled={form.formState.isSubmitting}
          className="press mt-2 h-12 rounded-full font-bold text-md"
        >
          {form.formState.isSubmitting
            ? t('login.submitting')
            : t('login.submit')}
        </Button>
      </form>
      {demo && demoAccounts.length > 0 && (
        <div data-testid="demo-login" className="mt-6 grid gap-2 border-t pt-5">
          <p className="text-muted-foreground text-sm">{t('demo.notice')}</p>
          {demoAccounts.map(account => (
            <Button
              key={account.role}
              type="button"
              variant="secondary"
              disabled={form.formState.isSubmitting}
              onClick={() =>
                void onSubmit({
                  email: account.email,
                  password: account.password,
                })
              }
              className="press h-11 rounded-full font-semibold"
            >
              {t(
                account.role === 'owner'
                  ? 'demo.enterOwner'
                  : 'demo.enterCashier',
              )}
            </Button>
          ))}
          {demo.managerPin && (
            <p className="text-muted-foreground text-sm tabular-nums">
              {t('demo.managerPin', { pin: demo.managerPin })}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
