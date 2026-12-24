import { useEffect } from 'react'
import { useSignInPrompt } from '@/hooks/use-sign-in-prompt'
import { onSessionEnded } from '@/lib/session-ended'

/** Turns a 401 from anywhere into the request to sign in again. */
export function SessionWatch() {
  const prompt = useSignInPrompt()
  useEffect(() => onSessionEnded(prompt), [prompt])
  return null
}
