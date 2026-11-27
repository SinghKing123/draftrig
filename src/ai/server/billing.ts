/**
 * Pro: taking the payment and recording that it was taken.
 *
 * Stripe holds the card and the subscription. This holds three small
 * things: a way to send somebody to Stripe's checkout, a way to send them
 * to Stripe's own page for managing what they bought, and the webhook
 * Stripe calls when a subscription starts, changes or ends.
 *
 * The webhook is the only thing anywhere that can make an account
 * Pro. It writes to `subscriptions` with the database's service key,
 * which no browser holds, after checking Stripe's signature on the exact
 * bytes received. A request that merely looks like Stripe changes nothing.
 *
 * Every secret here is a Worker secret. With any of them missing the
 * routes answer `unconfigured` and the interface says Pro is not open
 * yet, which is also the state before any of this has been set up.
 */

export interface BillingConfig {
  stripeKey?: string
  stripeWebhookSecret?: string
  stripePrice?: string
  supabaseUrl?: string
  supabaseServiceKey?: string
  /** Sell through Managed Payments, with Stripe as the seller of record. */
  managed?: boolean
}

export const billingReady = (cfg: BillingConfig): boolean =>
  Boolean(cfg.stripeKey && cfg.stripePrice && cfg.stripeWebhookSecret && cfg.supabaseUrl && cfg.supabaseServiceKey)

const json = (body: unknown, status: number): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })

const fail = (message: string, status: number, code?: string): Response =>
  json({ error: { message, ...(code ? { code } : {}) } }, status)

const closed = (): Response => fail('Pro is not open yet.', 503, 'unconfigured')

/**
 * The API version every call is made with. Managed Payments needs this one
 * or later, and naming it means Stripe's replies keep the shape this file
 * was written against whatever the account's default becomes.
 */
const STRIPE_VERSION = '2025-03-31.basil'

async function stripe(path: string, form: Record<string, string>, cfg: BillingConfig): Promise<Record<string, unknown> | null> {
  try {
    const r = await fetch(`https://api.stripe.com/v1/${path}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${cfg.stripeKey}`,
        'stripe-version': STRIPE_VERSION,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(form).toString(),
      signal: AbortSignal.timeout(20_000),
    })
    if (!r.ok) return null
    return (await r.json()) as Record<string, unknown>
  } catch {
    return null
  }
}

async function stripeGet(path: string, cfg: BillingConfig): Promise<Record<string, unknown> | null> {
  try {
    const r = await fetch(`https://api.stripe.com/v1/${path}`, {
      headers: { authorization: `Bearer ${cfg.stripeKey}`, 'stripe-version': STRIPE_VERSION },
      signal: AbortSignal.timeout(20_000),
    })
    if (!r.ok) return null
    return (await r.json()) as Record<string, unknown>
  } catch {
    return null
  }
}

/** When the paid period ends. Stripe has kept this in two places over its API versions. */
function periodEnd(sub: Record<string, unknown>): string | null {
  const items = (sub.items as { data?: { current_period_end?: unknown }[] } | undefined)?.data ?? []
  const t = typeof sub.current_period_end === 'number' ? sub.current_period_end : items[0]?.current_period_end
  return typeof t === 'number' ? new Date(t * 1000).toISOString() : null
}

interface Row {
  owner: string
  plan: 'free' | 'pro'
  stripe_customer?: string
  stripe_subscription?: string
  status?: string
  current_period_end?: string | null
}

async function dbHeaders(cfg: BillingConfig): Promise<Record<string, string>> {
  return {
    apikey: cfg.supabaseServiceKey!,
    authorization: `Bearer ${cfg.supabaseServiceKey}`,
    'content-type': 'application/json',
  }
}

async function upsert(row: Row, cfg: BillingConfig): Promise<boolean> {
  try {
    const r = await fetch(`${cfg.supabaseUrl}/rest/v1/subscriptions?on_conflict=owner`, {
      method: 'POST',
      headers: { ...(await dbHeaders(cfg)), prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ ...row, updated_at: new Date().toISOString() }),
      signal: AbortSignal.timeout(10_000),
    })
    return r.ok
  } catch {
    return false
  }
}

async function customerOf(owner: string, cfg: BillingConfig): Promise<string | null> {
  try {
    const r = await fetch(
      `${cfg.supabaseUrl}/rest/v1/subscriptions?select=stripe_customer&owner=eq.${encodeURIComponent(owner)}`,
      { headers: await dbHeaders(cfg), signal: AbortSignal.timeout(10_000) },
    )
    if (!r.ok) return null
    const rows = (await r.json()) as { stripe_customer?: string }[]
    return rows[0]?.stripe_customer ?? null
  } catch {
    return null
  }
}

/** Send a signed-in person to Stripe to subscribe. */
export async function checkout(owner: string, origin: string, cfg: BillingConfig): Promise<Response> {
  if (!billingReady(cfg)) return closed()
  const existing = await customerOf(owner, cfg)
  const session = await stripe(
    'checkout/sessions',
    {
      mode: 'subscription',
      'line_items[0][price]': cfg.stripePrice!,
      'line_items[0][quantity]': '1',
      client_reference_id: owner,
      'subscription_data[metadata][owner]': owner,
      allow_promotion_codes: 'true',
      /* Stripe as the seller of record: it charges and files the sales tax
         and VAT, screens for fraud and answers disputes. The product needs
         a tax code marked eligible for it in the Stripe dashboard. */
      ...(cfg.managed ? { 'managed_payments[enabled]': 'true' } : {}),
      success_url: `${origin}/projects?s=account&upgraded=1`,
      cancel_url: `${origin}/projects?s=account`,
      ...(existing ? { customer: existing } : {}),
    },
    cfg,
  )
  const url = session && typeof session.url === 'string' ? session.url : null
  return url ? json({ url }, 200) : fail('Checkout could not be started. Try again.', 502, 'upstream')
}

/** Send a subscriber to Stripe's page for their card, invoices and cancelling. */
export async function portal(owner: string, origin: string, cfg: BillingConfig): Promise<Response> {
  if (!billingReady(cfg)) return closed()
  const customer = await customerOf(owner, cfg)
  if (!customer) return fail('There is no subscription on this account.', 404, 'bad_request')
  const session = await stripe('billing_portal/sessions', { customer, return_url: `${origin}/projects?s=account` }, cfg)
  const url = session && typeof session.url === 'string' ? session.url : null
  return url ? json({ url }, 200) : fail('Billing could not be opened. Try again.', 502, 'upstream')
}

/* ---- the webhook ---- */

const hex = (buf: ArrayBuffer): string =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')

/** Compared in full whatever the first difference, so the time taken says nothing. */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/**
 * Is this body what Stripe signed, and recently.
 *
 * The header is `t=<seconds>,v1=<hmac>`; the signature covers
 * `<seconds>.<body>` with the endpoint's secret. Five minutes of tolerance
 * stops a captured request being replayed later.
 */
export async function verifyStripe(body: string, header: string | null, secret: string, now = Date.now()): Promise<boolean> {
  if (!header) return false
  const parts = header.split(',').map((p) => p.trim().split('='))
  const t = parts.find(([k]) => k === 't')?.[1]
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v)
  if (!t || !sigs.length || !/^\d+$/.test(t)) return false
  if (Math.abs(now / 1000 - Number(t)) > 300) return false
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const expected = hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${body}`)))
  return sigs.some((s) => same(s, expected))
}

const PAID = new Set(['active', 'trialing', 'past_due'])

export async function webhook(request: Request, cfg: BillingConfig): Promise<Response> {
  if (!billingReady(cfg)) return closed()
  const body = await request.text()
  if (!(await verifyStripe(body, request.headers.get('stripe-signature'), cfg.stripeWebhookSecret!))) {
    return fail('Signature did not verify.', 400, 'bad_request')
  }
  let event: { type?: string; data?: { object?: Record<string, unknown> } }
  try {
    event = JSON.parse(body) as typeof event
  } catch {
    return fail('Body is not JSON.', 400, 'bad_request')
  }
  const o = event.data?.object ?? {}
  let ok = true

  /*
   * Events can arrive late, twice, or out of order, so none of them is
   * taken at its word. Each one only says which subscription to look at;
   * the row is then written from what Stripe reports for it right now.
   * Handling the same event twice writes the same row twice.
   */
  let subId = ''
  let owner = ''
  if (event.type === 'checkout.session.completed') {
    subId = typeof o.subscription === 'string' ? o.subscription : ''
    owner = typeof o.client_reference_id === 'string' ? o.client_reference_id : ''
  } else if (event.type === 'customer.subscription.updated' || event.type === 'customer.subscription.deleted') {
    subId = typeof o.id === 'string' ? o.id : ''
  }

  if (subId) {
    const sub = await stripeGet(`subscriptions/${encodeURIComponent(subId)}`, cfg)
    if (!sub) return fail('Could not read the subscription.', 500)
    const meta = (sub.metadata ?? {}) as Record<string, unknown>
    owner = (typeof meta.owner === 'string' && meta.owner) || owner
    const status = String(sub.status ?? '')
    const end = periodEnd(sub)
    if (owner) {
      ok = await upsert(
        {
          owner,
          plan: PAID.has(status) ? 'pro' : 'free',
          stripe_customer: typeof sub.customer === 'string' ? sub.customer : undefined,
          stripe_subscription: subId,
          status,
          current_period_end: end,
        },
        cfg,
      )
    }
  }
  /* A failure to record is a 500, so Stripe sends it again. */
  return ok ? json({ received: true }, 200) : fail('Could not record the event.', 500)
}
