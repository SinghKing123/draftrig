import type { Vec3 } from '@/parts/kernel/types'

/**
 * Just enough geometry to design a machine in its own frames.
 *
 * A gantry is laid out along the gantry and a cockpit along the cockpit, then
 * the whole thing is put where it goes. Rotations are in the editor's order:
 * X, then Y, then Z.
 */

/** Three rows. */
export type Mat = [Vec3, Vec3, Vec3]
export const RAD = Math.PI / 180

export function rotation([x, y, z]: Vec3): Mat {
  const [a, b, c] = [x * RAD, y * RAD, z * RAD]
  const [sa, ca, sb, cb, sc, cc] = [Math.sin(a), Math.cos(a), Math.sin(b), Math.cos(b), Math.sin(c), Math.cos(c)]
  return [
    [cb * cc, -cb * sc, sb],
    [ca * sc + sa * sb * cc, ca * cc - sa * sb * sc, -sa * cb],
    [sa * sc - ca * sb * cc, sa * cc + ca * sb * sc, ca * cb],
  ]
}
export const col = (m: Mat, i: number): Vec3 => [m[0][i], m[1][i], m[2][i]]
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const apply = (m: Mat, v: Vec3): Vec3 => [dot(m[0], v), dot(m[1], v), dot(m[2], v)]
export const times = (m: Mat, n: Mat): Mat => m.map((r) => [dot(r, col(n, 0)), dot(r, col(n, 1)), dot(r, col(n, 2))] as Vec3) as Mat
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k]
export const unit = (a: Vec3): Vec3 => scale(a, 1 / Math.hypot(...a))
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
/** A rotation that puts a part's own axes along these. */
export const axes = (x: Vec3, y: Vec3, z: Vec3): Mat => [[x[0], y[0], z[0]], [x[1], y[1], z[1]], [x[2], y[2], z[2]]]

export function angles(m: Mat): Vec3 {
  const y = Math.asin(Math.max(-1, Math.min(1, m[0][2])))
  const flat = Math.abs(m[0][2]) > 0.999999
  const x = flat ? Math.atan2(m[2][1], m[1][1]) : Math.atan2(-m[1][2], m[2][2])
  const z = flat ? 0 : Math.atan2(-m[0][1], m[0][0])
  return [x / RAD, y / RAD, z / RAD]
}

/** Somewhere to put things: a point and the way round it is. */
export interface Frame { at: Vec3; turn: Mat }
export const inside = (f: Frame, p: Vec3): Vec3 => add(f.at, apply(f.turn, p))
export const nest = (f: Frame, at: Vec3, rot: Vec3): Frame => ({ at: inside(f, at), turn: times(f.turn, rotation(rot)) })
