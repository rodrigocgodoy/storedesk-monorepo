import { useListStockLevels } from '@repo/api-client/hooks'
import { cn } from '@repo/ui/lib/utils'
import { authClient } from '@repo/utils/auth-client'
import { Link } from '@tanstack/react-router'
import {
  Boxes,
  ExternalLink,
  LayoutDashboard,
  type LucideIcon,
  Monitor,
  Receipt,
  Search,
  Shirt,
  Sparkles,
  Truck,
  UserCog,
  Users,
  Wallet,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { NotificationBell } from '@/components/notification-bell'
import { OrgSwitcher } from '@/components/org-switcher'
import { UserMenu } from '@/components/shell/user-menu'
import { POS_URL } from '@/lib/config'
import { useStoreRole } from '@/lib/use-store-role'

/*
 * Below 1180px the sidebar becomes an icon rail, so tables keep their width on
 * small laptops and tablets (1024x768).
 */
const ITEM =
  'flex h-9 items-center gap-2.5 rounded-sm px-2.5 font-medium text-sm max-[1180px]:justify-center max-[1180px]:px-0'
const LABEL = 'truncate max-[1180px]:sr-only'

type NavTo =
  | '/'
  | '/sales'
  | '/registers'
  | '/finance'
  | '/products'
  | '/stock'
  | '/suppliers'
  | '/organization'
  | '/ai'

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <p className="px-2.5 pb-1 font-semibold text-2xs text-muted-foreground uppercase tracking-[0.09em] max-[1180px]:sr-only">
        {label}
      </p>
      {children}
    </div>
  )
}

function NavLink({
  to,
  icon: Icon,
  label,
  badge,
}: {
  to: NavTo
  icon: LucideIcon
  label: string
  badge?: number
}) {
  return (
    <Link
      to={to}
      title={label}
      activeOptions={{ exact: to === '/', includeSearch: false }}
      className={cn(
        ITEM,
        'press text-muted-foreground hover:bg-secondary hover:text-foreground data-[status=active]:bg-secondary data-[status=active]:text-foreground',
      )}
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      <span className={LABEL}>{label}</span>
      {!!badge && (
        <span className="ml-auto rounded-full bg-warning/13 px-1.5 text-2xs text-warning max-[1180px]:sr-only">
          {badge}
        </span>
      )}
    </Link>
  )
}

/** A screen that does not exist yet: visible, clearly not clickable. */
function Coming({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  const { t } = useTranslation('backoffice')
  return (
    <span
      aria-disabled
      title={`${label} (${t('nav.coming')})`}
      className={cn(ITEM, 'cursor-default text-muted-foreground/60')}
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      <span className={LABEL}>{label}</span>
      <span className="ml-auto whitespace-nowrap text-2xs max-[1180px]:sr-only">
        {t('nav.coming')}
      </span>
    </span>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useTranslation('backoffice')
  const { data: session } = authClient.useSession()
  const { role, canManage, isOwner } = useStoreRole()
  const lowStock = useListStockLevels(
    { lowStock: 'true', pageSize: 1 },
    { query: { enabled: !!role } },
  )

  const bottom: { to: NavTo; icon: LucideIcon; label: string }[] = [
    { to: '/', icon: LayoutDashboard, label: t('nav.dashboard') },
    ...(canManage
      ? [
          { to: '/sales' as const, icon: Receipt, label: t('nav.sales') },
          {
            to: '/registers' as const,
            icon: Monitor,
            label: t('nav.registers'),
          },
        ]
      : []),
    { to: '/products', icon: Shirt, label: t('nav.products') },
    { to: '/stock', icon: Boxes, label: t('nav.stock') },
    ...(canManage
      ? [
          { to: '/suppliers' as const, icon: Truck, label: t('nav.suppliers') },
          { to: '/finance' as const, icon: Wallet, label: t('nav.finance') },
        ]
      : []),
    ...(isOwner
      ? [{ to: '/organization' as const, icon: UserCog, label: t('nav.team') }]
      : []),
    ...(canManage
      ? [{ to: '/ai' as const, icon: Sparkles, label: t('nav.assistant') }]
      : []),
  ]

  return (
    <div className="flex min-h-screen w-full">
      <aside className="sticky top-0 flex h-screen w-[232px] shrink-0 flex-col gap-5 overflow-y-auto border-border border-r p-3 max-[640px]:hidden max-[1180px]:w-[68px]">
        <p className="flex items-center gap-2 px-1.5 font-[650] text-md max-[1180px]:justify-center max-[1180px]:px-0">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-sm bg-primary text-primary-foreground">
            S
          </span>
          <span className="max-[1180px]:sr-only">Storedesk</span>
        </p>

        <div className="flex flex-col gap-1">
          <OrgSwitcher
            rail
            className="w-full justify-between max-[1180px]:justify-center max-[1180px]:px-0"
          />
          <p className="truncate px-1 text-muted-foreground text-xs max-[1180px]:sr-only">
            {session?.user.name}
            {role && ` · ${t(`roles.${role}`)}`}
          </p>
        </div>

        <nav aria-label={t('nav.label')} className="flex flex-col gap-4">
          <Group label={t('nav.store')}>
            <NavLink to="/" icon={LayoutDashboard} label={t('nav.dashboard')} />
            {canManage && (
              <>
                <NavLink to="/sales" icon={Receipt} label={t('nav.sales')} />
                <NavLink
                  to="/registers"
                  icon={Monitor}
                  label={t('nav.registers')}
                />
              </>
            )}
            <a
              href={POS_URL}
              target="_blank"
              rel="noreferrer"
              title={t('nav.openRegister')}
              className={cn(
                ITEM,
                'press text-muted-foreground hover:bg-secondary hover:text-foreground',
              )}
            >
              <ExternalLink aria-hidden className="size-4 shrink-0" />
              <span className={LABEL}>{t('nav.openRegister')}</span>
            </a>
          </Group>
          <Group label={t('nav.catalog')}>
            <NavLink to="/products" icon={Shirt} label={t('nav.products')} />
            <NavLink
              to="/stock"
              icon={Boxes}
              label={t('nav.stock')}
              badge={lowStock.data?.data.total}
            />
            {canManage && (
              <NavLink
                to="/suppliers"
                icon={Truck}
                label={t('nav.suppliers')}
              />
            )}
          </Group>
          {canManage && (
            <Group label={t('nav.management')}>
              {canManage && (
                <NavLink to="/finance" icon={Wallet} label={t('nav.finance')} />
              )}
              <NavLink to="/ai" icon={Sparkles} label={t('nav.assistant')} />
              <Coming icon={Users} label={t('nav.customers')} />
              {isOwner && (
                <NavLink
                  to="/organization"
                  icon={UserCog}
                  label={t('nav.team')}
                />
              )}
            </Group>
          )}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-16 shrink-0 items-center justify-between gap-3 border-border border-b px-4 sm:px-7">
          <div className="relative w-full min-w-0 max-w-md">
            <Search
              aria-hidden
              className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            {/* Visual only: the command bar is a later milestone. */}
            <input
              disabled
              aria-label={t('search.label')}
              placeholder={t('search.placeholder')}
              className="h-9 w-full min-w-0 cursor-default rounded-md border border-border bg-card pr-3 pl-9 text-sm placeholder:text-muted-foreground sm:pr-20"
            />
            <span className="absolute top-1/2 right-3 hidden -translate-y-1/2 text-2xs text-muted-foreground sm:inline">
              {t('nav.coming')}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <NotificationBell />
            <UserMenu />
            <a
              href={POS_URL}
              target="_blank"
              rel="noreferrer"
              aria-label={t('nav.openRegister')}
              className="press inline-flex h-[38px] shrink-0 items-center gap-2 rounded-full bg-secondary px-3 font-semibold text-sm sm:px-4"
            >
              <span className="hidden sm:inline">{t('nav.openRegister')}</span>
              <ExternalLink aria-hidden className="size-4" />
            </a>
          </div>
        </div>
        <main className="flex min-w-0 flex-1 flex-col max-[640px]:pb-16">
          {children}
        </main>
      </div>
      {/* On a phone the rail would eat a fifth of the width: the same links
          move to a bar at the bottom, where the thumb is. */}
      <nav
        aria-label={t('nav.label')}
        data-testid="bottom-nav"
        className="fixed inset-x-0 bottom-0 z-30 hidden h-14 items-center justify-between gap-0.5 overflow-x-auto border-border border-t bg-background px-1.5 max-[640px]:flex"
      >
        {bottom.map(({ to, icon: Icon, label }) => (
          <Link
            key={to}
            to={to}
            aria-label={label}
            title={label}
            activeOptions={{ exact: to === '/', includeSearch: false }}
            className="press flex size-10 shrink-0 items-center justify-center rounded-md text-muted-foreground data-[status=active]:bg-secondary data-[status=active]:text-foreground"
          >
            <Icon aria-hidden className="size-5" />
          </Link>
        ))}
      </nav>
    </div>
  )
}
