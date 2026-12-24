import { useSyncExternalStore } from 'react'
import { useApiReachable } from '@/lib/reachability'

function subscribe(onChange: () => void) {
  window.addEventListener('online', onChange)
  window.addEventListener('offline', onChange)
  return () => {
    window.removeEventListener('online', onChange)
    window.removeEventListener('offline', onChange)
  }
}

/** Browser connectivity only: it does not prove the API is reachable. */
export function useOnlineStatus(): boolean {
  return useSyncExternalStore(subscribe, () => navigator.onLine)
}

/** The browser is online and the API answered its last request. */
export function useConnected(): boolean {
  const browserOnline = useOnlineStatus()
  const reachable = useApiReachable()
  return browserOnline && reachable
}
