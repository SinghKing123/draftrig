/**
 * The Claude call.
 *
 * The browser's loop speaks the chat-completions shapes in
 * `drafter/protocol` (it was written against Groq), so this translates in
 * both directions: their messages and tools into the Messages API on the
 * way out, Claude's content blocks into one assistant message on the way
 * back.
 *
 * One thing does not survive a translation, so it is not translated.
 * Claude's reply can carry thinking blocks, and those have to be sent back
 * exactly as they arrived or the next request is refused. The reply
 * therefore carries its own content verbatim in `native`, the browser
 * keeps it without reading it, and when that message comes round again it
 * is used as it stands.
 *
 * Runtime-agnostic, like the Groq module beside it: handed the key, and
 * touches nothing a Worker and Node do not both have.
 */

import Anthropic from '@anthropic-ai/sdk'
import type { ChatMessage, DrafterError, DrafterReply, DrafterRequest } from '../drafter/protocol'

/** The model, unless `ANTHROPIC_MODEL` names another. */
export const CLAUDE_MODEL = 'claude-opus-5-5'

const MAX_TOKENS = 16_000
const TIMEOUT_MS = 180_000

export interface ClaudeConfig {
  key: string
  model?: string
  /** A lower ceiling on the reply, when the account has little left. */
  maxTokens?: number
}

const json = (body: unknown, status: number): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })

const fail = (message: string, status: number, code?: DrafterError['error']['code']): Response =>
  json({ error: { message, ...(code ? { code } : {}) } } satisfies DrafterError, status)

/** The model name comes from the deployment, never from the request: the
    caller does not get to choose what a turn costs. */
export const claudeModel = (cfg: { model?: string }): string =>
  cfg.model && /^claude-[a-z0-9-]{3,60}$/.test(cfg.model) ? cfg.model : CLAUDE_MODEL

type Block = Record<string, unknown>

/** `data:image/png;base64,...` or a plain URL, as an image block. */
function image(url: string): Block | null {
  const m = /^data:(image\/(?:png|jpeg|gif|webp));base64,(.+)$/s.exec(url)
  if (m) return { type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } }
  if (/^https:\/\//.test(url)) return { type: 'image', source: { type: 'url', url } }
  return null
}

function userBlocks(content: ChatMessage['content']): Block[] {
  if (typeof content === 'string') return content ? [{ type: 'text', text: content }] : []
  const out: Block[] = []
  for (const part of content ?? []) {
    if (part.type === 'text') {
      if (part.text) out.push({ type: 'text', text: part.text })
    } else {
      const block = image(part.image_url.url)
      if (block) out.push(block)
    }
  }
  return out
}

function assistantBlocks(m: ChatMessage): Block[] {
  if (Array.isArray(m.native) && m.native.length) return m.native as Block[]
  const out: Block[] = []
  const text = typeof m.content === 'string' ? m.content : userBlocks(m.content).map((b) => b.text).join('\n')
  if (text) out.push({ type: 'text', text })
  for (const call of m.tool_calls ?? []) {
    let input: unknown = {}
    try {
      input = JSON.parse(call.function.arguments || '{}')
    } catch {
      /* A call the other provider wrote badly is still a call that
         happened; it goes back with no arguments rather than not at all. */
    }
    out.push({ type: 'tool_use', id: call.id, name: call.function.name, input })
  }
  return out
}

/**
 * Their conversation as ours.
 *
 * The one structural difference is tool results. There, each is a message
 * of its own; here, every result for one assistant turn has to arrive
 * together in the single user message that follows it.
 */
export function toClaude(messages: ChatMessage[]): { system: string; turns: { role: 'user' | 'assistant'; content: Block[] }[] } {
  let system = ''
  const turns: { role: 'user' | 'assistant'; content: Block[] }[] = []
  for (const m of messages) {
    if (m.role === 'system') {
      const text = typeof m.content === 'string' ? m.content : ''
      system = system ? `${system}\n\n${text}` : text
    } else if (m.role === 'assistant') {
      const content = assistantBlocks(m)
      if (content.length) turns.push({ role: 'assistant', content })
    } else {
      const content: Block[] =
        m.role === 'tool'
          ? [{ type: 'tool_result', tool_use_id: m.tool_call_id ?? '', content: typeof m.content === 'string' ? m.content : '' }]
          : userBlocks(m.content)
      if (!content.length) continue
      const last = turns[turns.length - 1]
      if (last && last.role === 'user') last.content.push(...content)
      else turns.push({ role: 'user', content })
    }
  }
  return { system, turns }
}

/** Claude's content blocks as the one assistant message the loop expects. */
export function fromClaude(content: Block[]): ChatMessage {
  const text = content
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text as string)
    .join('\n')
    .trim()
  const calls = content
    .filter((b) => b.type === 'tool_use')
    .map((b) => ({
      id: String(b.id),
      type: 'function' as const,
      function: { name: String(b.name), arguments: JSON.stringify(b.input ?? {}) },
    }))
  return {
    role: 'assistant',
    content: text || null,
    ...(calls.length ? { tool_calls: calls } : {}),
    native: content,
  }
}

/** One round: forward the conversation, return Claude's message. */
export async function completeClaude(body: DrafterRequest, cfg: ClaudeConfig): Promise<Response> {
  const client = new Anthropic({ apiKey: cfg.key, maxRetries: 1, timeout: TIMEOUT_MS })
  const model = claudeModel(cfg)
  const { system, turns } = toClaude(body.messages)
  if (!turns.length) return fail('There is nothing to answer.', 400, 'bad_request')

  const tools = (body.tools ?? []).map((t) => ({
    name: t.function.name,
    description: t.function.description,
    input_schema: t.function.parameters,
  }))

  try {
    /*
     * The brief and the tool list are the same on every round of every
     * turn, and they are most of the request. Marking the end of the
     * system block caches both (tools render before it), and the
     * top-level marker caches the conversation so far, so a round pays in
     * full only for what is new since the last one.
     */
    const params = {
      model,
      max_tokens: Math.min(MAX_TOKENS, cfg.maxTokens ?? MAX_TOKENS),
      cache_control: { type: 'ephemeral' },
      output_config: { effort: 'medium' },
      /* A request a safety classifier declines is re-run on a fallback
         model inside the same call, instead of ending the turn. */
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      ...(system ? { system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }] } : {}),
      ...(tools.length ? { tools } : {}),
      messages: turns,
    }
    const res = await client.beta.messages.create(
      params as unknown as Anthropic.Beta.Messages.MessageCreateParamsNonStreaming,
    )

    if (res.stop_reason === 'refusal') {
      return fail('Drafter declined that request. Try asking another way.', 200, 'refused')
    }

    const content = res.content as unknown as Block[]
    const finish =
      res.stop_reason === 'tool_use' ? 'tool_calls' : res.stop_reason === 'max_tokens' ? 'length' : 'stop'
    const u = res.usage
    const reply: DrafterReply = {
      message: fromClaude(content),
      finish,
      model: res.model,
      usage: {
        prompt: u.input_tokens ?? 0,
        completion: u.output_tokens ?? 0,
        cacheRead: u.cache_read_input_tokens ?? 0,
        cacheWrite: u.cache_creation_input_tokens ?? 0,
      },
    }
    return json(reply, 200)
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) {
      return fail('The model key was not accepted. Check ANTHROPIC_API_KEY.', 502, 'upstream')
    }
    if (err instanceof Anthropic.RateLimitError) {
      return fail('The model is busy. Try again in a moment.', 429, 'rate_limited')
    }
    if (err instanceof Anthropic.APIConnectionTimeoutError) {
      return fail('The model did not answer in time.', 504, 'timeout')
    }
    if (err instanceof Anthropic.BadRequestError) {
      return fail(err.message, 400, 'bad_request')
    }
    if (err instanceof Anthropic.APIError) {
      return fail(`The model service returned ${err.status ?? 'an error'}.`, 502, 'upstream')
    }
    return fail('The model could not be reached.', 502, 'upstream')
  }
}
