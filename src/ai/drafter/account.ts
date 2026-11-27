/**
 * The browser's side of plans and credits.
 *
 * Nothing here decides anything. The count is kept by the server in the
 * database (ai/server/usage); this asks what it is, and asks Stripe's
 * pages to be opened. It imports no part of the editor, so a phone can
 * use it without gaining one.
 */

import { authToken } from '@/auth/supabase'
import type { Account } from './protocol'
import { ACCOUNT_ROUTE, BILLING_ROUTE } from './protocol'

/** One plan's allowance, as the server reports it. */
export interface PlanInfo {
  credits: number
  period: 'day' | 'month'
}

export interface AccountInfo extends Partial<Account> {
  signedIn: boolean
  billing?: boolean
  plans?: { free?: PlanInfo; pro?: PlanInfo }
}

/** Headers for a request made as whoever is signed in. */
export async function authHeaders(extra: Record<string, string> = {}): Promise<Record<string, string>> {
  const token = await authToken()
  return token ? { ...extra, authorization: `Bearer ${token}` } : extra
}

export async function fetchAccount(): Promise<AccountInfo | null> {
  try {
    const r = await fetch(ACCOUNT_ROUTE, { headers: await authHeaders({ accept: 'application/json' }) })
    if (!r.ok) return null
    return (await r.json()) as AccountInfo
  } catch {
    return null
  }
}

/** Go to Stripe: `checkout` to subscribe, `portal` to manage. Returns why not, if not. */
export async function openBilling(which: 'checkout' | 'portal'): Promise<string | null> {
  try {
    const r = await fetch(`${BILLING_ROUTE}/${which}`, { method: 'POST', headers: await authHeaders() })
    const body = (await r.json()) as { url?: string; error?: { message?: string } }
    if (body.url) {
      window.location.assign(body.url)
      return null
    }
    return body.error?.message ?? 'That did not work. Try again.'
  } catch {
    return 'No connection.'
  }
}

/** "tomorrow", or "on 1 December". */
export function resetsWhen(a: { resets?: string; period?: 'day' | 'month' }): string {
  if (a.period !== 'month' || !a.resets) return 'tomorrow'
  return `on ${new Date(a.resets).toLocaleDateString(undefined, { day: 'numeric', month: 'long', timeZone: 'UTC' })}`
}
