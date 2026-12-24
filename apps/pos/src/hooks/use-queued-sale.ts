import { useEffect, useState } from 'react'
import {
  getOutboxEntry,
  loadSentSale,
  type OutboxEntry,
  onOutboxChange,
  type SentSale,
} from '@/lib/outbox'
import { getSentSale, onSaleSent } from '@/lib/sync-outbox'

export type QueuedSale =
  /** Still on this device, waiting for the network (or being sent now). */
  | { status: 'waiting'; entry: OutboxEntry | null }
  /** The server refused it for good: it was not recorded. */
  | { status: 'refused'; entry: OutboxEntry }
  /** The server has it, whichever tab sent it and whenever it was sent. */
  | { status: 'sent'; sent: SentSale }
  /** Not in the queue and no record of it being sent (e.g. discarded). */
  | { status: 'unknown' }

/**
 * Follows a sale made offline until the server has it. It reads the queue (and
 * the saved answers), not just what this tab sent, so it also works when
 * another tab sent the sale or the page was reloaded in between. Until the
 * first read it reports `waiting`, the state the sale was just created in.
 */
export function useQueuedSale(requestId: string, enabled: boolean): QueuedSale {
  const [state, setState] = useState<QueuedSale>({
    status: 'waiting',
    entry: null,
  })

  useEffect(() => {
    if (!enabled) return
    let live = true
    async function read() {
      const known = getSentSale(requestId)
      if (known) return live && setState({ status: 'sent', sent: known })
      const entry = await getOutboxEntry(requestId)
      if (!live) return
      if (entry) {
        setState(
          entry.state === 'problem'
            ? { status: 'refused', entry }
            : { status: 'waiting', entry },
        )
        return
      }
      const sent = await loadSentSale(requestId)
      if (live) {
        setState(sent ? { status: 'sent', sent } : { status: 'unknown' })
      }
    }
    void read()
    const stopQueue = onOutboxChange(() => void read())
    // This tab sent it: no need to wait for the saved copy to be read back.
    const stopSent = onSaleSent(() => {
      const known = getSentSale(requestId)
      if (known) setState({ status: 'sent', sent: known })
    })
    return () => {
      live = false
      stopQueue()
      stopSent()
    }
  }, [requestId, enabled])

  return state
}
