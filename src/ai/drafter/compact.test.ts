import { describe, expect, it } from 'vitest'
import { compact } from './compact'
import type { ChatMessage } from './protocol'

const call = (id: string, name: string) => ({ id, type: 'function' as const, function: { name, arguments: '{}' } })
const tool = (id: string, name: string): ChatMessage => ({ role: 'tool', tool_call_id: id, name, content: '{"ok":true}' })

/** One finished turn: a search, three parts and two wires, then a reply. */
function turn(ask: string, n: number): ChatMessage[] {
  return [
    { role: 'user', content: ask },
    { role: 'assistant', content: null, tool_calls: [call(`s${n}`, 'search_parts')], native: [{ type: 'tool_use' }] },
    tool(`s${n}`, 'search_parts'),
    { role: 'assistant', content: 'Placing it.', tool_calls: [1, 2, 3].map((i) => call(`a${n}${i}`, 'add_part')) },
    ...[1, 2, 3].map((i) => tool(`a${n}${i}`, 'add_part')),
    { role: 'assistant', content: null, tool_calls: [call(`c${n}1`, 'connect'), call(`c${n}2`, 'connect')] },
    tool(`c${n}1`, 'connect'),
    tool(`c${n}2`, 'connect'),
    { role: 'assistant', content: `Built ${ask}.` },
  ]
}

describe('what goes back to the model', () => {
  it('sends a first request untouched', () => {
    const h: ChatMessage[] = [{ role: 'user', content: 'a motion simulator' }]
    expect(compact(h)).toBe(h)
  })

  it('sends each finished turn as the request, one line of tools, and the reply', () => {
    const h = [...turn('a rig', 1), ...turn('a cabinet', 2), { role: 'user' as const, content: 'now a third' }]
    const out = compact(h)
    expect(out.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user'])
    expect(out[1].content).toBe('(Tools used: search_parts, add_part ×3, connect ×2.)\n\nPlacing it.\n\nBuilt a rig.')
    expect(out.some((m) => m.role === 'tool' || m.tool_calls || m.native)).toBe(false)
    expect(out[4]).toEqual({ role: 'user', content: 'now a third' })
    /* 23 messages become 5, and stay that few however many tools a turn used. */
    expect(h.length).toBe(23)
  })

  it('keeps the turn in progress whole', () => {
    const live = turn('a router', 9)
    const h = [...turn('a rig', 1), ...live]
    const out = compact(h)
    expect(out.slice(2)).toEqual(live)
  })

  it('keeps a turn that ended without a reply, and drops earlier pictures', () => {
    const h: ChatMessage[] = [
      { role: 'user', content: [{ type: 'text', text: 'like this' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] },
      { role: 'user', content: 'try again' },
    ]
    const out = compact(h)
    expect(out[0].content).toEqual([{ type: 'text', text: 'like this' }, { type: 'text', text: '[A picture was attached here.]' }])
    expect(out[1]).toBe(h[1])
  })
})
