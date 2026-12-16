/**
 * Everything under /api, for both runtimes.
 *
 * The Worker in production and the Vite middleware on localhost both hand
 * a request to `handleApi`, so what is tested on a laptop is what runs on
 * the site.
 *
 *   GET  /api/drafter            is a model connected, and which
 *   POST /api/drafter            one round of a conversation, paid for in credits
 *   GET  /api/account            plan and credits for the caller
 *   POST /api/billing/checkout   start a Pro subscription
 *   POST /api/billing/portal     manage one
 *   POST /api/billing/webhook    Stripe reporting what happened
 *   POST /api/cad/drafter        the desktop program's Drafter: Pro only, streamed (see ./cad)
 */

import type { Account, ChatMessage, DrafterError, DrafterHealth, DrafterReply, DrafterRequest } from '../drafter/protocol'
import { ACCOUNT_ROUTE, BILLING_ROUTE, DEFAULT_MODEL, DRAFTER_ROUTE } from '../drafter/protocol'
import { claudeModel, completeClaude } from './anthropic'
import { billingReady, checkout, portal, webhook, type BillingConfig } from './billing'
import { CAD_DRAFTER_ROUTE, cadRound } from './cad'
import { complete as completeGroq, health as groqHealth, overLimit, rateLimited } from './groq'
import { creditsFor, lookup, metered, plans, reserve, settle, tokensFor, type UsageConfig } from './usage'

/** The environment, as a Worker binds it and as `.env` spells it. */
export interface ApiEnv {
  ANTHROPIC_API_KEY?: string
  ANTHROPIC_MODEL?: string
  GROQ_API_KEY?: string
  GROQ_MODEL?: string
  SUPABASE_URL?: string
  SUPABASE_ANON_KEY?: string
  SUPABASE_SERVICE_ROLE_KEY?: string
  STRIPE_SECRET_KEY?: string
  STRIPE_WEBHOOK_SECRET?: string
  STRIPE_PRICE_ID?: string
  /** Set to `off` to sell without Managed Payments. On by default. */
  STRIPE_MANAGED_PAYMENTS?: string
  /** Development only. */
  DRAFTER_DEV_PLAN?: string
}

const MAX_BODY = 2_000_000
/*
 * One turn of a big build can be several hundred tool calls, each a message
 * of its own. Earlier turns arrive shortened (see ai/drafter/compact), and
 * MAX_BODY is what bounds the size; this only stops something runaway.
 */
const MAX_MESSAGES = 600

const json = (body: unknown, status: number): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })

const fail = (message: string, status: number, code?: DrafterError['error']['code'], account?: Account): Response =>
  json({ error: { message, ...(code ? { code } : {}) }, ...(account ? { account } : {}) }, status)

const bearer = (request: Request): string | null => {
  const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')
  return m ? m[1] : null
}

const when = (iso: string, period: 'day' | 'month'): string =>
  period === 'day' ? 'tomorrow' : `on ${new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })}`

export async function handleApi(
  request: Request,
  env: ApiEnv,
  who: string,
  dev = false,
  waitUntil?: (work: Promise<unknown>) => void,
): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname.replace(/\/+$/, '')
  const usage: UsageConfig = {
    supabaseUrl: env.SUPABASE_URL,
    supabaseAnonKey: env.SUPABASE_ANON_KEY,
    supabaseServiceKey: env.SUPABASE_SERVICE_ROLE_KEY,
    dev,
    devPlan: dev ? env.DRAFTER_DEV_PLAN : undefined,
  }
  const billing: BillingConfig = {
    stripeKey: env.STRIPE_SECRET_KEY,
    stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET,
    stripePrice: env.STRIPE_PRICE_ID,
    supabaseUrl: env.SUPABASE_URL,
    supabaseServiceKey: env.SUPABASE_SERVICE_ROLE_KEY,
    managed: env.STRIPE_MANAGED_PAYMENTS !== 'off',
  }
  const provider = env.ANTHROPIC_API_KEY ? 'anthropic' : env.GROQ_API_KEY ? 'groq' : null
  /* A key with nothing to count against is not offered to the internet. */
  const open = provider !== null && (metered(usage) || dev)

  /* ---- is a model connected ---- */
  if (path === DRAFTER_ROUTE && request.method === 'GET') {
    const extra = { billing: billingReady(billing), metered: metered(usage) || dev }
    if (!open) return json({ configured: false, model: '', ...extra } satisfies DrafterHealth, 200)
    if (provider === 'anthropic') {
      return json(
        { configured: true, model: claudeModel({ model: env.ANTHROPIC_MODEL }), provider, vision: true, ...extra } satisfies DrafterHealth,
        200,
      )
    }
    const base = (await (await groqHealth({ key: env.GROQ_API_KEY, model: env.GROQ_MODEL })).json()) as DrafterHealth
    return json({ ...base, provider: 'groq', ...extra } satisfies DrafterHealth, 200)
  }

  /* ---- plan and credits ---- */
  if (path === ACCOUNT_ROUTE && request.method === 'GET') {
    const [found, table] = await Promise.all([lookup(bearer(request), who, usage), plans(usage)])
    const shared = { billing: billingReady(billing), plans: table }
    if (!found.ok) return json({ signedIn: false, ...shared }, 200)
    return json({ ...found.account, ...shared }, 200)
  }

  /* ---- one round ---- */
  if (path === DRAFTER_ROUTE && request.method === 'POST') {
    if (!provider) return fail('No model is connected.', 503, 'unconfigured')
    if (!open) return fail('Drafter is not open on this site yet.', 503, 'unconfigured')
    if (overLimit(who)) return rateLimited()

    const raw = await request.text()
    if (raw.length > MAX_BODY) return fail('Request too large.', 413, 'bad_request')
    let body: DrafterRequest
    try {
      body = JSON.parse(raw) as DrafterRequest
    } catch {
      return fail('Body is not JSON.', 400, 'bad_request')
    }
    if (!Array.isArray(body.messages) || !body.messages.length) {
      return fail('messages must be a non-empty array.', 400, 'bad_request')
    }
    if (body.messages.length > MAX_MESSAGES) {
      return fail('This conversation is too long to continue. Start a new chat.', 400, 'bad_request')
    }

    const token = bearer(request)
    const found = await lookup(token, who, usage)
    if (!found.ok) {
      return found.reason === 'signin'
        ? fail('Sign in to use Drafter.', 401, 'signin')
        : fail('Your account could not be checked. Try again in a moment.', 503, 'upstream')
    }
    const outOf = (account: Account): Response =>
      fail(
        `You have used this month's ${account.plan === 'pro' ? 'Pro' : 'free'} credits. They reset ${when(account.resets, account.period)}.`,
        402,
        'no_credits',
        account,
      )
    if (found.account.used >= found.account.limit) return outOf(found.account)

    /* Set the credits aside before anything is spent on the model. */
    const held = await reserve(found.sub, who, usage)
    if (!held.ok) {
      if (held.reason === 'no_credits') return outOf(held.account ?? found.account)
      if (held.reason === 'busy') {
        return fail('Drafter is already working on something for this account. Wait for it to finish.', 429, 'rate_limited')
      }
      if (held.reason === 'budget') {
        return fail('Drafter has reached its limit for today, for everyone. It is back tomorrow.', 503, 'upstream')
      }
      return fail('Your account could not be checked. Try again in a moment.', 503, 'upstream')
    }
    /* From here on, every way out settles the hold. */
    const release = (): Promise<Account | null> => settle(held.hold, who, 0, {}, usage)

    let out: Response
    try {
      if (provider === 'anthropic') {
        out = await completeClaude(body, {
          key: env.ANTHROPIC_API_KEY!,
          model: env.ANTHROPIC_MODEL,
          /* No longer than the credits granted for it can pay for. */
          maxTokens: tokensFor(held.granted),
        })
      } else {
        /* Groq is strict about fields it does not know. */
        const messages = body.messages.map(({ native: _native, ...m }: ChatMessage) => m)
        out = await completeGroq(
          new Request(request.url, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ...body, messages }),
          }),
          { key: env.GROQ_API_KEY, model: env.GROQ_MODEL || DEFAULT_MODEL },
        )
      }
    } catch {
      await release()
      return fail('The model could not be reached.', 502, 'upstream')
    }
    if (!out.ok) {
      await release()
      return out
    }
    const reply = (await out.json()) as DrafterReply | DrafterError
    if ('error' in reply) {
      await release()
      return json(reply, 200)
    }

    const credits = creditsFor(reply.usage)
    const after = await settle(held.hold, who, credits, { model: reply.model, usage: reply.usage }, usage)
    return json({ ...reply, credits, account: after ?? { ...found.account, used: found.account.used + credits } } satisfies DrafterReply, 200)
  }

  /* ---- the desktop program's Drafter ---- */
  if (path === CAD_DRAFTER_ROUTE && request.method === 'POST') {
    /* Claude only: the program speaks the Messages API, and a key nobody
       is counting is not put on the internet. */
    if (!env.ANTHROPIC_API_KEY || !open) return fail('Drafter is not open on this server yet.', 503, 'unconfigured')
    if (overLimit(who)) return rateLimited()
    return cadRound(request, bearer(request), { key: env.ANTHROPIC_API_KEY, usage, who, waitUntil })
  }

  /* ---- Pro ---- */
  if (path === `${BILLING_ROUTE}/webhook` && request.method === 'POST') return webhook(request, billing)

  if ((path === `${BILLING_ROUTE}/checkout` || path === `${BILLING_ROUTE}/portal`) && request.method === 'POST') {
    if (!billingReady(billing)) return fail('Pro is not open yet.', 503, 'unconfigured')
    const found = await lookup(bearer(request), who, usage)
    if (!found.ok) return fail('Sign in first.', 401, 'signin')
    return path.endsWith('/checkout') ? checkout(found.sub, url.origin, billing) : portal(found.sub, url.origin, billing)
  }

  if (path === DRAFTER_ROUTE || path === ACCOUNT_ROUTE || path === CAD_DRAFTER_ROUTE) return fail('Method not allowed.', 405)
  return fail('Not found.', 404)
}
