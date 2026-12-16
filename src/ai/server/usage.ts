/**
 * Credits: who is asking, how much they have left, and what a reply cost.
 *
 * The count lives in the database (supabase/schema.sql), and the browser
 * can only read it. A reply goes through three steps:
 *
 *   lookup    The person's own token is handed to the database, which
 *             verifies it and says whose it is. This module never decides
 *             who somebody is.
 *   reserve   Credits are set aside before the model is called. The check
 *             and the hold are one step in the database, so two requests
 *             sent together cannot both spend the same last credit.
 *   settle    The hold is replaced with what the reply really cost, or
 *             released if the reply failed.
 *
 * Reserve and settle are made with the service key, which only the Worker
 * has. A signed-in browser calling the database directly can do neither:
 * the functions refuse its role. src/ai/server/ledger.test.ts tries.
 *
 * With no database configured there is nothing to count against. On a
 * development machine that falls back to a ledger in memory, so the whole
 * experience can be looked at; anywhere else the route refuses, because
 * an unmetered key on the open internet is what this file exists to
 * prevent.
 */

import type { Account, DrafterReply } from '../drafter/protocol'

export interface UsageConfig {
  supabaseUrl?: string
  supabaseAnonKey?: string
  /** Writes the ledger. Never leaves the server. */
  supabaseServiceKey?: string
  /** True only under `vite dev`. Enables the in-memory ledger. */
  dev?: boolean
  /** Development only: pretend to be on this plan. */
  devPlan?: string
}

export const metered = (cfg: UsageConfig): boolean =>
  Boolean(cfg.supabaseUrl && cfg.supabaseAnonKey && cfg.supabaseServiceKey)

/**
 * What a round cost, in credits.
 *
 * A credit is a thousand tokens of input. Output is five times the price
 * of input, a cache write is a quarter more and a cache read is a tenth,
 * so the count follows the bill rather than the number of messages.
 */
export function creditsFor(usage: DrafterReply['usage']): number {
  if (!usage) return 1
  const weighted =
    usage.prompt + (usage.cacheWrite ?? 0) * 1.25 + (usage.cacheRead ?? 0) * 0.1 + usage.completion * 5
  return Math.max(1, Math.ceil(weighted / 1000))
}

/** The most one reply is allowed to cost; what a reserve asks for. */
export const HOLD = 100

/** How long a reply may be, given the credits that were granted for it. */
export const tokensFor = (granted: number): number => Math.max(1024, Math.min(16_000, Math.floor((granted * 1000) / 5)))

type Raw = { signed_in?: boolean; sub?: string; plan?: string; used?: number; limit?: number; period?: string; resets?: string }

const shape = (r: Raw): Account => ({
  signedIn: true,
  plan: r.plan === 'pro' || r.plan === 'admin' ? 'pro' : 'free',
  used: Math.max(0, Number(r.used) || 0),
  limit: Math.max(0, Number(r.limit) || 0),
  period: r.period === 'month' ? 'month' : 'day',
  resets: typeof r.resets === 'string' ? r.resets : new Date(Date.now() + 86_400_000).toISOString(),
})

export type Lookup =
  | { ok: true; account: Account; sub: string }
  | { ok: false; reason: 'signin' | 'unavailable' }

export type Reserved =
  | { ok: true; hold: string; granted: number; account: Account }
  | { ok: false; reason: 'no_credits' | 'busy' | 'budget' | 'unavailable'; account?: Account }

/** Call a database function, as `bearer`. Null when the database could not be reached. */
async function rpc<T>(name: string, args: Record<string, unknown>, bearer: string, apikey: string, cfg: UsageConfig): Promise<T | { denied: true } | null> {
  try {
    const r = await fetch(`${cfg.supabaseUrl}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey, authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(10_000),
    })
    if (r.status === 401 || r.status === 403) return { denied: true }
    if (!r.ok) return null
    return (await r.json()) as T
  } catch {
    return null
  }
}

/* ---- the development ledger ---- */

const DEV_LIMITS: Record<string, { limit: number; period: 'day' | 'month' }> = {
  free: { limit: 100, period: 'month' },
  pro: { limit: 500, period: 'month' },
}
const ledger = new Map<string, { key: string; used: number }>()
const devHolds = new Map<string, { who: string; credits: number }>()
let devHoldId = 0

function devAccount(who: string, cfg: UsageConfig, add = 0): Account {
  const plan = cfg.devPlan === 'pro' ? 'pro' : 'free'
  const { limit, period } = DEV_LIMITS[plan]
  const now = new Date()
  const key = period === 'month' ? now.toISOString().slice(0, 7) : now.toISOString().slice(0, 10)
  const row = ledger.get(who)
  const used = (row && row.key === key ? row.used : 0) + add
  ledger.set(who, { key, used })
  const held = [...devHolds.values()].filter((h) => h.who === who).reduce((n, h) => n + h.credits, 0)
  const resets =
    period === 'month'
      ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
      : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))
  return { signedIn: true, plan, used: used + held, limit, period, resets: resets.toISOString() }
}

/** Who this is and what they have left. */
export async function lookup(token: string | null, who: string, cfg: UsageConfig): Promise<Lookup> {
  if (!metered(cfg)) {
    if (!cfg.dev) return { ok: false, reason: 'unavailable' }
    return { ok: true, account: devAccount(who, cfg), sub: `dev|${who}` }
  }
  if (!token) return { ok: false, reason: 'signin' }
  const raw = await rpc<Raw>('drafter_allowance', {}, token, cfg.supabaseAnonKey!, cfg)
  if (!raw) return { ok: false, reason: 'unavailable' }
  if ('denied' in raw || raw.signed_in === false || !raw.sub) return { ok: false, reason: 'signin' }
  return { ok: true, account: shape(raw), sub: raw.sub }
}

/** Set credits aside for one reply. `sub` must come from `lookup`, never from the request. */
export async function reserve(sub: string, who: string, cfg: UsageConfig, want = HOLD): Promise<Reserved> {
  if (!metered(cfg)) {
    if (!cfg.dev) return { ok: false, reason: 'unavailable' }
    const account = devAccount(who, cfg)
    const left = account.limit - account.used
    if (left <= 0) return { ok: false, reason: 'no_credits', account }
    const hold = `dev-${++devHoldId}`
    const granted = Math.min(left, want)
    devHolds.set(hold, { who, credits: granted })
    return { ok: true, hold, granted, account: devAccount(who, cfg) }
  }
  type R = { ok?: boolean; reason?: string; hold?: string; granted?: number; account?: Raw }
  const raw = await rpc<R>('drafter_reserve', { p_owner: sub, p_want: want }, cfg.supabaseServiceKey!, cfg.supabaseServiceKey!, cfg)
  if (!raw || 'denied' in raw) return { ok: false, reason: 'unavailable' }
  const account = raw.account ? shape(raw.account) : undefined
  if (raw.ok && raw.hold && raw.granted && account) return { ok: true, hold: raw.hold, granted: raw.granted, account }
  const reason = raw.reason === 'no_credits' || raw.reason === 'busy' || raw.reason === 'budget' ? raw.reason : 'unavailable'
  return { ok: false, reason, account }
}

/** Charge what the reply cost and drop the hold. Zero credits releases it uncharged. */
export async function settle(
  hold: string,
  who: string,
  credits: number,
  meta: { model?: string; usage?: DrafterReply['usage'] },
  cfg: UsageConfig,
): Promise<Account | null> {
  const n = Math.max(0, Math.min(500, Math.ceil(credits)))
  if (!metered(cfg)) {
    if (!cfg.dev || !devHolds.delete(hold)) return null
    return devAccount(who, cfg, n)
  }
  type R = { ok?: boolean; account?: Raw }
  const raw = await rpc<R>(
    'drafter_settle',
    { p_hold: hold, p_credits: n, p_model: meta.model ?? null, p_tokens: meta.usage ?? null },
    cfg.supabaseServiceKey!,
    cfg.supabaseServiceKey!,
    cfg,
  )
  return raw && !('denied' in raw) && raw.ok && raw.account ? shape(raw.account) : null
}

/** What each plan allows, for the plans dialog. Public information. */
export async function plans(cfg: UsageConfig): Promise<Record<string, { credits: number; period: 'day' | 'month' }>> {
  if (!metered(cfg)) {
    return cfg.dev
      ? { free: { credits: DEV_LIMITS.free.limit, period: 'day' }, pro: { credits: DEV_LIMITS.pro.limit, period: 'month' } }
      : {}
  }
  try {
    const r = await fetch(`${cfg.supabaseUrl}/rest/v1/drafter_plans?select=plan,credits,period`, {
      headers: { apikey: cfg.supabaseAnonKey!, authorization: `Bearer ${cfg.supabaseAnonKey}` },
      signal: AbortSignal.timeout(10_000),
    })
    if (!r.ok) return {}
    const rows = (await r.json()) as { plan: string; credits: number; period: string }[]
    return Object.fromEntries(
      rows
        .filter((x) => x.plan === 'free' || x.plan === 'pro')
        .map((x) => [x.plan, { credits: x.credits, period: x.period === 'month' ? ('month' as const) : ('day' as const) }]),
    )
  } catch {
    return {}
  }
}
