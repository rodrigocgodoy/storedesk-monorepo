import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ReviewForm } from '@/components/sales/review-form'
import { render } from './helpers/render'

const review = vi.fn()
vi.mock('@repo/api-client/hooks', () => ({
  useReviewSale: () => ({ mutateAsync: review, isPending: false }),
}))

const toast = vi.hoisted(() => ({
  success: vi.fn(),
  info: vi.fn(),
  error: vi.fn(),
}))
vi.mock('sonner', () => ({ toast }))

const refused = (status: number, code: string) => ({
  response: { status, data: { code } },
})

async function send(note?: string) {
  const user = userEvent.setup()
  const onDone = vi.fn()
  await render(<ReviewForm saleId="sale-1" onDone={onDone} />)
  if (note) await user.type(screen.getByLabelText('Nota (opcional)'), note)
  await user.click(
    screen.getByRole('button', { name: 'Marcar como conferida' }),
  )
  return onDone
}

describe('ReviewForm', () => {
  beforeEach(() => vi.clearAllMocks())

  it('sends the note and reports it done', async () => {
    review.mockResolvedValue({})

    const onDone = await send('  preço combinado  ')

    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(review).toHaveBeenCalledWith({
      saleId: 'sale-1',
      data: { note: 'preço combinado' },
    })
  })

  it.each([
    [409, 'sale_already_reviewed', 'Outra pessoa já conferiu esta venda.'],
    [422, 'sale_nothing_to_review', 'Esta venda não tem nada para conferir.'],
  ])('explains a %i and closes', async (status, code, message) => {
    review.mockRejectedValue(refused(status, code))

    const onDone = await send()

    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(toast.info).toHaveBeenCalledWith(message)
  })

  it('stays open when the server fails', async () => {
    review.mockRejectedValue(refused(500, 'internal'))

    const onDone = await send()

    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(onDone).not.toHaveBeenCalled()
  })
})
