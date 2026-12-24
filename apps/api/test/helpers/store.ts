import { prisma } from '@repo/database'
import type { FastifyInstance } from 'fastify'
import { createOrg, createUser } from './db.js'

export type StoreRole = 'owner' | 'manager' | 'cashier'

export type TestMember = { userId: string; organizationId: string }

/** A store (Better Auth organization) with one member per role. */
export type TestStore = {
  organizationId: string
  owner: TestMember
  manager: TestMember
  cashier: TestMember
}

/** Creates a store with an owner, a manager and a cashier. */
export async function createStore(name = 'Store'): Promise<TestStore> {
  const ownerUser = await createUser()
  const org = await createOrg(ownerUser.id, name)
  const member = async (role: StoreRole): Promise<TestMember> => {
    const user = await createUser()
    await prisma.member.create({
      data: { userId: user.id, organizationId: org.id, role },
    })
    return { userId: user.id, organizationId: org.id }
  }
  return {
    organizationId: org.id,
    owner: { userId: ownerUser.id, organizationId: org.id },
    manager: await member('manager'),
    cashier: await member('cashier'),
  }
}

/**
 * Makes `getSession` read the caller from the `x-test-user` / `x-test-org`
 * headers, so route tests can act as any member without a real sign-in. The
 * authorization code under test (role lookup, store scoping) runs for real.
 */
export function installTestSession(app: FastifyInstance): void {
  const api = app.services.auth.auth.api as unknown as {
    getSession: (opts: { headers: Headers }) => Promise<unknown>
  }
  api.getSession = async ({ headers }) => {
    const userId = headers.get('x-test-user')
    if (!userId) return null
    return {
      user: { id: userId },
      session: { activeOrganizationId: headers.get('x-test-org') },
    }
  }
}

/** Sends requests as a member of a store. */
export function as(app: FastifyInstance, who: TestMember) {
  const headers = {
    'x-test-user': who.userId,
    'x-test-org': who.organizationId,
  }
  const call = (
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    url: string,
    payload?: unknown,
  ) =>
    app.inject({
      method,
      url,
      headers: { ...headers, 'accept-language': 'en' },
      payload: payload as object | undefined,
    })
  return {
    get: (url: string) => call('GET', url),
    post: (url: string, payload?: unknown) => call('POST', url, payload ?? {}),
    patch: (url: string, payload: unknown) => call('PATCH', url, payload),
    put: (url: string, payload: unknown) => call('PUT', url, payload),
    delete: (url: string) => call('DELETE', url),
  }
}

/** Loose shape of a JSON response body in tests. */
// biome-ignore lint/suspicious/noExplicitAny: response bodies are checked field by field
export type Json = Record<string, any>
