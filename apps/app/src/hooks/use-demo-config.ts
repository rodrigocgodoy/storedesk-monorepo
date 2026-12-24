import { useGetDemoConfig } from '@repo/api-client/hooks'

export interface DemoConfig {
  accounts: {
    role: 'owner' | 'manager' | 'cashier'
    email: string
    password: string
  }[]
  managerPin: string | null
}

/**
 * The demo setup, or `null` when the demo is off or the call failed: then the
 * screens stay exactly as they were.
 */
export function useDemoConfig(): DemoConfig | null {
  const query = useGetDemoConfig({
    query: { retry: false, staleTime: 5 * 60_000 },
  })
  const data = query.data?.data
  if (!data?.enabled) return null
  return { accounts: data.accounts, managerPin: data.managerPin }
}

/** True in the public demo store, where some actions are closed. */
export function useDemoMode() {
  return useDemoConfig() !== null
}
