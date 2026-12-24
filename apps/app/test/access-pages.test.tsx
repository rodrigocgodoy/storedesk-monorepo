import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from './helpers/render'

vi.mock('@tanstack/react-router', async () => ({
  ...(await import('./helpers/router')).routerMock(),
  useRouter: () => ({ invalidate: invalidate }),
}))

const invalidate = vi.fn()
const role = vi.hoisted(() => ({
  value: { isOwner: false, canManage: false, isPending: false },
}))
vi.mock('@/lib/use-store-role', () => ({ useStoreRole: () => role.value }))

const { RoleGate, InheritedPage } = await import('@/components/role-gate')
const { RouteError } = await import('@/components/route-error')
const { NotFound } = await import('@/components/not-found')

describe('RoleGate', () => {
  beforeEach(() => {
    role.value = { isOwner: false, canManage: false, isPending: false }
  })

  it('shows the page to the owner', async () => {
    role.value = { isOwner: true, canManage: true, isPending: false }
    await render(
      <RoleGate allow="owner">
        <p>team page</p>
      </RoleGate>,
    )
    expect(screen.getByText('team page')).toBeInTheDocument()
  })

  it('says why an owner-only page is closed to a manager', async () => {
    role.value = { isOwner: false, canManage: true, isPending: false }
    await render(
      <RoleGate allow="owner">
        <p>team page</p>
      </RoleGate>,
    )
    expect(screen.queryByText('team page')).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Sem permissão')
    expect(screen.getByRole('alert')).toHaveTextContent(/Só o dono da loja/)
    expect(screen.getByRole('link', { name: 'Voltar ao painel' })).toBeVisible()
  })

  it('lets a manager into a manager page and closes it to the cashier', async () => {
    role.value = { isOwner: false, canManage: true, isPending: false }
    const { unmount } = await render(
      <RoleGate allow="manager">
        <p>suppliers</p>
      </RoleGate>,
    )
    expect(screen.getByText('suppliers')).toBeInTheDocument()
    unmount()

    role.value = { isOwner: false, canManage: false, isPending: false }
    await render(
      <RoleGate allow="manager">
        <p>suppliers</p>
      </RoleGate>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Só o dono e o gerente')
  })

  it('does not flash the message while the role is loading', async () => {
    role.value = { isOwner: false, canManage: false, isPending: true }
    await render(
      <RoleGate allow="owner">
        <p>team page</p>
      </RoleGate>,
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText('team page')).not.toBeInTheDocument()
  })

  it('closes inherited pages for everyone', async () => {
    role.value = { isOwner: true, canManage: true, isPending: false }
    await render(
      <InheritedPage>
        <p>billing</p>
      </InheritedPage>,
    )
    expect(screen.queryByText('billing')).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(/não faz parte/)
  })
})

describe('error and not found pages', () => {
  it('the error page is in Portuguese and retries', async () => {
    const reset = vi.fn()
    await render(
      <RouteError
        error={new Error('Failed to fetch')}
        info={undefined}
        reset={reset}
      />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Não foi possível carregar esta tela',
    )
    expect(screen.queryByText(/Failed to fetch/)).not.toBeInTheDocument()
    await userEvent.click(
      screen.getByRole('button', { name: 'Tentar de novo' }),
    )
    expect(reset).toHaveBeenCalled()
    expect(invalidate).toHaveBeenCalled()
  })

  it('the not found page offers the way back', async () => {
    await render(<NotFound />)
    expect(
      screen.getByRole('heading', { name: 'Página não encontrada' }),
    ).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'Voltar ao painel' }),
    ).toHaveAttribute('href', '/dashboard')
  })
})
