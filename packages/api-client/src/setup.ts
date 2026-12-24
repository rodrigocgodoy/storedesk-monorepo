import { axiosInstance } from '@kubb/plugin-client/clients/axios'
import { getApiBaseUrl } from '@repo/utils/api-url'

/**
 * Configures the Kubb-generated axios instance with the correct
 * baseURL and withCredentials for cookie-based auth.
 *
 * Call this once in your app's entry point (main.tsx) before rendering.
 */
export function setupApiClient() {
  axiosInstance.defaults.baseURL = getApiBaseUrl()
  axiosInstance.defaults.withCredentials = true
}

export { axiosInstance }

export type DemoRefusalCode =
  | 'demo_action_disabled'
  | 'demo_upload_limit'
  | 'demo_quota_reached'

const DEMO_CODES: readonly string[] = [
  'demo_action_disabled',
  'demo_upload_limit',
  'demo_quota_reached',
]

/**
 * Calls `onRefusal` for every answer the demo store closes on purpose (403
 * `demo_action_disabled`, 429 `demo_upload_limit` / `demo_quota_reached`).
 * It matches on `code`, never on the text; `detail` is already translated by
 * the server. The error still reaches the caller.
 */
export function watchDemoRefusals(
  onRefusal: (refusal: { code: DemoRefusalCode; detail?: string }) => void,
) {
  axiosInstance.interceptors.response.use(
    response => response,
    (error: { response?: { data?: { code?: string; detail?: string } } }) => {
      const body = error.response?.data
      if (body?.code && DEMO_CODES.includes(body.code)) {
        onRefusal({ code: body.code as DemoRefusalCode, detail: body.detail })
      }
      return Promise.reject(error)
    },
  )
}
