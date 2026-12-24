import { watchDemoRefusals } from '@repo/api-client/setup'
import { toast } from 'sonner'
import i18n from '@/i18n'

/** The demo store closes some actions and caps others: say so in a toast. */
export function showDemoRefusals() {
  watchDemoRefusals(({ code, detail }) => {
    toast.error(
      code === 'demo_action_disabled'
        ? i18n.t('demo.disabled', { ns: 'pos' })
        : (detail ?? i18n.t('demo.quotaReached', { ns: 'pos' })),
      { id: code },
    )
  })
}
