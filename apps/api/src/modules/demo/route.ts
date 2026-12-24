import { z } from 'zod'
import {
  DEMO_MANAGER_PIN,
  DEMO_PASSWORD,
  DEMO_USERS,
} from '@/scripts/seed-demo-users.js'
import { env } from '@/utils/environment.js'
import { tp } from '@/utils/fastify.js'

const demoConfigSchema = z.object({
  enabled: z.boolean(),
  /** Public demo logins, only filled in when demo mode is on. */
  accounts: z.array(
    z.object({
      role: z.enum(['owner', 'manager', 'cashier']),
      email: z.string(),
      password: z.string(),
    }),
  ),
  /** Approval PIN of the demo owner and manager; `null` outside demo mode. */
  managerPin: z.string().nullable(),
})

/**
 * `GET /demo/config`: tells the login screens whether to show the "enter as
 * owner" and "enter as cashier" buttons. The credentials are public on
 * purpose (it is a public demo); outside demo mode the list is empty.
 */
export const demoRoute = tp(async scope => {
  scope.get(
    '/demo/config',
    {
      schema: {
        tags: ['Demo'],
        operationId: 'getDemoConfig',
        summary: 'Whether the public demo mode is on, with its demo logins',
        response: { 200: demoConfigSchema },
      },
    },
    async (_request, reply) => {
      if (!env.DEMO_MODE) {
        return reply
          .status(200)
          .send({ enabled: false, accounts: [], managerPin: null })
      }
      return reply.status(200).send({
        enabled: true,
        managerPin: DEMO_MANAGER_PIN,
        accounts: DEMO_USERS.map(u => ({
          role: u.role,
          email: u.email,
          password: DEMO_PASSWORD,
        })),
      })
    },
  )
})
