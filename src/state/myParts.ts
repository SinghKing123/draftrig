/**
 * Parts you kept.
 *
 * When Drafter makes a part the catalogue lacks, the chat offers to keep it.
 * A kept part is its spec and nothing else, filed under a short key, and from
 * then on it is found by search like a catalogue part, placed from the
 * library, and offered to Drafter in later builds as `mine:<key>`.
 *
 * Kept in this browser. Builds that use one do not depend on it: a placed
 * made part carries its whole spec in its own params, so a build opens
 * anywhere whether or not the part was ever saved.
 */

import { create } from 'zustand'
import type { MadeSpec } from '@/parts/catalog/made'

const KEY = 'draftrig.myparts.v1'
/** Enough for a working library of one's own, small enough to never trouble storage. */
const LIMIT = 200

export interface MyPart {
  key: string
  spec: MadeSpec
  saved: string
}

function read(): MyPart[] {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY)
    const list = raw ? (JSON.parse(raw) as MyPart[]) : []
    return Array.isArray(list) ? list.filter((p) => p && typeof p.key === 'string' && p.spec && typeof p.spec.name === 'string') : []
  } catch {
    return []
  }
}

function write(parts: MyPart[]): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(parts))
  } catch {
    /* Private window or full storage: the part stays for this visit only. */
  }
}

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'part'

interface MyPartsState {
  parts: MyPart[]
  /** Keep a spec. Saving the same spec twice returns the key it already has. */
  save: (spec: MadeSpec) => string
  remove: (key: string) => void
}

export const useMyParts = create<MyPartsState>((set, get) => ({
  parts: read(),
  save: (spec) => {
    const same = get().parts.find((p) => JSON.stringify(p.spec) === JSON.stringify(spec))
    if (same) return same.key
    const base = slug(spec.name)
    let key = base
    for (let i = 2; get().parts.some((p) => p.key === key); i++) key = `${base}-${i}`
    const parts = [{ key, spec, saved: new Date().toISOString() }, ...get().parts].slice(0, LIMIT)
    set({ parts })
    write(parts)
    return key
  },
  remove: (key) => {
    const parts = get().parts.filter((p) => p.key !== key)
    set({ parts })
    write(parts)
  },
}))

export const mine = (key: string): MyPart | undefined => useMyParts.getState().parts.find((p) => p.key === key)

/** Is this spec already kept. */
export const isKept = (spec: MadeSpec): boolean => {
  const text = JSON.stringify(spec)
  return useMyParts.getState().parts.some((p) => JSON.stringify(p.spec) === text)
}

/** Kept parts that answer a query: any word of it in the name or the line under it. */
export function findMine(query: string): MyPart[] {
  const words = query.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1)
  if (!words.length) return []
  return useMyParts
    .getState()
    .parts.map((p) => {
      const hay = `${p.spec.name} ${p.spec.what ?? ''}`.toLowerCase()
      return { p, n: words.filter((w) => hay.includes(w)).length }
    })
    .filter((x) => x.n > 0 && x.n >= Math.ceil(words.length / 2))
    .sort((a, b) => b.n - a.n)
    .map((x) => x.p)
}
