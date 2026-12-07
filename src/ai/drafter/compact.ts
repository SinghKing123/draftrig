import type { ChatMessage } from './protocol'

/**
 * Earlier turns, as the model needs them.
 *
 * Every tool call and every tool result is a message of its own, and the
 * whole conversation goes back to the server with every round. Sent in full,
 * two or three requests for a build of any size come to hundreds of messages:
 * past the server's cap, and every round pays again for every search and
 * every wire of the turns before it.
 *
 * So a finished turn goes back as what was asked, one line naming the tools
 * it used, and what was said. The document is the record of what was built,
 * and `document_state` reads it. The turn in progress goes back whole,
 * because its tool results are what the next round works from.
 *
 * Only what is sent is shortened. The chat keeps the full history, which is
 * what undo rewinds.
 */
export function compact(history: ChatMessage[]): ChatMessage[] {
  /* The turn in progress starts at the last thing the user said. */
  let start = -1
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].role === 'user') {
      start = i
      break
    }
  }
  if (start <= 0) return history

  const out: ChatMessage[] = []
  let used = new Map<string, number>()
  let said: string[] = []
  const close = (): void => {
    const tools = [...used].map(([name, n]) => (n > 1 ? `${name} ×${n}` : name))
    const lines = [...(tools.length ? [`(Tools used: ${tools.join(', ')}.)`] : []), ...said]
    if (lines.length) out.push({ role: 'assistant', content: lines.join('\n\n') })
    used = new Map()
    said = []
  }

  for (const m of history.slice(0, start)) {
    if (m.role === 'user') {
      close()
      out.push(withoutPictures(m))
    } else if (m.role === 'assistant') {
      for (const call of m.tool_calls ?? []) used.set(call.function.name, (used.get(call.function.name) ?? 0) + 1)
      const text = textOf(m)
      if (text) said.push(text)
    }
    /* A finished turn's tool results, and anything else, are left out. */
  }
  close()
  return [...out, ...history.slice(start)]
}

function textOf(m: ChatMessage): string {
  if (typeof m.content === 'string') return m.content.trim()
  return (m.content ?? [])
    .map((p) => (p.type === 'text' ? p.text : ''))
    .join('\n')
    .trim()
}

/** A picture from an earlier turn costs as much every round as it did the first time. */
function withoutPictures(m: ChatMessage): ChatMessage {
  if (!Array.isArray(m.content) || !m.content.some((p) => p.type !== 'text')) return m
  return {
    ...m,
    content: m.content.map((p) => (p.type === 'text' ? p : { type: 'text' as const, text: '[A picture was attached here.]' })),
  }
}
