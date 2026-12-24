import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { UserMenu } from '@/components/shell/user-menu'
import { render } from './helpers/render'
import { navigation } from './helpers/router'

vi.mock('@tanstack/react-router', async () =>
  (await import('./helpers/router')).routerMock(),
)

const signOut = vi.fn()
const member = vi.hoisted(() => ({ role: 'owner' }))
vi.mock('@repo/utils/auth-client', () => ({
  authClient: {
    useSession: () => ({
      data: { user: { name: 'Ana Tester', email: 'ana@test.dev' } },
    }),
    useActiveMember: () => ({ data: member, isPending: false }),
    signOut: () => signOut(),
  },
}))

const resetAnalytics = vi.fn()
vi.mock('@/analytics', () => ({ resetAnalytics: () => resetAnalytics() }))

async function openMenu() {
  const user = userEvent.setup()
  await render(<UserMenu />)
  await user.click(screen.getByRole('button', { name: 'Sua conta' }))
  return user
}

describe('UserMenu', () => {
  it('signs out, clears analytics and goes back to the login', async () => {
    const user = await openMenu()

    await user.click(screen.getByRole('menuitem', { name: 'Sair' }))

    await waitFor(() =>
      expect(navigation.navigate).toHaveBeenCalledWith({ to: '/login' }),
    )
    expect(signOut).toHaveBeenCalledOnce()
    expect(resetAnalytics).toHaveBeenCalledOnce()
  })

  it('shows owner pages to the owner only', async () => {
    member.role = 'cashier'
    await openMenu()

    expect(screen.getAllByRole('menuitem')).toHaveLength(2)
  })
})
