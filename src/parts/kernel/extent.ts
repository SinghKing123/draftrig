import type { Params, Solid, Vec3 } from './types'
import { defaultParams, getPart } from './registry'

/**
 * How big a part is, without drawing it.
 *
 * The geometry compiler needs three.js and only the editor loads that. This
 * answers a smaller question from the same solids — the box a part takes up —
 * so that anything laying parts out (the assistant, mostly) can be told a
 * size before it picks a position, and told afterwards what collided.
 *
 * It is a box, so it is generous: a cone is reported as its cylinder, and a
 * rotated solid as the box round its rotated corners. That is the right way
 * to be wrong for layout. Labels and decals, which take no room, are left out.
 */

export interface Extent {
  min: Vec3
  max: Vec3
}

const RAD = Math.PI / 180

/** Rotate a point by Euler degrees, x then y then z, as the scene does. */
function turn(v: Vec3, rot: Vec3 | undefined): Vec3 {
  if (!rot || (!rot[0] && !rot[1] && !rot[2])) return v
  let [x, y, z] = v
  const [rx, ry, rz] = rot.map((d) => d * RAD)
  // Intrinsic XYZ is extrinsic Z, then Y, then X.
  let c = Math.cos(rz)
  let s = Math.sin(rz)
  ;[x, y] = [x * c - y * s, x * s + y * c]
  c = Math.cos(ry)
  s = Math.sin(ry)
  ;[x, z] = [x * c + z * s, -x * s + z * c]
  c = Math.cos(rx)
  s = Math.sin(rx)
  ;[y, z] = [y * c - z * s, y * s + z * c]
  return [x, y, z]
}

const empty = (): Extent => ({ min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] })

function grow(e: Extent, p: Vec3): void {
  for (let i = 0; i < 3; i++) {
    if (p[i] < e.min[i]) e.min[i] = p[i]
    if (p[i] > e.max[i]) e.max[i] = p[i]
  }
}

/** The eight corners of a box, turned and moved, added to an extent. */
function growBox(e: Extent, lo: Vec3, hi: Vec3, rot: Vec3 | undefined, at: Vec3 | undefined): void {
  for (let i = 0; i < 8; i++) {
    const c: Vec3 = [i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]]
    const t = turn(c, rot)
    grow(e, [t[0] + (at?.[0] ?? 0), t[1] + (at?.[1] ?? 0), t[2] + (at?.[2] ?? 0)])
  }
}

/** The local box of one solid before its own rot and at, or null if it takes no room. */
function local(s: Solid): Extent | null {
  switch (s.kind) {
    case 'box':
      return { min: [-s.size[0] / 2, -s.size[1] / 2, -s.size[2] / 2], max: [s.size[0] / 2, s.size[1] / 2, s.size[2] / 2] }
    case 'cyl': {
      const r = Math.max(s.r, s.r2 ?? s.r)
      return { min: [-r, -s.h / 2, -r], max: [r, s.h / 2, r] }
    }
    case 'sphere':
      return { min: [-s.r, -s.r, -s.r], max: [s.r, s.r, s.r] }
    case 'torus':
      return { min: [-s.r - s.tube, -s.r - s.tube, -s.tube], max: [s.r + s.tube, s.r + s.tube, s.tube] }
    case 'extrude': {
      const xs = s.profile.outline.map((p) => p[0])
      const ys = s.profile.outline.map((p) => p[1])
      return { min: [Math.min(...xs), Math.min(...ys), -s.depth / 2], max: [Math.max(...xs), Math.max(...ys), s.depth / 2] }
    }
    case 'lathe': {
      const r = Math.max(...s.points.map((p) => Math.abs(p[0])))
      const ys = s.points.map((p) => p[1])
      return { min: [-r, Math.min(...ys), -r], max: [r, Math.max(...ys), r] }
    }
    case 'tube': {
      const e = empty()
      for (const p of s.path) {
        grow(e, [p[0] - s.r, p[1] - s.r, p[2] - s.r])
        grow(e, [p[0] + s.r, p[1] + s.r, p[2] + s.r])
      }
      return e
    }
    case 'group': {
      const e = solidsExtent(s.children)
      return e
    }
    default:
      return null
  }
}

/** The box round a list of solids, in the part's own frame. */
export function solidsExtent(solids: Solid[]): Extent | null {
  const e = empty()
  // Leads, legends and LEDs are marked as taking no room; honour that, unless
  // the part is made of nothing else.
  const solid = solids.filter((s) => !s.noCollide)
  for (const s of solid.length ? solid : solids) {
    const l = local(s)
    if (!l) continue
    growBox(e, l.min, l.max, s.rot, s.at)
  }
  return Number.isFinite(e.min[0]) ? e : null
}

const round = (v: Vec3): Vec3 => [Math.round(v[0] * 10) / 10, Math.round(v[1] * 10) / 10, Math.round(v[2] * 10) / 10]

/** The box a catalogue part takes, about its own origin, for a set of parameters. */
export function partExtent(partId: string, params?: Params): Extent | null {
  const def = getPart(partId)
  if (!def) return null
  try {
    const e = solidsExtent(def.solids({ ...defaultParams(def), ...(params ?? {}) }))
    return e ? { min: round(e.min), max: round(e.max) } : null
  } catch {
    return null
  }
}

/** The same box once the part is turned and put somewhere on the bench. */
export function placedExtent(partId: string, params: Params | undefined, pos: Vec3, rot?: Vec3): Extent | null {
  const own = partExtent(partId, params)
  if (!own) return null
  const e = empty()
  growBox(e, own.min, own.max, rot, pos)
  return { min: round(e.min), max: round(e.max) }
}

export const extentSize = (e: Extent): Vec3 => round([e.max[0] - e.min[0], e.max[1] - e.min[1], e.max[2] - e.min[2]])

export type Clash = 'apart' | 'inside' | 'overlap'

/** How two boxes stand to each other, ignoring contact closer than `slack` mm. */
export function clash(a: Extent, b: Extent, slack = 0.6): Clash {
  for (let i = 0; i < 3; i++) {
    if (a.max[i] - slack <= b.min[i] || b.max[i] - slack <= a.min[i]) return 'apart'
  }
  const within = (x: Extent, y: Extent): boolean =>
    [0, 1, 2].every((i) => x.min[i] >= y.min[i] - slack && x.max[i] <= y.max[i] + slack)
  return within(a, b) || within(b, a) ? 'inside' : 'overlap'
}
