/**
 * Drafter for the desktop program.
 *
 *   POST /api/cad/drafter   one round of a conversation, streamed. Pro only.
 *
 * The desktop program holds no model key. It signs in to the person's
 * Draftrig account in their browser and sends that account's access token
 * with each round. Everything that decides whether a round happens, and
 * what it costs, is decided here:
 *
 *   - Who is asking comes from the database, which verifies the token
 *     itself (usage.lookup). The program cannot name an account.
 *   - Only Pro is served. Admin counts as Pro; free gets 402.
 *   - Credits are set aside before the model is called and replaced with
 *     what the round cost afterwards, priced by the model that ran it.
 *   - The request to the model is built here from a short list of fields.
 *     The program sends its brief, its tools, the conversation, and a
 *     model and effort from fixed lists. Nothing else it sends reaches the
 *     API, so it cannot switch on anything billed outside the token count:
 *     server tools, fast mode, a longer cache, MCP, a region.
 *   - Every round ends inside DEADLINE_MS. The database lets a hold lapse
 *     after five minutes, and a round that outlived its hold could not be
 *     charged.
 *
 * The reply is a stream of server-sent events:
 *
 *   event: text    {"text": "..."}     words as they arrive
 *   event: done    {content, stop, model, usage, credits, account}
 *   event: error   {message, code}
 *
 * with a comment line every PING_MS, so nothing in between gives up on a
 * long silence while the model thinks.
 */

import Anthropic from '@anthropic-ai/sdk'
import type { Account, DrafterError, DrafterReply } from '../drafter/protocol'
import { lookup, reserve, settle, type UsageConfig } from './usage'

export const CAD_DRAFTER_ROUTE = '/api/cad/drafter'

/**
 * What each model costs per token against Opus 5.5, which credits are
 * counted in. A model the API reports that is not listed (a fallback that
 * appears later) is priced at UNKNOWN_PRICE, which is never too low.
 */
export const PRICE: Record<string, number> = {
  'claude-opus-5-5': 1,
  'claude-sonnet-5-5': 0.5,
  'claude-fable-5-2': 2,
  /* Targets of the refusal fallback. */
  'claude-opus-5': 1.25,
  'claude-opus-4-8': 1.25,
}
const UNKNOWN_PRICE = 2.5
/** The models the program may choose between. */
const MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-fable-5-2'])
const EFFORTS = new Set(['low', 'medium', 'high'])

/** Credits set aside for one round. */
export const CAD_HOLD = 200
const MAX_TOKENS = 32_000
const MIN_TOKENS = 1024
/** A round is stopped here: well inside the database's five-minute hold. */
export const DEADLINE_MS = 270_000
const PING_MS = 15_000
/** For a round stopped part way, how fast output is assumed to have come. */
const OUT_PER_SECOND = 80

const MAX_BODY = 2_000_000
const MAX_MESSAGES = 600
const MAX_SYSTEM = 60_000
const MAX_TOOLS = 100
const MAX_TOOL_TEXT = 8_000

export interface CadConfig {
  key?: string
  usage: UsageConfig
  /** The caller's address, for the database's own log. */
  who: string
  /** Keeps the Worker alive to settle a round whose reader went away. */
  waitUntil?: (work: Promise<unknown>) => void
}

/* ----------------------------------------------------------------- input */

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

export interface CadRequest {
  model: string
  effort: string
  system: string
  tools: { name: string; description: string; input_schema: Obj }[]
  messages: { role: 'user' | 'assistant'; content: string | Obj[] }[]
}

/** A cache marker of the caller's own could change what a token costs. */
const marked = (blocks: unknown[]): boolean =>
  blocks.some(
    (b) =>
      isObj(b) && ('cache_control' in b || (b.type === 'tool_result' && Array.isArray(b.content) && marked(b.content))),
  )

/** Check a request and keep only what may be sent on. A string is the reason it was refused. */
export function readCad(body: unknown): CadRequest | string {
  if (!isObj(body)) return 'The body must be a JSON object.'
  const { model, effort, system, tools, messages } = body
  if (typeof model !== 'string' || !MODELS.has(model)) return 'Unknown model.'
  if (typeof effort !== 'string' || !EFFORTS.has(effort)) return 'Unknown effort.'
  if (typeof system !== 'string' || system.length > MAX_SYSTEM) return 'The brief is missing or too long.'

  if (!Array.isArray(tools) || tools.length > MAX_TOOLS) return 'tools must be a list of at most 100.'
  const kept: CadRequest['tools'] = []
  for (const t of tools) {
    /* Only tools the program runs itself. A `type` would make it a server
       tool, run and billed by the API outside the token count. */
    if (!isObj(t) || 'type' in t) return 'Only the program\'s own tools can be sent.'
    if (typeof t.name !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(t.name)) return 'A tool has no usable name.'
    if (typeof t.description !== 'string' || t.description.length > MAX_TOOL_TEXT) return `Tool ${t.name} has no usable description.`
    if (!isObj(t.input_schema) || t.input_schema.type !== 'object') return `Tool ${t.name} has no usable input schema.`
    kept.push({ name: t.name, description: t.description, input_schema: t.input_schema })
  }

  if (!Array.isArray(messages) || !messages.length) return 'messages must be a non-empty list.'
  if (messages.length > MAX_MESSAGES) return 'This conversation is too long to continue. Start a new chat.'
  for (const m of messages) {
    if (!isObj(m) || (m.role !== 'user' && m.role !== 'assistant')) return 'Each message must be from the user or the assistant.'
    if (typeof m.content === 'string') continue
    if (!Array.isArray(m.content)) return 'A message has no content.'
    if (!m.content.every((b) => isObj(b) && typeof b.type === 'string')) return 'A message has a block with no type.'
    if (marked(m.content)) return 'Cache markers are set by the server.'
  }
  return { model, effort, system, tools: kept, messages: messages as CadRequest['messages'] }
}

/* --------------------------------------------------------------- credits */

type Tokens = {
  input_tokens?: number | null
  output_tokens?: number | null
  cache_read_input_tokens?: number | null
  cache_creation_input_tokens?: number | null
}
type Attempt = Tokens & { type?: string; model?: string | null }

const weigh = (u: Tokens): number =>
  (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) * 1.25 + (u.cache_read_input_tokens ?? 0) * 0.1 + (u.output_tokens ?? 0) * 5

export const priceOf = (model: string | null | undefined): number => (model && PRICE[model]) || UNKNOWN_PRICE

/**
 * What a finished round cost, in credits.
 *
 * When a request is declined and run again on a fallback model, the
 * top-level usage covers only the last attempt; `iterations` has each one.
 * Every attempt is counted, at the price of the model that ran it.
 */
export function cadCredits(usage: Tokens & { iterations?: Attempt[] | null }, model: string): number {
  const attempts = Array.isArray(usage.iterations) && usage.iterations.length ? usage.iterations : null
  const weighted = attempts
    ? attempts.reduce((n, a) => n + weigh(a) * priceOf(a.model ?? model), 0)
    : weigh(usage) * priceOf(model)
  return Math.max(1, Math.ceil(weighted / 1000))
}

/**
 * What a round stopped part way cost, near enough. The input is known
 * from the start of the stream; output is not reported until the end, and
 * thinking streams nothing visible, so it is taken from the time spent.
 */
export function stoppedCredits(usage: Tokens | undefined, model: string, seconds: number, maxTokens: number): number {
  if (!usage) return 0
  const out = Math.min(maxTokens, Math.max(usage.output_tokens ?? 0, Math.ceil(seconds * OUT_PER_SECOND)))
  return Math.max(1, Math.ceil((weigh({ ...usage, output_tokens: out }) * priceOf(model)) / 1000))
}

/** How long a reply may be, given the credits granted for it. */
export const cadTokensFor = (granted: number, model: string): number =>
  Math.max(MIN_TOKENS, Math.min(MAX_TOKENS, Math.floor((granted * 1000) / (5 * priceOf(model)))))

/* ------------------------------------------------------------- the reply */

type Block = Obj & { type: string }
type Event = Obj & { type: string }

/**
 * Puts a streamed reply back together.
 *
 * The SDK's stream helper does this too, but to offer a partial object it
 * re-reads a tool call's whole input on every fragment: quadratic in the
 * length of the call. A Worker pays for CPU, and one long drawing cost
 * about a second of it that way. Nothing here needs the partial object,
 * so each input is read once, when its block ends.
 */
export function assembler(onText: (text: string) => void) {
  let msg: Obj | null = null
  const content: Block[] = []
  const json = new Map<number, string>()
  return {
    /** The message so far: who is answering and the input it was charged. Null before the stream opened. */
    get message(): Obj | null {
      return msg
    },
    take(ev: Event): void {
      const i = typeof ev.index === 'number' ? ev.index : -1
      switch (ev.type) {
        case 'message_start':
          msg = { ...(ev.message as Obj) }
          content.length = 0
          break
        case 'content_block_start':
          if (i >= 0) content[i] = { ...(ev.content_block as Block) }
          break
        case 'content_block_delta': {
          const b = content[i]
          const d = ev.delta as Obj
          if (!b || !isObj(d)) break
          if (d.type === 'text_delta') {
            b.text = String(b.text ?? '') + String(d.text ?? '')
            onText(String(d.text ?? ''))
          } else if (d.type === 'input_json_delta') json.set(i, (json.get(i) ?? '') + String(d.partial_json ?? ''))
          else if (d.type === 'thinking_delta') b.thinking = String(b.thinking ?? '') + String(d.thinking ?? '')
          else if (d.type === 'signature_delta') b.signature = d.signature
          else if (d.type === 'citations_delta') b.citations = [...(Array.isArray(b.citations) ? b.citations : []), d.citation]
          break
        }
        case 'content_block_stop': {
          const raw = json.get(i)
          if (raw !== undefined && content[i]) {
            /* A call cut off at the token limit is not valid JSON; the
               program does not run calls from a reply that was cut off. */
            try {
              content[i].input = raw ? JSON.parse(raw) : {}
            } catch {
              content[i].input = {}
            }
            json.delete(i)
          }
          break
        }
        case 'message_delta': {
          if (!msg) break
          if (isObj(ev.delta)) Object.assign(msg, ev.delta)
          if (isObj(ev.usage)) {
            const fresh = Object.fromEntries(Object.entries(ev.usage).filter(([, v]) => v !== null && v !== undefined))
            msg.usage = { ...(isObj(msg.usage) ? msg.usage : {}), ...fresh }
          }
          break
        }
      }
    },
    /** The whole reply, once the stream has ended. */
    final(): Obj & { content: Block[]; usage: Obj; model: string; stop_reason: string | null } {
      if (!msg) throw new Error('The model sent nothing.')
      return {
        ...msg,
        content: content.filter(Boolean),
        usage: isObj(msg.usage) ? msg.usage : {},
        model: String(msg.model ?? ''),
        stop_reason: typeof msg.stop_reason === 'string' ? msg.stop_reason : null,
      }
    },
  }
}

/* ----------------------------------------------------------------- route */

const json = (body: unknown, status: number): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })

const fail = (message: string, status: number, code?: DrafterError['error']['code'], account?: Account): Response =>
  json({ error: { message, ...(code ? { code } : {}) }, ...(account ? { account } : {}) } satisfies DrafterError, status)

const when = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })

function upstreamError(err: unknown, timedOut: boolean): DrafterError['error'] {
  if (timedOut) {
    return { message: 'That step ran longer than four and a half minutes and was stopped. Ask for less at once.', code: 'timeout' }
  }
  if (err instanceof Anthropic.RateLimitError) return { message: 'Drafter is busy. Try again in a moment.', code: 'rate_limited' }
  if (err instanceof Anthropic.BadRequestError) return { message: err.message, code: 'bad_request' }
  if (err instanceof Anthropic.APIError && err.status === 529) return { message: 'Drafter is overloaded. Try again in a moment.', code: 'rate_limited' }
  if (err instanceof Anthropic.APIError) return { message: `The model service returned ${err.status ?? 'an error'}.`, code: 'upstream' }
  return { message: 'The model could not be reached.', code: 'upstream' }
}

export async function cadRound(request: Request, bearer: string | null, cfg: CadConfig): Promise<Response> {
  if (!cfg.key) return fail('Drafter is not connected on this server.', 503, 'unconfigured')
  /* Asked first, so an anonymous request costs one header read. */
  if (!bearer) return fail('Sign in to Draftrig to use Drafter.', 401, 'signin')

  const length = Number(request.headers.get('content-length') ?? 0)
  if (length > MAX_BODY) return fail('Request too large.', 413, 'bad_request')
  const raw = await request.text()
  if (raw.length > MAX_BODY) return fail('Request too large.', 413, 'bad_request')
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return fail('Body is not JSON.', 400, 'bad_request')
  }
  const req = readCad(parsed)
  if (typeof req === 'string') return fail(req, 400, 'bad_request')

  const found = await lookup(bearer, cfg.who, cfg.usage)
  if (!found.ok) {
    return found.reason === 'signin'
      ? fail('Your sign-in has ended. Sign in to Draftrig again.', 401, 'signin')
      : fail('Your account could not be checked. Try again in a moment.', 503, 'upstream')
  }
  if (found.account.plan !== 'pro') {
    return fail('Drafter in the desktop program comes with Draftrig Pro.', 402, 'subscription', found.account)
  }
  const outOf = (account: Account): Response =>
    fail(`You have used this month's Pro credits. They reset on ${when(account.resets)}.`, 402, 'no_credits', account)
  if (found.account.used >= found.account.limit) return outOf(found.account)

  const held = await reserve(found.sub, cfg.who, cfg.usage, CAD_HOLD)
  if (!held.ok) {
    if (held.reason === 'no_credits') return outOf(held.account ?? found.account)
    if (held.reason === 'busy') return fail('Drafter is already working on something for this account.', 429, 'rate_limited')
    if (held.reason === 'budget') return fail('Drafter has reached its limit for today, for everyone. It is back tomorrow.', 503, 'upstream')
    return fail('Your account could not be checked. Try again in a moment.', 503, 'upstream')
  }

  const maxTokens = cadTokensFor(held.granted, req.model)
  const params = {
    model: req.model,
    max_tokens: maxTokens,
    /* The brief and the tools are the same every round and most of the
       request: the marker on the system block caches both, the top-level
       one caches the conversation so far. */
    cache_control: { type: 'ephemeral' },
    output_config: { effort: req.effort },
    /* A request a safety classifier declines is run again on a fallback
       model inside the same call, instead of ending the turn. */
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: [{ type: 'text', text: req.system, cache_control: { type: 'ephemeral' } }],
    ...(req.tools.length ? { tools: req.tools.map((t) => ({ ...t, eager_input_streaming: true })) } : {}),
    messages: req.messages,
  }

  const enc = new TextEncoder()
  /* Held in an object: the stream hands its controller over in a callback. */
  const sink: { out: ReadableStreamDefaultController<Uint8Array> | null } = { out: null }
  let gone = false
  const upstream = new AbortController()
  const write = (chunk: string): void => {
    if (gone || !sink.out) return
    try {
      sink.out.enqueue(enc.encode(chunk))
    } catch {
      gone = true
    }
  }
  const emit = (event: string, data: unknown): void => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      sink.out = c
    },
    /* The program stopped the round, or went away: stop paying for it. */
    cancel() {
      gone = true
      upstream.abort()
    },
  })

  const work = (async () => {
    let timedOut = false
    let settled = false
    let firstByte = 0
    const deadline = setTimeout(() => {
      timedOut = true
      upstream.abort()
    }, DEADLINE_MS)
    const ping = setInterval(() => write(': ping\n\n'), PING_MS)
    const client = new Anthropic({ apiKey: cfg.key, maxRetries: 0, timeout: DEADLINE_MS })
    const reply = assembler((text) => emit('text', { text }))
    try {
      const stream = await client.beta.messages.create(
        { ...(params as unknown as Anthropic.Beta.Messages.MessageCreateParamsStreaming), stream: true },
        { signal: upstream.signal },
      )
      for await (const ev of stream) {
        if (!firstByte) firstByte = Date.now()
        reply.take(ev as unknown as Event)
      }
      const msg = reply.final()
      const credits = cadCredits(msg.usage as Parameters<typeof cadCredits>[0], msg.model)
      const u = msg.usage as Tokens
      const usage: DrafterReply['usage'] = {
        prompt: u.input_tokens ?? 0,
        completion: u.output_tokens ?? 0,
        cacheRead: u.cache_read_input_tokens ?? 0,
        cacheWrite: u.cache_creation_input_tokens ?? 0,
      }
      const after = await settle(held.hold, cfg.who, credits, { model: msg.model, usage }, cfg.usage)
      settled = true
      emit('done', {
        content: msg.content,
        stop: msg.stop_reason,
        model: msg.model,
        usage,
        credits,
        account: after ?? { ...held.account, used: found.account.used + credits },
      })
    } catch (err) {
      /* Stopped or failed part way: charge for what was used, if anything
         was. An error before the stream opened used nothing. */
      const snap = reply.message
      const model = String(snap?.model ?? req.model)
      const credits = snap && firstByte ? stoppedCredits(snap.usage as Tokens, model, (Date.now() - firstByte) / 1000, maxTokens) : 0
      const after = await settle(held.hold, cfg.who, credits, { model }, cfg.usage)
      settled = true
      if (!gone) emit('error', { ...upstreamError(err, timedOut), account: after ?? undefined })
    } finally {
      clearTimeout(deadline)
      clearInterval(ping)
      /* No way out leaves a hold behind. */
      if (!settled) await settle(held.hold, cfg.who, 0, {}, cfg.usage)
      if (!gone) {
        try {
          sink.out?.close()
        } catch {
          /* Already closed by the reader. */
        }
      }
    }
  })()
  cfg.waitUntil?.(work)

  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' },
  })
}
