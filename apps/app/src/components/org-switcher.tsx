import { Button } from '@repo/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import { cn } from '@repo/ui/lib/utils'
import { authClient } from '@repo/utils/auth-client'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { ChevronsUpDown, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { openCreateOrganization } from '@/stores/modals/open-modals'

/**
 * Seletor de organização ativa: lista as orgs do usuário, troca a ativa e
 * permite criar uma nova. A org ativa fica na sessão (Better Auth) e define o
 * escopo de billing/membros.
 */
export function OrgSwitcher({
  className,
  rail = false,
}: {
  className?: string
  /** Collapses to the store initial when the sidebar is an icon rail. */
  rail?: boolean
}) {
  const { t } = useTranslation('organization')
  const router = useRouter()
  const queryClient = useQueryClient()
  const { data: orgs } = authClient.useListOrganizations()
  const { data: active } = authClient.useActiveOrganization()

  async function switchTo(organizationId: string) {
    await authClient.organization.setActive({ organizationId })
    // Query keys carry no store id: drop everything the previous store loaded.
    await queryClient.resetQueries()
    router.invalidate()
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className={cn('gap-2', className)}>
          <span className={cn('truncate', rail && 'max-[1180px]:sr-only')}>
            {active?.name ?? t('noOrg')}
          </span>
          {rail && (
            <span aria-hidden className="hidden max-[1180px]:inline">
              {active?.name.charAt(0)}
            </span>
          )}
          <ChevronsUpDown
            className={cn('size-3.5 opacity-60', rail && 'max-[1180px]:hidden')}
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-52">
        <DropdownMenuLabel>{t('label')}</DropdownMenuLabel>
        {orgs?.map(org => (
          <DropdownMenuItem
            key={org.id}
            onSelect={() => switchTo(org.id)}
            disabled={org.id === active?.id}
          >
            {org.name}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => openCreateOrganization()}>
          <Plus className="size-4" />
          {t('create')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
