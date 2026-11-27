/**
 * Drafter on a phone: one question, one answer, no tools.
 *
 * The build sheet is what `/app` is on a phone, and it cannot change a
 * build — the editor is a 3D scene and a phone is the wrong place for it.
 * So the phone's Drafter is the half that still makes sense away from a
 * desk: it reads the build out of the sheet and answers questions about
 * it. What goes where, what this part is for, what is missing, what it
 * costs to fix.
 *
 * Which is why this is its own file rather than an option on `session.ts`.
 * That module imports the tools, the tools import the part registry, the
 * solver and the geometry builder, and none of that has any business in a
 * page whose entire argument is that it does not download the editor.
 * This imports the wire types and nothing else.
 */

import { authHeaders } from './account'
import type { ChatMessage } from './protocol'
import { DRAFTER_ROUTE, isError } from './protocol'

/**
 * The build, as the model is given it.
 *
 * Written from the lists the sheet is already showing rather than from
 * the document: the sheet has resolved part names, terminal labels and
 * prices, and those are what a person asking a question about the build
 * will use the names of.
 */
export interface BuildBrief {
  name: string
  parts: { qty: number; name: string; detail: string; mpn?: string }[]
  wires: { a: string; b: string }[]
  total: number
}

const MAX_LINES = 120

function brief(b: BuildBrief): string {
  const parts = b.parts
    .slice(0, MAX_LINES)
    .map((p) => `  ${p.qty} × ${p.name}${p.detail ? ` — ${p.detail}` : ''}${p.mpn ? ` (${p.mpn})` : ''}`)
  const wires = b.wires.slice(0, MAX_LINES).map((w) => `  ${w.a} → ${w.b}`)
  return [
    `Build: ${b.name}`,
    `Parts (${b.parts.length} lines, $${b.total.toFixed(2)} total):`,
    ...parts,
    b.parts.length > MAX_LINES ? `  …and ${b.parts.length - MAX_LINES} more lines` : '',
    `Wiring (${b.wires.length}):`,
    ...wires,
    b.wires.length > MAX_LINES ? `  …and ${b.wires.length - MAX_LINES} more` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

const SYSTEM = [
  'You are Drafter, the assistant in Draftrig, answering questions about one build',
  'on a phone. You are reading a build sheet: a parts list and a wiring list.',
  '',
  'Answer only from the build below and from general electronics and construction',
  'knowledge. Be brief and technical — a few sentences, a short list where a list',
  'is the answer. Engineering notation for values (4k7, 220R, 100n).',
  '',
  'You cannot change this build: editing is on a computer. If the answer is an',
  'edit, say what to change in one line rather than offering to do it.',
  'If the build sheet does not contain what was asked, say so.',
].join('\n')

export interface AskResult {
  text?: string
  error?: string
  code?: string
}

/**
 * Ask one question about one build.
 *
 * Stateless by design: the previous questions are passed back in rather
 * than held, because a sheet is a page somebody opens from a link, reads
 * and closes, and a session that outlives it is a session nobody asked
 * for.
 */
export async function askAbout(
  build: BuildBrief,
  question: string,
  earlier: ChatMessage[] = [],
): Promise<AskResult> {
  const messages: ChatMessage[] = [
    { role: 'system', content: `${SYSTEM}\n\n${brief(build)}` },
    ...earlier,
    { role: 'user', content: question },
  ]

  let res: Response
  try {
    res = await fetch(DRAFTER_ROUTE, {
      method: 'POST',
      headers: await authHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify({ messages }),
    })
  } catch {
    return { error: 'No connection.' }
  }

  let body: unknown
  try {
    body = await res.json()
  } catch {
    return { error: `The model service answered ${res.status}.` }
  }
  if (isError(body)) {
    return {
      error:
        body.error.code === 'unconfigured'
          ? 'No model is connected to this site.'
          : body.error.message,
      code: body.error.code,
    }
  }
  const reply = body as { message?: ChatMessage }
  const content = reply.message?.content
  const text =
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content.map((p) => (p.type === 'text' ? p.text : '')).join('\n').trim()
        : ''
  return text ? { text } : { error: 'The model returned nothing.' }
}
