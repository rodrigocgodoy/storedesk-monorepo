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
import { useTranslation } from 'react-i18next'

/** Active store (Better Auth organization), store switch and sign out. */
export function StoreMenu({ locked }: { locked: boolean }) {
  const { t } = useTranslation('pos')
  const router = useRouter()
  const queryClient = useQueryClient()
  const { data: stores } = authClient.useListOrganizations()
  const { data: active } = authClient.useActiveOrganization()
  const { data: session } = authClient.useSession()

  async function signOut() {
    await authClient.signOut()
    queryClient.clear()
    router.navigate({ to: '/login' })
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex min-h-10 items-center gap-2 rounded-md px-1.5 text-left text-xs leading-snug hover:bg-card max-[1180px]:max-w-32">
        <span className="min-w-0 flex-1">
          <strong className="block truncate font-medium text-sm">
            {active?.name}
          </strong>
          <span className="block truncate text-muted-foreground">
            {session?.user.name}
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
        <DropdownMenuItem onSelect={signOut}>
          <LogOut className="size-4" />
          {t('store.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
