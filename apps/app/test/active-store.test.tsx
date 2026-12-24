import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { render } from './helpers/render'

// `useActiveOrganization` is absent on purpose: it would download the member
// and invitation lists (get-full-organization), which a cashier must not get.
vi.mock('@repo/utils/auth-client', () => ({
  authClient: {
    useSession: () => ({
      data: { session: { activeOrganizationId: 's2' } },
      isPending: false,
    }),
    useListOrganizations: () => ({
      data: [
        { id: 's1', name: 'Loja Centro' },
        { id: 's2', name: 'Trama Moda' },
      ],
      isPending: false,
    }),
    organization: { setActive: vi.fn() },
  },
}))
vi.mock('@tanstack/react-router', async () =>
  (await import('./helpers/router')).routerMock(),
)
vi.mock('@/stores/modals/open-modals', () => ({
  openCreateOrganization: vi.fn(),
}))

const { OrgSwitcher } = await import('@/components/org-switcher')

describe('active store', () => {
  it('shows the active store name without loading the full organization', async () => {
    await render(<OrgSwitcher />)
    expect(screen.getByRole('button', { name: /Trama Moda/ })).toBeVisible()
  })
})
