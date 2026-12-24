import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import { authClient } from '@repo/utils/auth-client'
import { ChevronsUpDown, LogOut } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { SignOutDialog } from '@/components/shared/sign-out-dialog'
import { useOfflineOperator } from '@/hooks/use-operator'
import { useSignOut } from '@/hooks/use-sign-out'

/** Active store (Better Auth organization), store switch and sign out. */
export function StoreMenu({
  storeId,
  locked,
  hasOpenSale,
}: {
  storeId: string
  locked: boolean
  /** Items in the cart or sales on hold: signing out asks first. */
  hasOpenSale: boolean
}) {
  const { t } = useTranslation('pos')
  const { data: stores } = authClient.useListOrganizations()
  const { data: active } = authClient.useActiveOrganization()
  const { data: session } = authClient.useSession()
  const offline = useOfflineOperator()
  const leaving = useSignOut(storeId, hasOpenSale)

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
            disabled={leaving.busy}
            onSelect={() => void leaving.request()}
          >
            <LogOut className="size-4" />
            {t('store.signOut')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <SignOutDialog flow={leaving} hasOpenSale={hasOpenSale} />
    </>
  )
}
