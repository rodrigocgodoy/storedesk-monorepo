import i18n from 'i18next'
import { toast } from 'sonner'

const CHECK_MS = 60 * 60 * 1000

/**
 * A new version waits until the cashier asks for it: no silent swap in the
 * middle of a sale. Only the tab that asked reloads.
 */
export function promptUpdate(worker: Pick<ServiceWorker, 'postMessage'>) {
  toast.info(i18n.t('pos:update.available'), {
    id: 'sw-update',
    duration: Number.POSITIVE_INFINITY,
    closeButton: true,
    action: {
      label: i18n.t('pos:update.apply'),
      onClick: () => {
        navigator.serviceWorker.addEventListener(
          'controllerchange',
          () => window.location.reload(),
          { once: true },
        )
        worker.postMessage({ type: 'SKIP_WAITING' })
      },
    },
  })
}

export function watchRegistration(registration: ServiceWorkerRegistration) {
  // With no controller this is the first install, not an update.
  const offer = (worker: ServiceWorker) => {
    if (navigator.serviceWorker.controller) promptUpdate(worker)
  }
  if (registration.waiting) offer(registration.waiting)
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed') offer(worker)
    })
  })
}

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then(registration => {
        watchRegistration(registration)
        // A register stays open for days: look for new versions.
        setInterval(
          () => void registration.update().catch(() => undefined),
          CHECK_MS,
        )
      })
      .catch(() => undefined)
  })
}
