import { afterEach, describe, expect, it, vi } from 'vitest'
import { handleApi } from './api'
import { fromClaude, toClaude } from './anthropic'
import { verifyStripe } from './billing'
import { creditsFor } from './usage'
import type { ChatMessage } from '../drafter/protocol'

const get = (path: string, headers: Record<string, string> = {}) => new Request(`https://draftrig.test${path}`, { headers })
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`https://draftrig.test${path}`, { method: 'POST', headers, body: JSON.stringify(body) })

afterEach(() => vi.unstubAllGlobals())

const DB = { SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service' }

describe('credits', () => {
  it('follows the bill: output is five times input, a cache read a tenth', () => {
    expect(creditsFor({ prompt: 1000, completion: 0 })).toBe(1)
    expect(creditsFor({ prompt: 0, completion: 1000 })).toBe(5)
    expect(creditsFor({ prompt: 0, completion: 0, cacheRead: 10_000 })).toBe(1)
    expect(creditsFor({ prompt: 0, completion: 0, cacheWrite: 8000 })).toBe(10)
  })
  it('never charges nothing for a round', () => {
    expect(creditsFor({ prompt: 3, completion: 1 })).toBe(1)
    expect(creditsFor(undefined)).toBe(1)
  })
})

describe('the conversation, translated for Claude', () => {
  const history: ChatMessage[] = [
    { role: 'system', content: 'Brief.' },
    { role: 'user', content: 'Blink an LED' },
    {
      role: 'assistant',
      content: null,
      tool_calls: [
        { id: 'a', type: 'function', function: { name: 'add_part', arguments: '{"id":"led"}' } },
        { id: 'b', type: 'function', function: { name: 'add_part', arguments: '{"id":"r"}' } },
      ],
    },
    { role: 'tool', tool_call_id: 'a', content: '{"ok":true}' },
    { role: 'tool', tool_call_id: 'b', content: '{"ok":true}' },
  ]

  it('lifts the system message out and keeps the order', () => {
    const { system, turns } = toClaude(history)
    expect(system).toBe('Brief.')
    expect(turns.map((t) => t.role)).toEqual(['user', 'assistant', 'user'])
  })

  it('returns every tool result in the one message after the calls', () => {
    const { turns } = toClaude(history)
    expect(turns[1].content.map((b) => b.type)).toEqual(['tool_use', 'tool_use'])
    expect(turns[2].content).toEqual([
      { type: 'tool_result', tool_use_id: 'a', content: '{"ok":true}' },
      { type: 'tool_result', tool_use_id: 'b', content: '{"ok":true}' },
    ])
  })

  it('sends a reply back exactly as Claude wrote it', () => {
    const native = [
      { type: 'thinking', thinking: '', signature: 'sig' },
      { type: 'text', text: 'Placing it.' },
      { type: 'tool_use', id: 't1', name: 'add_part', input: { id: 'led' } },
    ]
    const message = fromClaude(native)
    expect(message.content).toBe('Placing it.')
    expect(message.tool_calls?.[0].function).toEqual({ name: 'add_part', arguments: '{"id":"led"}' })
    expect(toClaude([{ role: 'user', content: 'x' }, message]).turns[1].content).toBe(native)
  })

  it('turns an attached picture into an image block', () => {
    const { turns } = toClaude([
      { role: 'user', content: [{ type: 'text', text: 'What is this?' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] },
    ])
    expect(turns[0].content[1]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } })
  })
})

describe('Stripe signatures', () => {
  const secret = 'whsec_test'
  const sign = async (body: string, t: number): Promise<string> => {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${body}`))
    return `t=${t},v1=${[...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('')}`
  }
  const now = 1_800_000_000_000

  it('accepts what Stripe signed', async () => {
    const body = '{"type":"checkout.session.completed"}'
    expect(await verifyStripe(body, await sign(body, now / 1000), secret, now)).toBe(true)
  })
  it('refuses a changed body, a wrong secret, an old request and no header', async () => {
    const body = '{"type":"checkout.session.completed"}'
    const header = await sign(body, now / 1000)
    expect(await verifyStripe(body + ' ', header, secret, now)).toBe(false)
    expect(await verifyStripe(body, header, 'whsec_other', now)).toBe(false)
    expect(await verifyStripe(body, header, secret, now + 10 * 60_000)).toBe(false)
    expect(await verifyStripe(body, null, secret, now)).toBe(false)
  })
})

describe('the routes', () => {
  it('says unconfigured with no key', async () => {
    const r = await handleApi(get('/api/drafter'), {}, 'ip')
    expect(await r.json()).toMatchObject({ configured: false })
  })

  it('keeps a key off the internet when nothing is counting', async () => {
    /* Even with the public database values: without the service key nothing can be charged. */
    const env = { ANTHROPIC_API_KEY: 'k', SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon' }
    expect(await (await handleApi(get('/api/drafter'), env, 'ip')).json()).toMatchObject({ configured: false })
    const r = await handleApi(post('/api/drafter', { messages: [{ role: 'user', content: 'hi' }] }), env, 'ip')
    expect(r.status).toBe(503)
  })

  it('asks for a sign-in before it calls the model', async () => {
    const calls: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(String(url))
      return new Response('{}', { status: 200 })
    })
    const env = { ANTHROPIC_API_KEY: 'k', ...DB }
    const r = await handleApi(post('/api/drafter', { messages: [{ role: 'user', content: 'hi' }] }), env, 'ip')
    expect(r.status).toBe(401)
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe('signin')
    expect(calls).toEqual([])
  })

  it('stops at the limit, and says when it lifts', async () => {
    const calls: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(String(url))
      return new Response(
        JSON.stringify({ signed_in: true, sub: 'auth0|1', plan: 'free', used: 40, limit: 40, period: 'day', resets: '2026-11-28T00:00:00Z' }),
        { status: 200 },
      )
    })
    const env = { ANTHROPIC_API_KEY: 'k', ...DB }
    const r = await handleApi(
      post('/api/drafter', { messages: [{ role: 'user', content: 'hi' }] }, { authorization: 'Bearer token' }),
      env,
      'ip',
    )
    expect(r.status).toBe(402)
    const body = (await r.json()) as { error: { code: string; message: string }; account: { used: number } }
    expect(body.error.code).toBe('no_credits')
    expect(body.error.message).toContain('tomorrow')
    expect(body.account.used).toBe(40)
    /* The allowance was asked for; the model was not. */
    expect(calls).toEqual(['https://db.test/rest/v1/rpc/drafter_allowance'])
  })

  /** A stand-in for the database and the model, recording what was asked of each. */
  const world = (o: { reserve?: Record<string, unknown>; model?: () => Response }) => {
    const calls: { url: string; auth: string; body: Record<string, unknown> }[] = []
    const acct = { signed_in: true, sub: 'auth0|1', plan: 'free', used: 3, limit: 40, period: 'day', resets: '2026-11-28T00:00:00Z' }
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const u = String(url)
      const headers = (init?.headers ?? {}) as Record<string, string>
      calls.push({ url: u, auth: headers.authorization ?? '', body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {} })
      if (u.endsWith('/rpc/drafter_allowance')) return new Response(JSON.stringify(acct))
      if (u.endsWith('/rpc/drafter_reserve')) {
        return new Response(JSON.stringify(o.reserve ?? { ok: true, hold: 'h1', granted: 37, account: { ...acct, used: 40 } }))
      }
      if (u.endsWith('/rpc/drafter_settle')) return new Response(JSON.stringify({ ok: true, account: { ...acct, used: 9 } }))
      if (u.includes('api.groq.com')) {
        return (
          o.model?.() ??
          new Response(
            JSON.stringify({
              model: 'm',
              choices: [{ message: { role: 'assistant', content: 'Done.' }, finish_reason: 'stop' }],
              usage: { prompt_tokens: 1000, completion_tokens: 1000 },
            }),
          )
        )
      }
      return new Response('{}', { status: 404 })
    })
    return calls
  }
  const ask = (): Request => post('/api/drafter', { messages: [{ role: 'user', content: 'hi' }] }, { authorization: 'Bearer user-token' })
  const groq = { GROQ_API_KEY: 'g', ...DB }

  it('reserves, calls the model, then charges what it cost', async () => {
    const calls = world({})
    const r = await handleApi(ask(), groq, 'ip')
    expect(r.status).toBe(200)
    const body = (await r.json()) as { credits: number; account: { used: number } }
    expect(body.credits).toBe(6)
    expect(body.account.used).toBe(9)
    expect(calls.map((c) => c.url.split('/').pop())).toEqual(['drafter_allowance', 'drafter_reserve', 'completions', 'drafter_settle'])
    /* Identity is the person's own token; the count is written with the server's key. */
    expect(calls[0].auth).toBe('Bearer user-token')
    expect(calls[1].auth).toBe('Bearer service')
    expect(calls[1].body).toEqual({ p_owner: 'auth0|1', p_want: 100 })
    expect(calls[3].auth).toBe('Bearer service')
    expect(calls[3].body).toMatchObject({ p_hold: 'h1', p_credits: 6 })
  })

  it('takes the account from the token, never from the request', async () => {
    const calls = world({})
    const r = post(
      '/api/drafter',
      { messages: [{ role: 'user', content: 'hi' }], owner: 'auth0|victim', sub: 'auth0|victim', p_owner: 'auth0|victim' },
      { authorization: 'Bearer user-token' },
    )
    await handleApi(r, groq, 'ip')
    expect(calls[1].body.p_owner).toBe('auth0|1')
  })

  it('gives the credits back when the model fails', async () => {
    const calls = world({ model: () => new Response('{"error":{"message":"down"}}', { status: 500 }) })
    const r = await handleApi(ask(), groq, 'ip')
    expect(r.ok).toBe(false)
    const last = calls[calls.length - 1]
    expect(last.url.endsWith('/rpc/drafter_settle')).toBe(true)
    expect(last.body).toMatchObject({ p_hold: 'h1', p_credits: 0 })
  })

  it('does not call the model when a reply is already in progress, or the day is spent', async () => {
    for (const [reason, status] of [['busy', 429], ['budget', 503], ['no_credits', 402]] as const) {
      const calls = world({ reserve: { ok: false, reason, account: { signed_in: true, sub: 'auth0|1', plan: 'free', used: 40, limit: 40, period: 'day' } } })
      const r = await handleApi(ask(), groq, 'ip')
      expect(r.status).toBe(status)
      expect(calls.some((c) => c.url.includes('api.groq.com'))).toBe(false)
      vi.unstubAllGlobals()
    }
  })

  it('closes billing until every secret is set', async () => {
    const r = await handleApi(post('/api/billing/checkout', {}), { STRIPE_SECRET_KEY: 'sk' }, 'ip')
    expect(r.status).toBe(503)
    const hook = await handleApi(post('/api/billing/webhook', {}), {}, 'ip')
    expect(hook.status).toBe(503)
  })

  it('opens a Managed Payments checkout for the person the token belongs to', async () => {
    const sent: { url: string; body: string; version: string }[] = []
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const u = String(url)
      if (u.endsWith('/rpc/drafter_allowance')) {
        return new Response(JSON.stringify({ signed_in: true, sub: 'auth0|1', plan: 'free', used: 0, limit: 40, period: 'day' }))
      }
      if (u.includes('/rest/v1/subscriptions')) return new Response('[]')
      if (u.includes('api.stripe.com')) {
        sent.push({ url: u, body: String(init?.body), version: (init?.headers as Record<string, string>)['stripe-version'] })
        return new Response(JSON.stringify({ url: 'https://checkout.stripe.test/s' }))
      }
      return new Response('{}', { status: 404 })
    })
    const env = { STRIPE_SECRET_KEY: 'sk', STRIPE_WEBHOOK_SECRET: 'whsec', STRIPE_PRICE_ID: 'price_1', ...DB }
    const r = await handleApi(post('/api/billing/checkout', {}, { authorization: 'Bearer user-token' }), env, 'ip')
    expect(await r.json()).toEqual({ url: 'https://checkout.stripe.test/s' })
    const form = new URLSearchParams(sent[0].body)
    expect(sent[0].url).toBe('https://api.stripe.com/v1/checkout/sessions')
    expect(sent[0].version).toBe('2025-03-31.basil')
    expect(form.get('managed_payments[enabled]')).toBe('true')
    expect(form.get('mode')).toBe('subscription')
    expect(form.get('line_items[0][price]')).toBe('price_1')
    expect(form.get('client_reference_id')).toBe('auth0|1')
    expect(form.get('subscription_data[metadata][owner]')).toBe('auth0|1')
    /* Nothing Managed Payments refuses. */
    for (const k of ['automatic_tax[enabled]', 'payment_method_types[0]', 'tax_id_collection[enabled]']) expect(form.has(k)).toBe(false)

    sent.length = 0
    await handleApi(post('/api/billing/checkout', {}, { authorization: 'Bearer user-token' }), { ...env, STRIPE_MANAGED_PAYMENTS: 'off' }, 'ip')
    expect(new URLSearchParams(sent[0].body).has('managed_payments[enabled]')).toBe(false)
  })

  it('refuses a webhook nobody signed', async () => {
    const env = {
      STRIPE_SECRET_KEY: 'sk', STRIPE_WEBHOOK_SECRET: 'whsec', STRIPE_PRICE_ID: 'price',
      SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service', SUPABASE_ANON_KEY: 'anon',
    }
    const calls: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(String(url))
      return new Response('{}', { status: 200 })
    })
    const r = await handleApi(
      post('/api/billing/webhook', { type: 'checkout.session.completed', data: { object: { client_reference_id: 'auth0|1' } } }, { 'stripe-signature': 't=1,v1=00' }),
      env,
      'ip',
    )
    expect(r.status).toBe(400)
    expect(calls).toEqual([])
  })
})
