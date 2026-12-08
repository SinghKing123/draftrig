import type { Instance, Solid, Vec3 } from './types'
import { defaultParams, getPart } from './registry'
import { local, turn } from './extent'

/**
 * Whether a layout could be built: what is in the same place as something
 * else, and what is held up by nothing.
 *
 * A box round a whole part is enough to lay out a desk and useless on a
 * machine. The box round a leaning actuator is mostly air, and everything
 * near it counts as a collision. So each piece a part is made of has its own
 * box, turned the way the piece is turned, and those are what is compared.
 */

interface Box { at: Vec3; axes: [Vec3, Vec3, Vec3]; half: Vec3 }

export interface FitReport {
  overlaps: { a: string; b: string; by: number }[]
  inside: { part: string; within: string }[]
  sunk: { part: string; below: number }[]
  floating: { part: string; height: number }[]
}

/** Two parts pressed together this far are touching, not colliding, mm. */
const PRESS = 2.5
/** And this far apart are still touching, mm. */
const GAP = 3
/** Fixings whose ports meet this closely are joined, and meant to share the space. */
const JOINED = 4

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]

/** Every solid as a box in the world. `place` carries a point from the part's frame to it. */
function boxes(solids: Solid[], place: (p: Vec3) => Vec3, spin: (v: Vec3) => Vec3, out: Box[]): void {
  const real = solids.filter((s) => !s.noCollide)
  for (const s of real.length ? real : solids) {
    const at = s.at ?? [0, 0, 0]
    const go = (p: Vec3): Vec3 => place(add(turn(p, s.rot), at))
    const way = (v: Vec3): Vec3 => spin(turn(v, s.rot))
    if (s.kind === 'group') {
      boxes(s.children, go, way, out)
      continue
    }
    const axes: Box['axes'] = [way([1, 0, 0]), way([0, 1, 0]), way([0, 0, 1])]
    /* A ring is its sides, not the hole in the middle. */
    if (s.kind === 'extrude' && s.profile.holes?.length === 1 && s.profile.holes[0].length === s.profile.outline.length && s.profile.outline.length <= 16) {
      const hole = s.profile.holes[0]
      s.profile.outline.forEach((p, i, all) => {
        const j = (i + 1) % all.length
        const side = [p, all[j], hole[i], hole[j]]
        const along = Math.atan2(all[j][1] - p[1], all[j][0] - p[0])
        const [c, n] = [Math.cos(along), Math.sin(along)]
        const u = side.map((q) => q[0] * c + q[1] * n)
        const v = side.map((q) => q[1] * c - q[0] * n)
        const mid = (w: number[]) => (Math.min(...w) + Math.max(...w)) / 2
        const half = (w: number[]) => (Math.max(...w) - Math.min(...w)) / 2
        out.push({
          at: go([mid(u) * c - mid(v) * n, mid(u) * n + mid(v) * c, 0]),
          axes: [way([c, n, 0]), way([-n, c, 0]), axes[2]],
          half: [half(u), half(v), s.depth / 2],
        })
      })
      continue
    }
    const e = local(s)
    if (!e) continue
    out.push({
      at: go([(e.min[0] + e.max[0]) / 2, (e.min[1] + e.max[1]) / 2, (e.min[2] + e.max[2]) / 2]),
      axes,
      half: [(e.max[0] - e.min[0]) / 2, (e.max[1] - e.min[1]) / 2, (e.max[2] - e.min[2]) / 2],
    })
  }
}

/** How far two boxes are into each other, or less than nothing for how far apart. */
function depth(a: Box, b: Box): number {
  const d: Vec3 = [b.at[0] - a.at[0], b.at[1] - a.at[1], b.at[2] - a.at[2]]
  let least = Infinity
  const test = (n: Vec3): boolean => {
    const l = Math.hypot(...n)
    if (l < 1e-6) return true
    const reach = (x: Box) => x.half[0] * Math.abs(dot(x.axes[0], n)) + x.half[1] * Math.abs(dot(x.axes[1], n)) + x.half[2] * Math.abs(dot(x.axes[2], n))
    const into = (reach(a) + reach(b) - Math.abs(dot(d, n))) / l
    if (into < least) least = into
    return into > -GAP
  }
  for (const n of [...a.axes, ...b.axes]) if (!test(n)) return least
  for (const p of a.axes) {
    for (const q of b.axes) {
      if (!test([p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]])) return least
    }
  }
  return least
}

interface Item { inst: Instance; parts: Box[]; min: Vec3; max: Vec3; pins: Vec3[] }

function itemOf(inst: Instance): Item | null {
  const def = getPart(inst.defId)
  if (!def) return null
  const params = { ...defaultParams(def), ...inst.params }
  const spin = (v: Vec3): Vec3 => turn(v, inst.rot)
  const place = (p: Vec3): Vec3 => add(spin(p), inst.pos)
  const parts: Box[] = []
  try {
    boxes(def.solids(params), place, spin, parts)
  } catch {
    return null
  }
  if (!parts.length) return null
  const min: Vec3 = [Infinity, Infinity, Infinity]
  const max: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (const b of parts) {
    for (let k = 0; k < 3; k++) {
      const r = b.half[0] * Math.abs(b.axes[0][k]) + b.half[1] * Math.abs(b.axes[1][k]) + b.half[2] * Math.abs(b.axes[2][k])
      min[k] = Math.min(min[k], b.at[k] - r)
      max[k] = Math.max(max[k], b.at[k] + r)
    }
  }
  const pins = def.ports(params).filter((p) => p.kind === 'mechanical').map((p) => place(p.pos))
  return { inst, parts, min, max, pins }
}

/** Held by a wall or a ceiling that the build may not have drawn. */
const HUNG = /^(outlet|mount|shelf-wall|raceway|panel-acoustic|light|lamp-wall|window|door|speaker-ceiling|rack-network|print|access-point)/

const round = (n: number): number => Math.round(n * 10) / 10

export function checkFit(instances: Instance[]): FitReport {
  /* A lead bends round things; it is not in anything's way. */
  const items = instances.filter((i) => !i.defId.startsWith('cable-')).map(itemOf).filter((x): x is Item => x !== null)
  const out: FitReport = { overlaps: [], inside: [], sunk: [], floating: [] }
  const touching = items.map(() => new Set<number>())
  const held = new Set<Item>()
  const volume = (x: Item) => (x.max[0] - x.min[0]) * (x.max[1] - x.min[1]) * (x.max[2] - x.min[2])

  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const [a, b] = [items[i], items[j]]
      if ([0, 1, 2].some((k) => a.min[k] > b.max[k] + GAP || b.min[k] > a.max[k] + GAP)) continue
      let by = -Infinity
      for (const p of a.parts) for (const q of b.parts) by = Math.max(by, depth(p, q))
      const [small, big] = volume(a) <= volume(b) ? [a, b] : [b, a]
      const within = [0, 1, 2].every((k) => small.min[k] >= big.min[k] - 1 && small.max[k] <= big.max[k] + 1)
      if (by > -GAP) {
        touching[i].add(j)
        touching[j].add(i)
      }
      if (by <= PRESS) continue
      if (within) {
        out.inside.push({ part: small.inst.name, within: big.inst.name })
        held.add(small)
        continue
      }
      const joined = a.pins.some((p) => b.pins.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < JOINED))
      if (!joined) out.overlaps.push({ a: a.inst.name, b: b.inst.name, by: round(by) })
    }
  }

  /* Held up: on the floor, or touching something that is. */
  const standing = new Set<number>()
  const queue: number[] = []
  items.forEach((x, i) => {
    if (x.min[1] < -1) out.sunk.push({ part: x.inst.name, below: round(-x.min[1]) })
    if (x.min[1] <= 2 || HUNG.test(x.inst.defId) || held.has(x)) {
      standing.add(i)
      queue.push(i)
    }
  })
  while (queue.length) {
    for (const j of touching[queue.pop()!]) {
      if (standing.has(j)) continue
      standing.add(j)
      queue.push(j)
    }
  }
  items.forEach((x, i) => {
    if (!standing.has(i)) out.floating.push({ part: x.inst.name, height: round(x.min[1]) })
  })
  return out
}
