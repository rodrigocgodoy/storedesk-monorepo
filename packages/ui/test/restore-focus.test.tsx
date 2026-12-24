import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '../src/components/dialog'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from '../src/components/sheet'

/**
 * A dialog opened from state has no Radix trigger. When it closes, focus must
 * go back to what was focused when it opened, or a keyboard user loses their
 * place on the page.
 */

function FromState({ withHandler = false }: { withHandler?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Abrir
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          onCloseAutoFocus={
            withHandler ? event => event.preventDefault() : undefined
          }
        >
          <DialogTitle>Título</DialogTitle>
          <DialogDescription>Texto</DialogDescription>
          <button type="button" onClick={() => setOpen(false)}>
            Fechar aqui
          </button>
        </DialogContent>
      </Dialog>
    </>
  )
}

describe('focus after a dialog closes', () => {
  it('returns to the button that opened a dialog without a trigger', async () => {
    const user = userEvent.setup()
    render(<FromState />)
    const opener = screen.getByRole('button', { name: 'Abrir' })
    await user.click(opener)
    await screen.findByRole('dialog')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(opener).toHaveFocus())
  })

  it('returns there after closing with a button inside', async () => {
    const user = userEvent.setup()
    render(<FromState />)
    const opener = screen.getByRole('button', { name: 'Abrir' })
    await user.click(opener)
    await user.click(await screen.findByRole('button', { name: 'Fechar aqui' }))
    await waitFor(() => expect(opener).toHaveFocus())
  })

  it('returns to a text field the dialog was opened from (Enter in a field)', async () => {
    function FromField() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <input
            aria-label="Quantidade"
            onKeyDown={event => event.key === 'Enter' && setOpen(true)}
          />
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent>
              <DialogTitle>Título</DialogTitle>
              <DialogDescription>Texto</DialogDescription>
            </DialogContent>
          </Dialog>
        </>
      )
    }
    const user = userEvent.setup()
    render(<FromField />)
    const field = screen.getByLabelText('Quantidade')
    field.focus()
    fireEvent.keyDown(field, { key: 'Enter' })
    await screen.findByRole('dialog')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(field).toHaveFocus())
  })

  it('still returns to the trigger when there is one', async () => {
    const user = userEvent.setup()
    render(
      <Dialog>
        <DialogTrigger>Com gatilho</DialogTrigger>
        <DialogContent>
          <DialogTitle>Título</DialogTitle>
          <DialogDescription>Texto</DialogDescription>
        </DialogContent>
      </Dialog>,
    )
    const trigger = screen.getByRole('button', { name: 'Com gatilho' })
    await user.click(trigger)
    await screen.findByRole('dialog')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(trigger).toHaveFocus())
  })

  it('leaves focus to the dialog own handler when it takes over', async () => {
    const user = userEvent.setup()
    render(<FromState withHandler />)
    const opener = screen.getByRole('button', { name: 'Abrir' })
    await user.click(opener)
    await screen.findByRole('dialog')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 50))
    })
    expect(opener).not.toHaveFocus()
  })

  it('works for a sheet opened from state too', async () => {
    function SheetFromState() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Abrir folha
          </button>
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetContent>
              <SheetTitle>Título</SheetTitle>
              <SheetDescription>Texto</SheetDescription>
            </SheetContent>
          </Sheet>
        </>
      )
    }
    const user = userEvent.setup()
    render(<SheetFromState />)
    const opener = screen.getByRole('button', { name: 'Abrir folha' })
    await user.click(opener)
    await screen.findByRole('dialog')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(opener).toHaveFocus())
  })
})
