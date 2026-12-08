/**
 * The canvas beside a conversation, as a place to work.
 *
 * Which sheet is in front, whether the outline is open, and the one thing
 * the canvas can do to the conversation: put words in the composer. A
 * button that says "ask Drafter to fix this" does not send anything — it
 * writes the request where you can read it, and you send it.
 */

import { create } from 'zustand'

export type BenchTab = 'build' | 'schematic' | 'parts' | 'checks' | 'meters'

interface BenchState {
  tab: BenchTab
  outline: boolean
  /** Words waiting to be put in the composer, and a count so the same words can be offered twice. */
  offer: { text: string; n: number } | null
  setTab: (tab: BenchTab) => void
  toggleOutline: () => void
  propose: (text: string) => void
}

export const useBench = create<BenchState>((set, get) => ({
  tab: 'build',
  outline: false,
  offer: null,
  setTab: (tab) => set({ tab }),
  toggleOutline: () => set({ outline: !get().outline }),
  propose: (text) => set({ offer: { text, n: (get().offer?.n ?? 0) + 1 } }),
}))
