/**
 * The loop: ask, run what it asks for, ask again.
 *
 * It runs in the browser, which is the only place it can run. The tools
 * edit the document, the document is a store in this page, and a server
 * holding the loop would need the whole document sent to it, a copy of
 * every edit applied there, and the copy sent back — a round trip per
 * resistor to arrive at the state the page already had.
 *
 * So the server is a proxy with a key in it, and this is the part that
 * thinks. One round is: post the conversation, get a message back, and if
 * that message asks for tools, run them, append the results and post
 * again. It ends when the model answers with prose instead of a call, or
 * when the round limit stops it.
 */

import type { Account, ChatMessage, DrafterHealth, DrafterReply, ToolCall, ToolSpec } from './protocol'
import { authHeaders } from './account'
import { DRAFTER_ROUTE, isError } from './protocol'
import { runTool, specsFor, systemPrompt } from './tools'
import type { Card } from './entries'
import { compact } from './compact'

/**
 * How many times round before it is stopped.
 *
 * A circuit of a dozen parts is a dozen `add_part`s, as many `connect`s
 * and a check at the end, and the model does them a few per round — so
 * the limit has to be generous enough for real work. It is here for the
 * other case: a model that cannot satisfy itself and calls `document_state`
 * for ever, with every round costing a request.
 */
const MAX_ROUNDS = 20

export interface TurnHooks {
  /** The model said something. */
  onSay: (text: string) => void
  /** A tool ran. `line` is already written for the transcript. */
  onDid: (line: string, ok: boolean) => void
  /** A tool has something to show in the conversation, such as a part it made. */
  onCard?: (card: Card) => void
  /** The turn stopped for a reason that is not the model's answer. */
  onError: (text: string, code?: string) => void
  /** Tokens, when the service reported them. */
  onUsage?: (prompt: number, completion: number) => void
  /** The server's count of credits, after a round or a refusal. */
  onAccount?: (account: Account) => void
}

/** Is a model connected at all. The panel asks once, on open. */
export async function checkHealth(): Promise<DrafterHealth> {
  try {
    const r = await fetch(DRAFTER_ROUTE, { headers: { accept: 'application/json' } })
    if (!r.ok) return { configured: false, model: '' }
    return (await r.json()) as DrafterHealth
  } catch {
    return { configured: false, model: '' }
  }
}

async function post(
  messages: ChatMessage[],
  tools: ToolSpec[],
  model?: string,
): Promise<DrafterReply | { error: string; code?: string; account?: Account }> {
  let res: Response
  try {
    res = await fetch(DRAFTER_ROUTE, {
      method: 'POST',
      headers: await authHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify({ messages, tools, model }),
    })
  } catch {
    return { error: 'The editor could not reach the model service.' }
  }
  let body: unknown
  try {
    body = await res.json()
  } catch {
    return { error: `The model service answered ${res.status} with no body.` }
  }
  if (isError(body)) return { error: body.error.message, code: body.error.code, account: body.account }
  if (!res.ok) return { error: `The model service answered ${res.status}.` }
  return body as DrafterReply
}

/**
 * What a message's content is, as text.
 *
 * Replies come back as a string most of the time and as parts when the
 * model has been handed an image, and a panel that only reads the first
 * shape silently shows nothing for the second.
 */
function textOf(content: ChatMessage['content']): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((p) => (p.type === 'text' ? p.text : ''))
      .filter(Boolean)
      .join('\n')
      .trim()
  }
  return ''
}

/**
 * Run one turn to its end.
 *
 * `history` is everything the model should see, without the system
 * message — this adds that, so a conversation kept by the caller never
 * holds a stale copy of the brief. What comes back is the messages to
 * append to that history: the assistant's calls, the tool results, and
 * its final answer, which together are what makes the next turn aware of
 * what it already built.
 */
export async function runTurn(
  history: ChatMessage[],
  hooks: TurnHooks,
  opts: { model?: string; agent?: string } = {},
): Promise<ChatMessage[]> {
  const added: ChatMessage[] = []
  /*
   * The brief and the tool list both come from the agent.
   *
   * Scoping the tools is what makes an agent a rule rather than a request:
   * the one that prices a build is not asked to leave it alone, it is
   * never shown a tool that could change it. See ai/drafter/agents.
   */
  const agent = opts.agent ?? 'drafter'
  const tools = specsFor(agent)
  const system: ChatMessage = { role: 'system', content: systemPrompt(agent) }

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const reply = await post([system, ...compact(history), ...added], tools, opts.model)

    if ('error' in reply) {
      if (reply.account) hooks.onAccount?.(reply.account)
      hooks.onError(reply.error, reply.code)
      return added
    }
    if (reply.account) hooks.onAccount?.(reply.account)
    if (reply.usage) hooks.onUsage?.(reply.usage.prompt, reply.usage.completion)

    const message = reply.message
    added.push(message)

    const text = textOf(message.content)
    if (text) hooks.onSay(text)

    const calls: ToolCall[] = message.tool_calls ?? []
    if (!calls.length) return added

    /*
     * One at a time, in the order asked.
     *
     * These are edits to one document, and edits to one document are not
     * commutative: a wire cannot be run to a part that has not been placed
     * yet. Groq's models do not do parallel calls anyway, but the ordering
     * is the reason, not the limitation.
     */
    for (const call of calls) {
      const outcome = await runTool(call.function.name, call.function.arguments)
      hooks.onDid(outcome.line, outcome.ok)
      if (outcome.card) hooks.onCard?.(outcome.card)
      added.push({
        role: 'tool',
        tool_call_id: call.id,
        name: call.function.name,
        content: JSON.stringify(outcome.result).slice(0, 24_000),
      })
    }
  }

  hooks.onError(`Stopped after ${MAX_ROUNDS} rounds.`)
  return added
}
