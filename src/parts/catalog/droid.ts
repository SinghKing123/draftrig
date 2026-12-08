import type { DeviceModel, PartDef, Port, Solid, Vec2, Vec3 } from '../kernel/types'
import { registerParts } from '../kernel/registry'
import { bool, circle, num, roundRect, str } from './_helpers'

/**
 * What a small battery-powered sound build needs and the catalogue lacked:
 * a digital amplifier, a single lithium cell small enough to hide, a printed
 * enclosure that can be any size, and the toy it all goes into.
 */

const P = 2.54

/* ================================================================== */
/* I2S amplifier                                                       */
/* ================================================================== */

const AMP_PINS: [string, string, Port['role']][] = [
  ['lrc', 'LRC (word select)', 'io'],
  ['bclk', 'BCLK (bit clock)', 'io'],
  ['din', 'DIN (data)', 'io'],
  ['gain', 'GAIN', 'io'],
  ['sd', 'SD (shutdown / channel)', 'io'],
  ['gnd', 'GND', 'gnd'],
  ['vin', 'VIN', 'power'],
]

/** Peak output voltage across the speaker at a volume setting, bridge-tied from 5 V. */
const ampPeak = (p: Record<string, unknown>): number => 4.2 * (num(p as never, 'volume', 60) / 100)

const ampI2s: PartDef = {
  id: 'amp-i2s-max98357',
  name: 'I2S amplifier',
  category: 'module',
  blurb: 'Three digital wires in, 3 W into a small speaker out',
  tags: ['max98357', 'max98357a', 'i2s', 'amplifier', 'amp', 'class d', 'dac', 'audio', 'speaker driver', 'mono', 'sound', 'mp3', 'wav'],
  doc: {
    mpn: 'MAX98357A',
    price: 3.5,
    description:
      'A DAC and a class D amplifier in one chip. It takes I2S straight from a microcontroller, so there is no analogue signal to pick up noise, and drives a 4 ohm speaker to about 3 W from 5 V. The output is bridge-tied: neither speaker wire is ground.',
  },
  params: [
    { key: 'volume', label: 'Volume', type: 'number', unit: '%', default: 60, min: 0, max: 100, step: 5, group: 'Control' },
    { key: 'playing', label: 'Playing a sound', type: 'bool', default: true, group: 'Control' },
  ],
  solids: () => {
    const w = 19.3
    const d = 17.8
    const T = 1.2
    return [
      {
        kind: 'extrude', mat: 'fr4-blue',
        profile: { outline: roundRect(w, d, 1, 0, 0, 3), holes: [circle(1.25, -w / 2 + 2.5, d / 2 - 2.5, 10), circle(1.25, w / 2 - 2.5, d / 2 - 2.5, 10)] },
        depth: T, rot: [-90, 0, 0], at: [0, T / 2, 0],
      },
      {
        kind: 'silk', size: [w, d], mat: 'silkscreen', rot: [-90, 0, 0], at: [0, T + 0.02, 0], px: 28, noCollide: true,
        items: [
          { t: 'text', at: [0, -d / 2 + 5.2], text: 'LRC BCLK DIN GAIN SD GND Vin', size: 0.95 },
          { t: 'text', at: [0, d / 2 - 6.4], text: '+  SPK  -', size: 1.3, bold: true },
        ],
      },
      { kind: 'box', mat: 'epoxy-black', size: [3.2, 0.8, 3.2], at: [0, T + 0.4, 0], noCollide: true },
      // Screw terminal for the speaker.
      { kind: 'box', mat: { color: '#2F6FCF', rough: 0.5, density: 1.4 }, size: [7.2, 6.4, 6], at: [0, T + 3.2, d / 2 - 4.2], bevel: 0.3 },
      ...AMP_PINS.map((_, i): Solid => ({
        kind: 'cyl', mat: 'gold', r: 0.85, h: 0.1, seg: 10, noCollide: true,
        at: [-3 * P + i * P, T + 0.05, -d / 2 + 1.8] as Vec3,
      })),
    ]
  },
  ports: () => {
    const d = 17.8
    const out: Port[] = AMP_PINS.map(([id, label, role], i) => ({
      id, label, kind: 'electrical' as const,
      pos: [-3 * P + i * P, 1.2, -d / 2 + 1.8] as Vec3, dir: [0, 1, 0] as Vec3,
      role, imax: id === 'vin' || id === 'gnd' ? 1.5 : 0.02, solderable: true,
    }))
    out.push(
      { id: 'outp', label: 'Speaker +', kind: 'electrical', pos: [-1.8, 7.6, d / 2 - 4.2], dir: [0, 1, 0], role: 'passive', imax: 1.6 },
      { id: 'outn', label: 'Speaker −', kind: 'electrical', pos: [1.8, 7.6, d / 2 - 4.2], dir: [0, 1, 0], role: 'passive', imax: 1.6 },
      { id: 'base', label: 'Underside', kind: 'mechanical', pos: [0, 0, 0], dir: [0, -1, 0], mate: { type: 'face' } },
    )
    return out
  },
  electrical: {
    devices: (p) => {
      const on = bool(p, 'playing', true)
      const peak = on ? ampPeak(p) : 0
      // What the supply sees: the power going to a 4 ohm speaker at 90 %
      // efficiency, on top of a few milliamps of quiescent draw.
      const watts = (peak * peak) / 2 / 4 / 0.9 + 0.012
      const out: DeviceModel[] = [
        { type: 'resistor', r: 25 / watts, a: 'vin', b: 'gnd' },
        { type: 'resistor', r: 10000, a: 'outn', b: 'gnd' },
      ]
      if (on) out.push({ type: 'vsource', v: 0, a: 'outp', b: 'outn', rint: 0.3, wave: { shape: 'sine', amp: peak, freq: 440 } })
      else out.push({ type: 'resistor', r: 100000, a: 'outp', b: 'outn' })
      return out
    },
    limits: { vmax: 5.5, imax: 1.6 },
  },
  mass: () => 1.3,
  readouts: (p) => {
    const peak = ampPeak(p)
    const w4 = (peak * peak) / 2 / 4
    return [
      { label: 'Into 4 Ω', value: `${w4.toFixed(2)} W at this volume, 3.2 W flat out` },
      { label: 'Supply', value: '2.5 to 5.5 V, about 0.7 A at full power' },
      { label: 'Wires from the board', value: 'BCLK, LRC, DIN — nothing analogue' },
      { label: 'Gain', value: '9 dB with the pin left open' },
    ]
  },
}

/* ================================================================== */
/* Single lithium cell                                                 */
/* ================================================================== */

/** Capacity in mAh to the usual pouch size, mm: length, width, thickness. */
const CELLS: Record<string, [number, number, number]> = {
  '150': [25, 12, 4.5],
  '400': [35, 20, 5],
  '500': [30, 25, 6],
  '1000': [50, 34, 5.2],
  '1200': [62, 34, 5],
  '2000': [60, 36, 7.5],
  '2500': [65, 50, 6],
}
const cell = (p: Record<string, unknown>): [number, number, number] => CELLS[str(p as never, 'capacity', '1000')] ?? CELLS['1000']

const lipoCell: PartDef = {
  id: 'battery-lipo-cell',
  name: 'LiPo cell',
  category: 'power',
  blurb: 'One flat 3.7 V cell on a JST lead, small enough to hide',
  tags: ['lipo', 'lithium', 'battery', 'cell', 'pouch', '3.7v', '1s', 'jst', 'jst-ph', 'rechargeable', '503450', 'small battery', 'single cell'],
  doc: {
    price: 7,
    description:
      'A single lithium polymer pouch with its protection board under the tape and a two-pin JST-PH lead. 4.2 V full, 3.7 V for most of its life, 3.0 V empty. It must be charged by a lithium charger and nothing else.',
  },
  params: [
    { key: 'capacity', label: 'Capacity', type: 'enum', default: '1000', group: 'Cell', options: Object.keys(CELLS).map((c) => ({ value: c, label: `${c} mAh` })) },
    { key: 'charge', label: 'Charge', type: 'number', unit: '%', default: 85, min: 0, max: 100, step: 1, group: 'Control' },
  ],
  solids: (p) => {
    const [L, W, T] = cell(p)
    return [
      { kind: 'box', mat: { color: '#B4B8BE', metal: 0.7, rough: 0.38, density: 2.2 }, size: [L, T, W], at: [0, T / 2, 0], bevel: Math.min(1.2, T / 3) },
      { kind: 'box', mat: { color: '#D6A21E', rough: 0.6, density: 1.2 }, size: [5, T + 0.2, W], at: [L / 2 - 2.5, T / 2, 0], noCollide: true },
      { kind: 'tube', mat: { color: '#C8322B', rough: 0.6, density: 1.4 }, r: 0.65, path: [[L / 2, T / 2, 2], [L / 2 + 8, T / 2, 2.4], [L / 2 + 20, T / 2, 1]], noCollide: true },
      { kind: 'tube', mat: { color: '#1B1D21', rough: 0.6, density: 1.4 }, r: 0.65, path: [[L / 2, T / 2, -2], [L / 2 + 8, T / 2, -2.4], [L / 2 + 20, T / 2, -1]], noCollide: true },
      { kind: 'box', mat: { color: '#F1EEE6', rough: 0.6, density: 1.2 }, size: [4.5, 4.8, 6], at: [L / 2 + 22, T / 2, 0], bevel: 0.3, noCollide: true },
    ]
  },
  ports: (p) => {
    const [L, , T] = cell(p)
    return [
      { id: 'p', label: 'JST +', kind: 'electrical', pos: [L / 2 + 24.5, T / 2, 1], dir: [1, 0, 0], role: 'power', imax: 2 },
      { id: 'n', label: 'JST −', kind: 'electrical', pos: [L / 2 + 24.5, T / 2, -1], dir: [1, 0, 0], role: 'gnd', imax: 2 },
      { id: 'base', label: 'Underside', kind: 'mechanical', pos: [0, 0, 0], dir: [0, -1, 0], mate: { type: 'face' } },
    ]
  },
  electrical: {
    devices: (p) => [
      { type: 'vsource', v: 3.0 + 1.2 * (num(p, 'charge', 85) / 100), a: 'p', b: 'n', rint: 0.09 },
    ],
    supplies: ['p'],
    limits: { vmax: 4.25, imax: 2 },
  },
  mass: (p) => {
    const [L, W, T] = cell(p)
    return L * W * T * 0.0022
  },
  price: (p) => Math.round(3 + Number(str(p, 'capacity', '1000')) * 0.004),
  readouts: (p) => {
    const mah = Number(str(p, 'capacity', '1000'))
    const [L, W, T] = cell(p)
    return [
      { label: 'Size', value: `${L} × ${W} × ${T} mm` },
      { label: 'Energy', value: `${((mah * 3.7) / 1000).toFixed(1)} Wh` },
      { label: 'Now', value: `${(3.0 + 1.2 * (num(p, 'charge', 85) / 100)).toFixed(2)} V` },
      { label: 'Charge at', value: `${Math.min(1, mah / 1000).toFixed(2)} A or less` },
    ]
  },
}

/* ================================================================== */
/* Printed enclosure                                                   */
/* ================================================================== */

const PRINT: Record<string, { label: string; density: number; price: number }> = {
  pla: { label: 'PLA', density: 1.24, price: 0.022 },
  petg: { label: 'PETG', density: 1.27, price: 0.024 },
  abs: { label: 'ABS', density: 1.05, price: 0.022 },
  tpu: { label: 'TPU (flexible)', density: 1.21, price: 0.035 },
}

/** A grid of round holes that fits inside a circle: a speaker grille. */
function grille(dia: number, cx: number, cz: number): Vec2[][] {
  const out: Vec2[][] = []
  const pitch = 5
  const n = Math.floor(dia / 2 / pitch)
  for (let i = -n; i <= n; i++) {
    for (let j = -n; j <= n; j++) {
      const x = i * pitch + (j % 2 ? pitch / 2 : 0)
      const z = j * pitch * 0.87
      if (Math.hypot(x, z) > dia / 2 - 2) continue
      out.push(circle(1.5, cx + x, cz + z, 8))
    }
  }
  return out
}

/** Grams of plastic in the piece, walls solid and nothing else filled. */
function printGrams(p: Record<string, unknown>): number {
  const q = p as never
  const w = num(q, 'width', 100)
  const d = num(q, 'depth', 70)
  const h = num(q, 'height', 30)
  const t = num(q, 'wall', 2)
  const rho = (PRINT[str(q, 'material', 'petg')] ?? PRINT.petg).density
  const plate = str(q, 'piece', 'tray') === 'plate'
  const mm3 = plate ? w * d * t : w * d * t + 2 * (w + d) * t * (h - t)
  return (mm3 / 1000) * rho
}

/* ------------------------------------------------------------------ */
/* Openings: holes cut through a wall or the floor                     */
/* ------------------------------------------------------------------ */

/**
 * The holes people cut in a printed shell, by what goes through them. Sizes
 * are the hole, with print clearance, in mm: w × h, or d for a round one.
 */
export const OPENINGS: Record<string, { w?: number; h?: number; d?: number; label: string }> = {
  'usb-c': { w: 9.6, h: 3.8, label: 'USB-C' },
  'micro-usb': { w: 8.6, h: 3.6, label: 'Micro-USB' },
  'usb-a': { w: 13.5, h: 6.4, label: 'USB-A' },
  hdmi: { w: 15.6, h: 6.6, label: 'HDMI' },
  ethernet: { w: 16.6, h: 14, label: 'Ethernet' },
  'dc-jack': { d: 8, label: 'DC jack' },
  'sd-card': { w: 12.6, h: 2.6, label: 'microSD slot' },
  button: { d: 12.5, label: '12 mm push button' },
  'button-16': { d: 16.2, label: '16 mm push button' },
  'panel-22': { d: 22.5, label: '22 mm panel button or e-stop' },
  toggle: { d: 6.5, label: 'toggle switch' },
  'slide-switch': { w: 9, h: 4, label: 'slide switch' },
  led: { d: 5.2, label: '5 mm LED' },
  'led-3': { d: 3.2, label: '3 mm LED' },
  gland: { d: 12.5, label: 'M12 / PG7 cable gland' },
  'gland-m16': { d: 16.2, label: 'M16 cable gland' },
  'gland-m20': { d: 20.3, label: 'M20 cable gland' },
  cable: { d: 6, label: 'cable' },
  vent: { w: 30, h: 3, label: 'vent slot' },
  m3: { d: 3.4, label: 'M3 screw' },
  m4: { d: 4.5, label: 'M4 screw' },
  'fan-40': { d: 38, label: '40 mm fan' },
}

export type CutFace = 'front' | 'back' | 'left' | 'right' | 'floor'
export const CUT_FACES: CutFace[] = ['front', 'back', 'left', 'right', 'floor']

/** One opening. `at` is [across, up] on the face, seen from outside; on the floor, [x, z]. */
export interface Cut {
  face: CutFace
  for?: string
  w?: number
  h?: number
  d?: number
  at: Vec2
}

const cutCache = new Map<string, Cut[]>()

/** The openings a shell carries, read from its `cuts` parameter. */
export function cutsOf(p: Record<string, unknown>): Cut[] {
  const raw = typeof p.cuts === 'string' ? p.cuts : ''
  if (!raw) return []
  const hit = cutCache.get(raw)
  if (hit) return hit
  let out: Cut[] = []
  try {
    const list = JSON.parse(raw) as unknown
    if (Array.isArray(list)) {
      out = list.filter((c): c is Cut =>
        !!c && typeof c === 'object' && CUT_FACES.includes((c as Cut).face) && Array.isArray((c as Cut).at) && (c as Cut).at.length === 2,
      )
    }
  } catch {
    out = []
  }
  if (cutCache.size > 200) cutCache.clear()
  cutCache.set(raw, out)
  return out
}

/** Width and height of an opening, round ones as their diameter. */
export function cutSize(c: Cut): { w: number; h: number; round: boolean } {
  const pre = c.for ? OPENINGS[c.for] : undefined
  const d = c.d ?? pre?.d
  if (d && !c.w && !c.h) return { w: d, h: d, round: true }
  return { w: c.w ?? pre?.w ?? 10, h: c.h ?? pre?.h ?? 10, round: false }
}

/**
 * Where on a face an opening may go: across from the face's middle, up
 * from the underside (on the floor, x and z). Kept clear of the corners.
 */
export function cutRoom(p: Record<string, unknown>, face: CutFace): { across: Vec2; up: Vec2 } {
  const q = p as never
  const w = num(q, 'width', 100)
  const d = num(q, 'depth', 70)
  const h = num(q, 'height', 30)
  const t = num(q, 'wall', 2)
  const r = Math.min(num(q, 'corner', 10), w / 2 - 1, d / 2 - 1)
  if (face === 'floor') return { across: [-(w / 2 - t - 1), w / 2 - t - 1], up: [-(d / 2 - t - 1), d / 2 - t - 1] }
  const half = (face === 'front' || face === 'back' ? w : d) / 2 - Math.max(r, t) - 0.8
  return { across: [-half, half], up: [t + 0.6, h - 0.6] }
}

/** Whether an opening fits where it was put; the reason when it does not. */
export function cutFits(p: Record<string, unknown>, c: Cut): string | null {
  const { w, h } = cutSize(c)
  const room = cutRoom(p, c.face)
  const [u, v] = c.at
  if (u - w / 2 < room.across[0] || u + w / 2 > room.across[1]) {
    return `a ${w.toFixed(1)} mm wide opening at ${u} mm does not fit across the ${c.face}: it has ${room.across[0].toFixed(1)} to ${room.across[1].toFixed(1)} mm`
  }
  if (v - h / 2 < room.up[0] || v + h / 2 > room.up[1]) {
    return c.face === 'floor'
      ? `a ${h.toFixed(1)} mm opening at z ${v} mm does not fit on the floor: it has ${room.up[0].toFixed(1)} to ${room.up[1].toFixed(1)} mm`
      : `a ${h.toFixed(1)} mm tall opening at ${v} mm up does not fit on the ${c.face}: the wall runs from ${room.up[0].toFixed(1)} to ${room.up[1].toFixed(1)} mm`
  }
  return null
}

/** The hole as a polygon in a profile's own coordinates. */
function cutHole(c: Cut, x: number, y: number): Vec2[] {
  const { w, h, round } = cutSize(c)
  return round ? circle(w / 2, x, y, 20) : roundRect(w, h, Math.min(w, h) * 0.2, x, y, 3)
}

/**
 * The walls as four flat panels and four corner pieces, so a panel can carry
 * holes. Used only when a side opening is asked for; otherwise the walls stay
 * one ring, exactly as before.
 */
function cutWalls(p: Record<string, unknown>, cuts: Cut[], mat: Solid['mat']): Solid[] {
  const q = p as never
  const w = num(q, 'width', 100)
  const d = num(q, 'depth', 70)
  const h = num(q, 'height', 30)
  const t = num(q, 'wall', 2)
  const r = Math.min(num(q, 'corner', 10), w / 2 - 1, d / 2 - 1)
  const out: Solid[] = []
  const on = (f: CutFace) => cuts.filter((c) => c.face === f && !cutFits(p, c))
  const ym = t + (h - t) / 2
  const hw = w / 2 - r
  const hd = d / 2 - r
  /* Front and back: profiles in x, y; extruded along z. Seen from the back, across runs the other way. */
  for (const [face, z, sign] of [['front', d / 2 - t / 2, 1], ['back', -(d / 2 - t / 2), -1]] as [CutFace, number, number][]) {
    out.push({
      kind: 'extrude', mat, depth: t, at: [0, 0, z],
      profile: { outline: [[-hw, t], [hw, t], [hw, h], [-hw, h]], holes: on(face).map((c) => cutHole(c, sign * c.at[0], c.at[1])) },
    })
  }
  /* Left and right: turned a quarter about y, so the profile's x runs along -z. */
  for (const [face, x, sign] of [['right', w / 2 - t / 2, 1], ['left', -(w / 2 - t / 2), -1]] as [CutFace, number, number][]) {
    out.push({
      kind: 'extrude', mat, depth: t, at: [x, 0, 0], rot: [0, 90, 0],
      profile: { outline: [[-hd, t], [hd, t], [hd, h], [-hd, h]], holes: on(face).map((c) => cutHole(c, sign * c.at[0], c.at[1])) },
    })
  }
  /* The rounded corners, each a quarter ring standing on the floor. */
  if (r >= 0.5) {
    const ri = Math.max(0, r - t)
    for (const [sx, sz] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
      const cx = sx * hw
      const cz = sz * hd
      const a0 = sx > 0 ? (sz > 0 ? 0 : -Math.PI / 2) : sz > 0 ? Math.PI / 2 : Math.PI
      const arc = (rad: number): Vec2[] =>
        Array.from({ length: 7 }, (_, i) => {
          const a = a0 + (i / 6) * (Math.PI / 2)
          return [cx + Math.cos(a) * rad, -(cz + Math.sin(a) * rad)] as Vec2
        })
      const outline = ri > 0.05 ? [...arc(r), ...arc(ri).reverse()] : [...arc(r), [cx, -cz] as Vec2]
      out.push({ kind: 'extrude', mat, depth: h - t, rot: [-90, 0, 0], at: [0, ym, 0], profile: { outline, holes: [] } })
    }
  }
  return out
}

/** "USB-C on the front, 12 mm push button on the top" */
function cutWords(cuts: Cut[]): string {
  const say = (c: Cut) => {
    const { w, h, round } = cutSize(c)
    const what = c.for && OPENINGS[c.for] ? OPENINGS[c.for].label : round ? `${w.toFixed(1)} mm hole` : `${w.toFixed(1)} × ${h.toFixed(1)} mm slot`
    return `${what} on the ${c.face}`
  }
  return cuts.slice(0, 4).map(say).join(', ') + (cuts.length > 4 ? `, ${cuts.length - 4} more` : '')
}

const printed: PartDef = {
  id: 'printed-enclosure',
  name: 'Printed enclosure',
  category: 'panel',
  blurb: 'A 3D printed tray or plate, any size, with a speaker grille and magnet pockets',
  tags: ['3d print', '3d printed', 'printed', 'enclosure', 'case', 'box', 'tray', 'pod', 'housing', 'pla', 'petg', 'lid', 'plate', 'bracket', 'mount', 'custom', 'grille', 'printer'],
  doc: {
    price: 1,
    description:
      'A box you print yourself. Set the outside size and the wall, and it gives the room inside, the plastic it uses and roughly how long it prints. The tray can carry a grille of holes for a speaker; the plate is the flat piece that closes it or sticks to whatever the tray hangs from. Both take disc magnets in the corners so the two pull apart by hand.',
  },
  params: [
    { key: 'piece', label: 'Piece', type: 'enum', default: 'tray', group: 'Shape', options: [{ value: 'tray', label: 'Tray (open top)' }, { value: 'plate', label: 'Plate' }] },
    { key: 'width', label: 'Width', type: 'number', unit: 'mm', default: 100, min: 15, max: 300, step: 1, group: 'Shape' },
    { key: 'depth', label: 'Depth', type: 'number', unit: 'mm', default: 70, min: 15, max: 300, step: 1, group: 'Shape' },
    { key: 'height', label: 'Height', type: 'number', unit: 'mm', default: 30, min: 4, max: 200, step: 1, group: 'Shape' },
    { key: 'wall', label: 'Wall', type: 'number', unit: 'mm', default: 2, min: 0.8, max: 6, step: 0.2, group: 'Shape' },
    { key: 'corner', label: 'Corner radius', type: 'number', unit: 'mm', default: 10, min: 0, max: 60, step: 1, group: 'Shape' },
    { key: 'grille', label: 'Speaker grille', type: 'number', unit: 'mm', default: 0, min: 0, max: 120, step: 1, group: 'Cut-outs', help: 'Diameter of the patch of holes in the floor. 0 for none.' },
    { key: 'grilleX', label: 'Grille offset', type: 'number', unit: 'mm', default: 0, min: -140, max: 140, step: 1, group: 'Cut-outs' },
    { key: 'magnets', label: 'Magnet pockets', type: 'number', unit: 'mm', default: 0, min: 0, max: 15, step: 1, group: 'Cut-outs', help: 'Diameter of the disc magnet each corner takes. 0 for none.' },
    { key: 'cuts', label: 'Openings', type: 'text', default: '', group: 'Cut-outs', showIf: () => false, help: 'Holes cut through the walls or floor, set with Drafter\'s cut_opening.' },
    { key: 'material', label: 'Filament', type: 'enum', default: 'petg', group: 'Print', options: Object.entries(PRINT).map(([value, m]) => ({ value, label: m.label })) },
    { key: 'tint', label: 'Colour', type: 'color', default: '#E9EAEC', group: 'Print' },
  ],
  solids: (p) => {
    const w = num(p, 'width', 100)
    const d = num(p, 'depth', 70)
    const h = num(p, 'height', 30)
    const t = num(p, 'wall', 2)
    const r = Math.min(num(p, 'corner', 10), w / 2 - 1, d / 2 - 1)
    const g = num(p, 'grille', 0)
    const mag = num(p, 'magnets', 0)
    const plate = str(p, 'piece', 'tray') === 'plate'
    const cuts = cutsOf(p)
    const mat = { color: str(p, 'tint', '#E9EAEC'), rough: 0.62, density: (PRINT[str(p, 'material', 'petg')] ?? PRINT.petg).density }
    const inset = Math.max(r * 0.42, t) + mag / 2 + 1.5
    const corners: Vec2[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => [sx * (w / 2 - inset), sz * (d / 2 - inset)] as Vec2)
    const out: Solid[] = [
      {
        kind: 'extrude', mat,
        profile: { outline: roundRect(w, d, r, 0, 0, 6), holes: [...(g > 0 && !plate ? grille(g, num(p, 'grilleX', 0), 0) : []), ...cuts.filter((c) => c.face === 'floor' && !cutFits(p, c)).map((c) => cutHole(c, c.at[0], -c.at[1]))] },
        depth: t, rot: [-90, 0, 0], at: [0, t / 2, 0],
      },
    ]
    if (!plate && cuts.some((c) => c.face !== 'floor')) {
      out.push(...cutWalls(p, cuts, mat))
    } else if (!plate) {
      out.push({
        kind: 'extrude', mat,
        profile: { outline: roundRect(w, d, r, 0, 0, 6), holes: [roundRect(w - 2 * t, d - 2 * t, Math.max(0.5, r - t), 0, 0, 6)] },
        depth: h - t, rot: [-90, 0, 0], at: [0, t + (h - t) / 2, 0],
      })
    }
    if (mag > 0) {
      const top = plate ? t : h
      for (const [x, z] of corners) {
        // The boss the magnet presses into, and the magnet itself, flush.
        if (!plate) out.push({ kind: 'cyl', mat, r: mag / 2 + 1.6, h: h - t, seg: 16, at: [x, t + (h - t) / 2, z] })
        out.push({ kind: 'cyl', mat: { color: '#C9CCD1', metal: 1, rough: 0.25, density: 7.5 }, r: mag / 2, h: 0.3, seg: 16, at: [x, top + 0.1, z], noCollide: true })
      }
    }
    return out
  },
  ports: (p) => {
    const h = str(p, 'piece', 'tray') === 'plate' ? num(p, 'wall', 2) : num(p, 'height', 30)
    return [
      { id: 'bottom', label: 'Underside', kind: 'mechanical', pos: [0, 0, 0], dir: [0, -1, 0], mate: { type: 'face' } },
      { id: 'floor', label: 'Inside floor', kind: 'mechanical', pos: [0, num(p, 'wall', 2), 0], dir: [0, 1, 0], mate: { type: 'face' } },
      { id: 'top', label: 'Top edge', kind: 'mechanical', pos: [0, h, 0], dir: [0, 1, 0], mate: { type: 'face' } },
    ]
  },
  mass: (p) => printGrams(p),
  price: (p) => Math.max(0.2, Math.round(printGrams(p) * (PRINT[str(p, 'material', 'petg')] ?? PRINT.petg).price * 100) / 100),
  readouts: (p) => {
    const w = num(p, 'width', 100)
    const d = num(p, 'depth', 70)
    const h = num(p, 'height', 30)
    const t = num(p, 'wall', 2)
    const g = printGrams(p)
    const plate = str(p, 'piece', 'tray') === 'plate'
    return [
      { label: 'Room inside', value: plate ? 'A flat plate' : `${(w - 2 * t).toFixed(0)} × ${(d - 2 * t).toFixed(0)} × ${(h - t).toFixed(0)} mm` },
      { label: 'Plastic', value: `${g.toFixed(0)} g of ${(PRINT[str(p, 'material', 'petg')] ?? PRINT.petg).label}` },
      { label: 'Print time', value: `about ${Math.max(0.2, g / 14).toFixed(1)} h at 0.2 mm layers` },
      { label: 'Prints', value: plate ? 'Flat, no supports' : 'Floor down, no supports' },
      ...(cutsOf(p).length ? [{ label: 'Openings', value: cutWords(cutsOf(p)) }] : []),
    ]
  },
}

/* ================================================================== */
/* The droid                                                           */
/* ================================================================== */

/**
 * Where the pieces of the toy sit, from the three numbers a ruler gives:
 * overall height, body diameter, and the gap between the floor and the
 * underside of the body.
 */
export function droidShape(p: Record<string, unknown>): { H: number; D: number; gap: number; bodyH: number; domeH: number } {
  const q = p as never
  const H = num(q, 'height', 265)
  const D = num(q, 'body', 130)
  const gap = num(q, 'gap', 46)
  const dome = str(q, 'dome', 'r4')
  const domeH = dome === 'r2' ? D * 0.5 : D * 0.48
  return { H, D, gap, bodyH: H - gap - domeH, domeH }
}

const droid: PartDef = {
  id: 'toy-astromech',
  name: 'Astromech droid (toy)',
  category: 'decor',
  blurb: 'A build-your-own R-series droid, to the size of the one on your shelf',
  tags: ['droid', 'astromech', 'r2', 'r4', 'r5', 'r-series', 'r unit', 'droid depot', 'galaxys edge', 'galaxy edge', 'custom droid', 'star wars', 'toy', 'robot', 'disney'],
  doc: {
    price: 0,
    description:
      'The remote-controlled R-series droid people build at a theme park, as a body, a dome and three legs at real size. It is here so that something made to hide on it can be sized against it. The three dimensions are measured, not looked up: put a ruler on yours and type them in.',
  },
  params: [
    { key: 'dome', label: 'Dome', type: 'enum', default: 'r4', group: 'Droid', options: [{ value: 'r2', label: 'R2 (round)' }, { value: 'r4', label: 'R4 (cone, flat top)' }, { value: 'r5', label: 'R5 (flowerpot)' }] },
    { key: 'height', label: 'Overall height', type: 'number', unit: 'mm', default: 265, min: 120, max: 1200, step: 1, group: 'Measured' },
    { key: 'body', label: 'Body diameter', type: 'number', unit: 'mm', default: 130, min: 50, max: 520, step: 1, group: 'Measured' },
    { key: 'gap', label: 'Floor to underside', type: 'number', unit: 'mm', default: 46, min: 10, max: 300, step: 1, group: 'Measured' },
    { key: 'accent', label: 'Panel colour', type: 'color', default: '#B3261E', group: 'Droid' },
    { key: 'shell', label: 'Body colour', type: 'color', default: '#ECEDEF', group: 'Droid' },
  ],
  solids: (p) => {
    const { D, gap, bodyH, domeH } = droidShape(p)
    const R = D / 2
    const dome = str(p, 'dome', 'r4')
    const white = { color: str(p, 'shell', '#ECEDEF'), rough: 0.42, clearcoat: 0.35, density: 1.1 }
    const accent = { color: str(p, 'accent', '#B3261E'), rough: 0.4, clearcoat: 0.4, density: 1.1 }
    const metal = { color: '#B9BEC6', metal: 0.85, rough: 0.32, density: 1.2 }
    const dark = { color: '#1B1D21', rough: 0.5, density: 1.1 }
    const top = gap + bodyH
    const out: Solid[] = [
      // Skirt under the body, then the body.
      { kind: 'cyl', mat: metal, r: R * 0.9, r2: R * 0.72, h: 8, seg: 40, at: [0, gap + 4, 0] },
      { kind: 'cyl', mat: white, r: R, h: bodyH - 8, seg: 48, at: [0, gap + 8 + (bodyH - 8) / 2, 0] },
      // Neck ring.
      { kind: 'cyl', mat: metal, r: R * 0.99, h: 3, seg: 48, at: [0, top + 1.5, 0] },
    ]
    // Dome.
    if (dome === 'r2') {
      const pts: Vec2[] = []
      for (let i = 0; i <= 12; i++) {
        const a = (i / 12) * (Math.PI / 2)
        pts.push([Math.max(0.5, R * 0.97 * Math.cos(a)), top + 3 + domeH * Math.sin(a)])
      }
      out.push({ kind: 'lathe', mat: metal, seg: 48, points: [[0.5, top + 3], ...pts] })
    } else {
      const r2 = dome === 'r4' ? R * 0.52 : R * 0.66
      out.push({ kind: 'cyl', mat: white, r: R * 0.97, r2, h: domeH - 3, seg: 48, at: [0, top + 3 + (domeH - 3) / 2, 0] })
      out.push({ kind: 'cyl', mat: accent, r: r2, h: 3, seg: 48, at: [0, top + domeH + 1.5, 0] })
      out.push({ kind: 'cyl', mat: accent, r: R * 0.985, r2: R * 0.93, h: domeH * 0.14, seg: 48, at: [0, top + 3 + domeH * 0.07, 0], noCollide: true })
    }
    // Eye and a row of panels on the front (+z).
    out.push({ kind: 'cyl', mat: dark, r: R * 0.13, h: 5, seg: 20, at: [0, top + domeH * 0.52, (dome === 'r2' ? R * 0.8 : R * 0.76)], rot: [80, 0, 0], noCollide: true })
    out.push({ kind: 'box', mat: accent, size: [R * 0.5, bodyH * 0.22, 2], at: [0, gap + bodyH * 0.72, R - 0.4], noCollide: true })
    out.push({ kind: 'box', mat: accent, size: [R * 0.5, bodyH * 0.12, 2], at: [0, gap + bodyH * 0.5, R - 0.4], noCollide: true })
    out.push({ kind: 'box', mat: metal, size: [R * 0.34, bodyH * 0.2, 2], at: [0, gap + bodyH * 0.27, R - 0.4], noCollide: true })
    // The two outer legs, hung from the shoulders, and their feet.
    const legW = D * 0.15
    const shoulderY = gap + bodyH * 0.78
    for (const s of [-1, 1]) {
      const x = s * (R + legW / 2 + 1)
      out.push({ kind: 'cyl', mat: white, r: D * 0.13, h: legW, seg: 24, at: [x, shoulderY, 0], rot: [0, 0, 90] })
      out.push({ kind: 'box', mat: white, size: [legW, shoulderY - 16, D * 0.2], at: [x, 16 + (shoulderY - 16) / 2, 0], bevel: 1.5 })
      out.push({ kind: 'box', mat: accent, size: [legW + 0.8, (shoulderY - 16) * 0.3, D * 0.1], at: [x, 16 + (shoulderY - 16) * 0.5, 0], noCollide: true })
      out.push({ kind: 'box', mat: white, size: [legW * 1.5, 18, D * 0.46], at: [x, 9, 0], bevel: 3 })
    }
    // The centre leg and foot, forward of the middle.
    out.push({ kind: 'box', mat: white, size: [D * 0.14, gap - 14, D * 0.14], at: [0, 14 + (gap - 14) / 2, R * 0.5], bevel: 1 })
    out.push({ kind: 'box', mat: white, size: [D * 0.24, 16, D * 0.34], at: [0, 8, R * 0.5], bevel: 3 })
    return out
  },
  ports: (p) => {
    const { gap, H, D } = droidShape(p)
    return [
      { id: 'floor', label: 'Feet', kind: 'mechanical', pos: [0, 0, 0], dir: [0, -1, 0], mate: { type: 'face' } },
      { id: 'underside', label: 'Underside of the body', kind: 'mechanical', pos: [0, gap, -D * 0.12], dir: [0, -1, 0], mate: { type: 'face' } },
      { id: 'top', label: 'Top of the dome', kind: 'mechanical', pos: [0, H, 0], dir: [0, 1, 0], mate: { type: 'face' } },
    ]
  },
  mass: (p) => {
    const { H, D } = droidShape(p)
    return H * D * 0.02
  },
  readouts: (p) => {
    const { D, gap } = droidShape(p)
    // The centre leg takes the front of the circle; what is left behind it.
    const w = D * 0.86
    const d = D * 0.56
    return [
      { label: 'Room under the body', value: `about ${w.toFixed(0)} × ${d.toFixed(0)} mm, behind the centre leg` },
      { label: 'Height to spare', value: `${gap} mm to the floor` },
      { label: 'Sizes are', value: 'your measurements, not a published drawing' },
    ]
  },
}

registerParts([ampI2s, lipoCell, printed, droid])
