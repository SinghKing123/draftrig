/**
 * The Groq call, and the only place a key is ever held.
 *
 * Runtime-agnostic on purpose. Two things serve `/api/drafter` — a
 * Cloudflare Worker in production, a Vite middleware on localhost — and a
 * key proxy written twice is a key proxy with two sets of limits, one of
 * which is the one nobody tested. So both call this, it touches nothing
 * but `fetch`, `Request` and `Response`, and it is handed the key rather
 * than looking for one.
 *
 * Why a proxy at all: the site ships as a static bundle. A key put in it
 * is a key published, and a key published is a key spent — so the browser
 * never sees one. It posts a conversation here, this adds the
 * authorisation header, and what comes back is the model's reply.
 *
 * What this deliberately does not do is hold the conversation. The
 * document being edited is in the browser, the tools run against it there,
 * and a server that kept its own copy of the transcript would be a second
 * source of truth for a document it cannot see.
 */

import type { DrafterError, DrafterHealth, DrafterReply } from '../drafter/protocol'
import { DEFAULT_MODEL } from '../drafter/protocol'

const GROQ = 'https://api.groq.com/openai/v1'

/** Bigger than any real turn, small enough that a loop cannot fill a log. */
const MAX_BODY = 2_000_000
/*
 * One turn of a big build can be several hundred tool calls, each a message
 * of its own. Earlier turns arrive shortened (see ai/drafter/compact), and
 * MAX_BODY is what bounds the size; this only stops something runaway.
 */
const MAX_MESSAGES = 600
/** Groq is fast; a turn that has not answered in this long has gone wrong. */
const TIMEOUT_MS = 60_000

export interface GroqConfig {
  /** The secret. Absent is a normal state: the site answers `unconfigured`. */
  key?: string
  /** Overrides DEFAULT_MODEL for this deployment. */
  model?: string
}

const json = (body: unknown, status: number): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })

const fail = (message: string, status: number, code?: DrafterError['error']['code']): Response =>
  json({ error: { message, ...(code ? { code } : {}) } } satisfies DrafterError, status)

/**
 * Why the key cannot be read here.
 *
 * It is passed in because the two runtimes keep it in different places —
 * `env` on a Worker, the process environment under Vite — and because a
 * module that reaches for a global secret is a module that behaves
 * differently depending on who imported it.
 */
export const unconfigured = (): Response =>
  fail(
    'No model is connected. Set GROQ_API_KEY to use Drafter.',
    503,
    'unconfigured',
  )

/* ------------------------------------------------------------------ */
/* GET: does this work                                                 */
/* ------------------------------------------------------------------ */

/**
 * What the panel asks before it offers to do anything.
 *
 * It answers two questions a person setting this up has, and in a
 * deployment the second is the one that bites: whether a key is present,
 * and which models that key can actually see. Groq's lineup moves, a
 * model id in a constant goes stale, and the failure that causes arrives
 * as a 404 from the completions endpoint halfway through a sentence.
 */
export async function health(cfg: GroqConfig): Promise<Response> {
  const model = cfg.model || DEFAULT_MODEL
  if (!cfg.key) return json({ configured: false, model } satisfies DrafterHealth, 200)

  try {
    const r = await fetch(`${GROQ}/models`, {
      headers: { authorization: `Bearer ${cfg.key}` },
      signal: AbortSignal.timeout(10_000),
    })
    if (!r.ok) return json({ configured: true, model } satisfies DrafterHealth, 200)
    const body = (await r.json()) as { data?: { id?: string }[] }
    const models = (body.data ?? [])
      .map((m) => m.id)
      .filter((id): id is string => typeof id === 'string')
      .sort()
    return json({ configured: true, model, models } satisfies DrafterHealth, 200)
  } catch {
    /* A key that is present but cannot be checked is still a key: say
       configured, and let the first real turn report what is wrong. */
    return json({ configured: true, model } satisfies DrafterHealth, 200)
  }
}

/* ------------------------------------------------------------------ */
/* POST: one round of the conversation                                 */
/* ------------------------------------------------------------------ */

/**
 * Forward one turn and return the model's message.
 *
 * One round, not the loop. The loop belongs to the browser because the
 * tools do: the model asks for `add_part`, the document that part goes
 * into is in a store in the page, and a server running the loop would
 * have to be sent the whole document, edit a copy of it, and send the
 * copy back — which is a worse design wearing a diff.
 */
export async function complete(request: Request, cfg: GroqConfig): Promise<Response> {
  if (!cfg.key) return unconfigured()

  const raw = await request.text()
  if (raw.length > MAX_BODY) return fail('Request too large.', 413, 'bad_request')

  let body: Record<string, unknown>
  try {
    body = JSON.parse(raw) as Record<string, unknown>
  } catch {
    return fail('Body is not JSON.', 400, 'bad_request')
  }

  const messages = body.messages
  if (!Array.isArray(messages) || messages.length === 0) {
    return fail('messages must be a non-empty array.', 400, 'bad_request')
  }
  if (messages.length > MAX_MESSAGES) {
    return fail(`A turn may not exceed ${MAX_MESSAGES} messages.`, 400, 'bad_request')
  }

  /*
   * The model id is taken from the request but not trusted from it.
   *
   * A caller may ask for a different Groq model — a vision model for an
   * attached photograph, a smaller one for speed — and that is a legitimate
   * thing for the panel to decide. What it may not do is point this proxy
   * at some other host's model name, so the value has to look like a Groq
   * model id and nothing else.
   */
  const asked = typeof body.model === 'string' ? body.model : ''
  const model = /^[a-z0-9][a-z0-9._/-]{2,80}$/i.test(asked) ? asked : cfg.model || DEFAULT_MODEL

  const payload = {
    model,
    messages,
    tools: Array.isArray(body.tools) && body.tools.length ? body.tools : undefined,
    tool_choice: Array.isArray(body.tools) && body.tools.length ? 'auto' : undefined,
    temperature: typeof body.temperature === 'number' ? body.temperature : 0.2,
    /* Parallel tool calls are not supported by the GPT-OSS models on Groq,
       and asking for them makes the request invalid rather than slower. */
    parallel_tool_calls: false,
    stream: false,
  }

  let upstream: Response
  try {
    upstream = await fetch(`${GROQ}/chat/completions`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${cfg.key}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (err) {
    const timeout = err instanceof Error && err.name === 'TimeoutError'
    return timeout
      ? fail('The model did not answer in time.', 504, 'timeout')
      : fail('The model could not be reached.', 502, 'upstream')
  }

  if (!upstream.ok) {
    /*
     * Pass the reason through, never the request.
     *
     * Groq's errors are the useful kind — a model id that no longer
     * exists, a context window overrun, a rate limit with a retry time —
     * and swallowing them leaves a panel that can only say "it failed".
     * The text is theirs; the key is not in it, and nothing else from this
     * side of the call goes back either.
     */
    const detail = await upstream.text().catch(() => '')
    let message = `The model service returned ${upstream.status}.`
    try {
      const parsed = JSON.parse(detail) as { error?: { message?: string } }
      if (parsed.error?.message) message = parsed.error.message
    } catch {
      if (detail && detail.length < 400) message = detail
    }
    const code = upstream.status === 429 ? 'rate_limited' : 'upstream'
    return fail(message, upstream.status === 429 ? 429 : 502, code)
  }

  const data = (await upstream.json()) as {
    choices?: { message?: unknown; finish_reason?: string }[]
    usage?: { prompt_tokens?: number; completion_tokens?: number }
    model?: string
  }
  const choice = data.choices?.[0]
  if (!choice?.message) return fail('The model returned nothing.', 502, 'upstream')

  const reply: DrafterReply = {
    message: choice.message as DrafterReply['message'],
    finish: choice.finish_reason ?? null,
    model: data.model ?? model,
    usage: data.usage
      ? {
          prompt: data.usage.prompt_tokens ?? 0,
          completion: data.usage.completion_tokens ?? 0,
        }
      : undefined,
  }
  return json(reply, 200)
}

/* ------------------------------------------------------------------ */
/* A limit, so one visitor cannot spend the whole key                  */
/* ------------------------------------------------------------------ */

const WINDOW_MS = 60_000
const PER_WINDOW = 30

const seen = new Map<string, number[]>()

/**
 * Turns per minute per caller, counted in memory.
 *
 * Honest about what this is: a Worker isolate is not the only isolate, and
 * a dev server is not the internet, so this stops a runaway loop and a
 * single impatient tab rather than a determined person with a script. The
 * real limit for a public deployment is a KV or Durable Object counter, or
 * Cloudflare's own rate-limiting binding, and it belongs in wrangler.jsonc
 * rather than here. This is the floor, not the ceiling — and a floor that
 * costs nothing is worth having before the first time somebody finds the
 * endpoint.
 */
export function overLimit(who: string): boolean {
  const now = Date.now()
  const hits = (seen.get(who) ?? []).filter((t) => now - t < WINDOW_MS)
  hits.push(now)
  seen.set(who, hits)
  /* The map is per-isolate and isolates are short-lived, but a long-lived
     one serving many callers should not grow for ever. */
  if (seen.size > 2000) {
    for (const [k, v] of seen) if (!v.some((t) => now - t < WINDOW_MS)) seen.delete(k)
  }
  return hits.length > PER_WINDOW
}

export const rateLimited = (): Response =>
  fail('Too many requests. Wait a minute.', 429, 'rate_limited')
