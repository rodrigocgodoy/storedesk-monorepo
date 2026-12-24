import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@repo/ui/components/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import { authClient } from '@repo/utils/auth-client'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { ChevronsUpDown, LogOut } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useOfflineOperator } from '@/hooks/use-operator'
import {
  clearOperator,
  clearSignOutPending,
  markSignOutPending,
} from '@/lib/offline-session'

/** Active store (Better Auth organization), store switch and sign out. */
export function StoreMenu({
  locked,
  hasOpenSale,
}: {
  locked: boolean
  /** Items in the cart or sales on hold: signing out asks first. */
  hasOpenSale: boolean
}) {
  const { t } = useTranslation('pos')
  const router = useRouter()
  const queryClient = useQueryClient()
  const { data: stores } = authClient.useListOrganizations()
  const { data: active } = authClient.useActiveOrganization()
  const { data: session } = authClient.useSession()
  const offline = useOfflineOperator()
  const [confirming, setConfirming] = useState(false)

  async function signOut() {
    // The device forgets the operator first; if the API is away, the server
    // session is ended as soon as it answers again.
    await clearOperator()
    markSignOutPending()
    try {
      const { error } = await authClient.signOut()
      if (!error) clearSignOutPending()
    } catch {
      // Stays pending.
    }
    queryClient.clear()
    router.navigate({ to: '/login' })
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger className="flex min-h-10 items-center gap-2 rounded-md px-1.5 text-left text-xs leading-snug hover:bg-card max-[1180px]:max-w-32">
          <span className="min-w-0 flex-1">
            <strong className="block truncate font-medium text-sm">
              {active?.name ?? offline?.storeName}
            </strong>
            <span className="block truncate text-muted-foreground">
              {session?.user.name ?? offline?.userName}
            </span>
          </span>
          <ChevronsUpDown aria-hidden className="size-3.5 opacity-60" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-56">
          <DropdownMenuLabel>{t('store.switch')}</DropdownMenuLabel>
          {stores?.map(store => (
            <DropdownMenuItem
              key={store.id}
              disabled={locked || store.id === active?.id}
              onSelect={() =>
                authClient.organization.setActive({ organizationId: store.id })
              }
            >
              {store.name}
            </DropdownMenuItem>
          ))}
          {locked && (
            <p className="max-w-56 px-2 py-1 text-muted-foreground text-xs">
              {t('store.lockedHint')}
            </p>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => (hasOpenSale ? setConfirming(true) : signOut())}
          >
            <LogOut className="size-4" />
            {t('store.signOut')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent className="max-w-md">
          <DialogTitle>{t('store.signOutConfirm.title')}</DialogTitle>
          <DialogDescription>
            {t('store.signOutConfirm.body')}
          </DialogDescription>
          <DialogFooter>
            <button
              type="button"
              // biome-ignore lint/a11y/noAutofocus: the safe answer is the default
              autoFocus
              onClick={() => setConfirming(false)}
              className="press h-11 rounded-full bg-secondary px-5 font-medium"
            >
              {t('store.signOutConfirm.stay')}
            </button>
            <button
              type="button"
              onClick={signOut}
              className="press h-11 rounded-full bg-primary px-5 font-semibold text-primary-foreground"
            >
              {t('store.signOutConfirm.leave')}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
