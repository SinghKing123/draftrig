/**
 * What changed by hand.
 *
 * The canvas can be edited while a conversation is open: a part dragged,
 * a value typed, a wire pulled. The agent did none of that and has no way
 * to know, so its next turn would be built on a document that is no
 * longer there. This reads two documents and says what is different, in
 * the words the transcript already uses, and that is sent along with the
 * next request.
 */

import type { Doc } from '@/state/doc'

const near = (a: number[], b: number[]): boolean => a.every((v, i) => Math.abs(v - b[i]) < 0.05)

const list = (names: string[]): string =>
  names.length <= 4 ? names.join(', ') : `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`

export function describeEdits(before: Doc, after: Doc): string[] {
  if (before === after) return []
  const out: string[] = []
  const added: string[] = []
  const removed: string[] = []
  const moved: string[] = []
  const turned: string[] = []

  for (const id of after.order) {
    const now = after.instances[id]
    const was = before.instances[id]
    if (!now) continue
    if (!was) {
      added.push(now.name)
      continue
    }
    if (!near(was.pos, now.pos)) moved.push(now.name)
    if (!near(was.rot, now.rot)) turned.push(now.name)
    if (was.name !== now.name) out.push(`renamed ${was.name} to ${now.name}`)
    for (const key of new Set([...Object.keys(was.params), ...Object.keys(now.params)])) {
      if (was.params[key] === now.params[key]) continue
      const value = now.params[key]
      /* A sketch is a page of source; its change is said, not quoted. */
      const shown = typeof value === 'string' && value.length > 40 ? 'edited' : String(value)
      out.push(`set ${now.name} ${key} to ${shown}`)
    }
    if (Boolean(was.hidden) !== Boolean(now.hidden)) out.push(`${now.hidden ? 'hid' : 'showed'} ${now.name}`)
  }
  for (const id of before.order) if (!after.instances[id] && before.instances[id]) removed.push(before.instances[id].name)

  let wiresIn = 0
  let wiresOut = 0
  for (const id of Object.keys(after.connections)) if (!before.connections[id]) wiresIn++
  for (const id of Object.keys(before.connections)) if (!after.connections[id]) wiresOut++

  const lines: string[] = []
  if (added.length) lines.push(`added ${list(added)}`)
  if (removed.length) lines.push(`removed ${list(removed)}`)
  if (moved.length) lines.push(`moved ${list(moved)}`)
  if (turned.length) lines.push(`turned ${list(turned)}`)
  lines.push(...out)
  if (wiresIn) lines.push(`ran ${wiresIn} ${wiresIn === 1 ? 'wire' : 'wires'}`)
  if (wiresOut) lines.push(`pulled ${wiresOut} ${wiresOut === 1 ? 'wire' : 'wires'}`)
  return lines
}
