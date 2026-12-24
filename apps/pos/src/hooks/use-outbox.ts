import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import {
  listOutbox,
  listWholeOutbox,
  type OutboxEntry,
  onOutboxChange,
} from '@/lib/outbox'
import { syncOutbox } from '@/lib/sync-outbox'
import { useOnlineStatus } from './use-online-status'

const RETRY_MS = 15_000

/**
 * The offline queue of a store, kept in sync with the server: it replays when
 * the browser comes back online and again every few seconds while anything is
 * left, so a flaky connection heals by itself.
 */
export function useOutboxEntries(storeId: string) {
  const [entries, setEntries] = useState<OutboxEntry[]>([])

  const refresh = useCallback(async () => {
    setEntries(await listOutbox(storeId))
  }, [storeId])

  useEffect(() => {
    void refresh()
    return onOutboxChange(() => void refresh())
  }, [refresh])

  return {
    entries,
    pending: entries.filter(entry => entry.state === 'pending'),
    problems: entries.filter(entry => entry.state === 'problem'),
    count: entries.length,
  }
}

/** Mount once per screen: it owns the replay loop. */
export function useOutbox(storeId: string) {
  const { t } = useTranslation('pos')
  const online = useOnlineStatus()
  const client = useQueryClient()
  const queue = useOutboxEntries(storeId)

  const sync = useCallback(async () => {
    const result = await syncOutbox(storeId)
    if (result.sent + result.conflicts + result.problems === 0) return
    void client.invalidateQueries({ queryKey: ['pos'] })
    if (result.sent + result.conflicts > 0) {
      toast.success(
        t('outbox.synced', { count: result.sent + result.conflicts }),
      )
    }
    if (result.conflicts > 0) {
      toast.warning(t('outbox.conflicts', { count: result.conflicts }))
    }
    if (result.problems > 0) {
      toast.error(t('outbox.problems', { count: result.problems }))
    }
  }, [storeId, client, t])

  const pendingCount = queue.pending.length
  useEffect(() => {
    if (!online || pendingCount === 0) return
    void sync()
    const timer = setInterval(() => void sync(), RETRY_MS)
    return () => clearInterval(timer)
  }, [online, pendingCount, sync])

  return { ...queue, sync }
}

/** How many sales on this device still wait for the server (any store). */
export function useOutboxCount() {
  const [count, setCount] = useState(0)
  useEffect(() => {
    const read = () =>
      void listWholeOutbox().then(items => setCount(items.length))
    read()
    return onOutboxChange(read)
  }, [])
  return count
}
