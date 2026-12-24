import { getDemoConfig } from '@repo/api-client/hooks'
import { useQuery } from '@tanstack/react-query'
import { useConnected } from '@/hooks/use-online-status'

export interface DemoConfig {
  accounts: {
    role: 'owner' | 'manager' | 'cashier'
    email: string
    password: string
  }[]
  managerPin: string | null
}

/**
 * The demo setup, or `null` when the demo is off, the call failed or the
 * register has no connection: then the screens stay exactly as they were.
 */
export function useDemoConfig(): DemoConfig | null {
  const connected = useConnected()
  const query = useQuery({
    queryKey: ['demo-config'],
    queryFn: async () => (await getDemoConfig()).data,
    enabled: connected,
    retry: false,
    staleTime: 5 * 60_000,
  })
  const data = query.data
  if (!connected || !data?.enabled) return null
  return { accounts: data.accounts, managerPin: data.managerPin }
}
