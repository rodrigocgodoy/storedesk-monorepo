import './styles/global.css'
import './i18n'

import NiceModal from '@ebay/nice-modal-react'
import { setupApiClient } from '@repo/api-client/setup'
import { Toaster } from '@repo/ui/components/sonner'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRouter, RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import ReactDOM from 'react-dom/client'
import { CloseLabel } from './components/shared/close-label'
import './stores/modals/register-modals'
import { NotFound } from './components/shared/not-found'
import { OpeningScreen } from './components/shared/opening-screen'
import { RouteError } from './components/shared/route-error'
import { showDemoRefusals } from './lib/demo-refusals'
import { watchReachability } from './lib/reachability'
import { registerServiceWorker } from './lib/service-worker'
import { watchUnauthorized } from './lib/session-ended'
import { applyTimeouts } from './lib/timeouts'
import { routeTree } from './routeTree.gen'

setupApiClient()
watchReachability()
watchUnauthorized()
showDemoRefusals()
applyTimeouts()
// Built app only: `pnpm dev` never serves from a stale cache.
if (__IS_BUILD__) registerServiceWorker()

const queryClient = new QueryClient({
  // 'always': with the network off, requests must run and fail so the saved
  // copies take over. The default would leave them paused forever.
  defaultOptions: {
    queries: { refetchOnWindowFocus: false, networkMode: 'always' },
    mutations: { networkMode: 'always' },
  },
})

const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultErrorComponent: RouteError,
  // Never a blank page while the guards wait for the server.
  defaultPendingComponent: OpeningScreen,
  defaultPendingMs: 0,
  defaultNotFoundComponent: NotFound,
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
      <CloseLabel>
        <NiceModal.Provider>
          <RouterProvider router={router} />
          <Toaster position="top-center" />
        </NiceModal.Provider>
      </CloseLabel>
    </QueryClientProvider>
  </StrictMode>,
)
