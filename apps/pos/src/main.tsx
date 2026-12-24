import './styles/global.css'
import './i18n'

import NiceModal from '@ebay/nice-modal-react'
import { setupApiClient } from '@repo/api-client/setup'
import { Toaster } from '@repo/ui/components/sonner'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRouter, RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import ReactDOM from 'react-dom/client'
import './stores/modals/register-modals'
import { RouteError } from './components/shared/route-error'
import { watchReachability } from './lib/reachability'
import { routeTree } from './routeTree.gen'

setupApiClient()
watchReachability()

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false } },
})

const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultErrorComponent: RouteError,
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

const rootElement = document.getElementById('root')

if (!rootElement) {
  throw new Error('Failed to find the root element')
}

ReactDOM.createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <NiceModal.Provider>
        <RouterProvider router={router} />
        <Toaster position="top-center" />
      </NiceModal.Provider>
    </QueryClientProvider>
  </StrictMode>,
)
