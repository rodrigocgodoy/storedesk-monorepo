import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OtherOperatorsNotice } from '@/components/shared/other-operators'
import { SignOutDialog } from '@/components/shared/sign-out-dialog'
import { useSignOut } from '@/hooks/use-sign-out'
import {
  enqueueSale,
  listOutbox,
  listWholeOutbox,
  type OutboxEntry,
  removeFromOutbox,
} from '@/lib/outbox'
import { resetSyncBackoff, syncOutbox } from '@/lib/sync-outbox'
import { render } from './helpers/render'

const api = vi.hoisted(() => ({ createSale: vi.fn() }))
vi.mock('@repo/api-client/hooks', () => api)
const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  useSession: vi.fn(),
  signOut: vi.fn(),
  $store: { notify: vi.fn() },
}))
vi.mock('@repo/utils/auth-client', () => ({ authClient: auth }))
vi.mock('@tanstack/react-router', () => ({
  useRouter: () => ({ navigate: vi.fn() }),
}))

const entry = (id: string, operator: string): OutboxEntry => ({
  id,
  storeId: 'st',
  body: { clientRequestId: id, code: id, items: [] } as never,
  totalCents: 1000,
  changeCents: 0,
  createdAt: `2026-12-24T10:00:0${id.at(-1)}Z`,
  operator: { id: operator, name: operator === 'ana' ? 'Ana' : 'Bia' },
  state: 'pending',
})

const signedIn = (id: string) => {
  const session = { data: { user: { id } }, error: null }
  auth.getSession.mockResolvedValue(session)
  auth.useSession.mockReturnValue(session)
}

beforeEach(async () => {
  vi.resetAllMocks()
  resetSyncBackoff()
  for (const item of await listWholeOutbox()) await removeFromOutbox(item.id)
  api.createSale.mockResolvedValue({
    status: 201,
    data: { id: 's', code: 'c', hasStockConflict: false },
  })
})

describe('queued sales and their operator', () => {
  it('sends only the sales of who is signed in', async () => {
    await enqueueSale(entry('sale-1', 'ana'))
    await enqueueSale(entry('sale-2', 'bia'))
    signedIn('bia')

    const result = await syncOutbox('st')

    expect(result.sent).toBe(1)
    expect(api.createSale).toHaveBeenCalledTimes(1)
    expect((await listOutbox('st')).map(item => item.id)).toEqual(['sale-1'])
  })

  it('tells another operator how many wait and whose they are', async () => {
    await enqueueSale(entry('sale-1', 'ana'))
    await enqueueSale(entry('sale-2', 'ana'))
    signedIn('bia')

    await render(<OtherOperatorsNotice storeId="st" />)

    expect(await screen.findByRole('status')).toHaveTextContent(
      '2 vendas esperam Ana entrar para serem enviadas.',
    )
  })
})

function Leave() {
  const flow = useSignOut('st')
  return (
    <>
      <button type="button" onClick={() => void flow.request()}>
        Sair
      </button>
      <SignOutDialog flow={flow} />
    </>
  )
}

describe('signing out with queued sales', () => {
  it('tries to send first, then warns with what is left', async () => {
    await enqueueSale(entry('sale-1', 'ana'))
    await enqueueSale(entry('sale-2', 'bia'))
    signedIn('bia')
    await render(<Leave />)

    await userEvent.click(screen.getByRole('button', { name: 'Sair' }))

    expect(
      await screen.findByText('Sair com 1 venda na fila?'),
    ).toBeInTheDocument()
    expect(api.createSale).toHaveBeenCalledTimes(1)
    expect(auth.signOut).not.toHaveBeenCalled()
  })

  it('leaves at once when everything was sent', async () => {
    await enqueueSale(entry('sale-1', 'ana'))
    signedIn('ana')
    auth.signOut.mockResolvedValue({ error: null })
    await render(<Leave />)

    await userEvent.click(screen.getByRole('button', { name: 'Sair' }))

    await waitFor(() => expect(auth.signOut).toHaveBeenCalled())
    expect(await listOutbox('st')).toHaveLength(0)
  })
})
