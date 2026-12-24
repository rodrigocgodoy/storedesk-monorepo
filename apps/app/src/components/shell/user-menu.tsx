import { locales } from '@repo/i18n'
import { Button } from '@repo/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import { authClient } from '@repo/utils/auth-client'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useRouter } from '@tanstack/react-router'
import { CircleUserRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { resetAnalytics } from '@/analytics'
import { INHERITED_PAGES } from '@/lib/config'
import { useStoreRole } from '@/lib/use-store-role'

/** Account, language and sign out: reachable from every screen. */
export function UserMenu() {
  const { t, i18n } = useTranslation([
    'backoffice',
    'common',
    'payment',
    'subscription',
    'audit',
    'apiKeys',
    'account',
  ])
  const router = useRouter()
  const queryClient = useQueryClient()
  const { data: session } = authClient.useSession()
  const { isOwner } = useStoreRole()

  async function signOut() {
    resetAnalytics()
    await authClient.signOut()
    queryClient.clear()
    await router.navigate({ to: '/login' })
  }

  const links = [
    { to: '/account' as const, label: t('account:nav') },
    ...(isOwner
      ? [
          { to: '/audit' as const, label: t('audit:nav') },
          { to: '/api-keys' as const, label: t('apiKeys:nav') },
        ]
      : []),
    ...(INHERITED_PAGES
      ? [
          { to: '/subscription' as const, label: t('subscription:title') },
          { to: '/billing' as const, label: t('payment:title') },
        ]
      : []),
  ]

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" aria-label={t('userMenu')}>
          <CircleUserRound className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        <DropdownMenuLabel>
          {session?.user.name}
          <span className="block font-normal text-muted-foreground text-xs">
            {session?.user.email}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {links.map(link => (
          <DropdownMenuItem key={link.to} asChild>
            <Link to={link.to}>{link.label}</Link>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="font-normal text-muted-foreground text-xs">
          {t('common:language')}
        </DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={i18n.resolvedLanguage}
          onValueChange={language => i18n.changeLanguage(language)}
        >
          {locales.map(locale => (
            <DropdownMenuRadioItem key={locale} value={locale}>
              {t(`common:languages.${locale}`)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={signOut}>
          {t('common:signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
