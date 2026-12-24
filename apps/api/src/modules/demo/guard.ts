import type { FastifyInstance } from 'fastify'
import { DomainError } from '@/utils/domain-error.js'
import { env } from '@/utils/environment.js'

/**
 * The single switch for the public demo. Every demo-only behaviour (the blocked
 * actions, the upload and volume limits, the missing e-mails) reads it, and so
 * should anything else that must behave differently on the shared demo server
 * (the AI features, for one). It reads the environment on each call.
 */
export function isDemoMode(): boolean {
  return env.DEMO_MODE
}

/** Body code of every refusal made by the demo guard. */
export const DEMO_ACTION_DISABLED = 'demo_action_disabled'

/** 403 `demo_action_disabled`: "turned off in the demo". */
export function demoActionDisabled(): DomainError {
  return new DomainError(403, 'demo:actionDisabled', {
    code: DEMO_ACTION_DISABLED,
  })
}

/** Throws `demoActionDisabled()` when demo mode is on, does nothing otherwise. */
export function assertNotDemo(): void {
  if (isDemoMode()) throw demoActionDisabled()
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Better Auth endpoints (under `/auth`) that stay open for POST in demo mode:
 * signing in and out, reading the session, and choosing the active store.
 * Everything else that changes something is closed, so a new Better Auth
 * endpoint is closed by default instead of open by default.
 */
const AUTH_OPEN_POST = new Set([
  '/auth/sign-in/email',
  '/auth/sign-out',
  '/auth/get-session',
  '/auth/organization/set-active',
  '/auth/organization/set-active-team',
  '/auth/organization/check-slug',
  '/auth/organization/get-full-organization',
  '/auth/organization/accept-invitation',
  '/auth/organization/reject-invitation',
  '/auth/organization/has-permission',
])

/** Better Auth GET endpoints that act (send e-mail, delete, link). */
const AUTH_CLOSED_GET = [
  /^\/auth\/reset-password(\/|$)/,
  /^\/auth\/verify-email$/,
  /^\/auth\/delete-user(\/|$)/,
  /^\/auth\/email-otp(\/|$)/,
  /^\/auth\/admin(\/|$)/,
  /^\/auth\/(link-social|callback)(\/|$)/,
]

/** Own routes closed in demo mode: method + path. */
const OWN_CLOSED = [
  // The demo manager PIN is seeded and public (`GET /demo/config`).
  { method: 'PUT', path: /^\/approval-pin$/ },
  // The avatar is saved on the account, and accounts cannot change.
  { method: 'POST', path: /^\/uploads\/avatar$/ },
]

function normalize(url: string): string {
  const raw = url.split('?')[0] ?? ''
  let path = raw
  try {
    path = decodeURIComponent(raw)
  } catch {
    // keep the raw path
  }
  path = path.replace(/\/{2,}/g, '/').toLowerCase()
  return path.length > 1 ? path.replace(/\/+$/, '') : path
}

/**
 * `true` when a request must be refused in demo mode. Pure: no environment.
 *
 * - Better Auth: any non-read call is closed unless listed in `AUTH_OPEN_POST`.
 *   That covers password, e-mail and name changes, deleting the account,
 *   ending sessions, inviting, removing or changing members, renaming or
 *   deleting the store, and every route that sends e-mail (invitation, password
 *   reset, verification, one-time codes).
 * - Own routes: see `OWN_CLOSED`.
 */
export function isDemoBlocked(method: string, url: string): boolean {
  const verb = method.toUpperCase()
  const path = normalize(url)

  if (path === '/auth' || path.startsWith('/auth/')) {
    if (SAFE_METHODS.has(verb)) {
      return AUTH_CLOSED_GET.some(re => re.test(path))
    }
    return !(verb === 'POST' && AUTH_OPEN_POST.has(path))
  }
  return OWN_CLOSED.some(rule => rule.method === verb && rule.path.test(path))
}

/**
 * Closes the actions above with 403 `demo_action_disabled` while demo mode is
 * on. Registered once; with demo mode off the hook returns at once.
 */
export function registerDemoGuard(app: FastifyInstance): void {
  app.addHook('onRequest', async request => {
    if (!isDemoMode()) return
    if (isDemoBlocked(request.method, request.url)) throw demoActionDisabled()
  })
}
