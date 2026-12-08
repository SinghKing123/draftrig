import type { DeviceModel, ElectricalSpec, MatRef, Params, PartDef, Port, Solid, Vec3 } from '../kernel/types'
import { registerParts } from '../kernel/registry'
import { bool, num, roundRect, str } from './_helpers'
import { WALL, connectorPorts, lines } from './_mains'
import { PLASTIC, REGION_PARAM, amps, load, mainsPorts, regionStandard, screen, volts } from './setup'
import { usbLoad, usbPorts } from './peripherals'

/**
 * The computers, screens, power and racks that run machines and rigs.
 *
 * `setup2.ts` has a generic tower and a generic laptop, and `peripherals.ts`
 * a generic dock. What people actually ask for by name is narrower and more
 * specific: a Mac mini running a test rig, a mini PC bolted inside a CNC
 * cabinet, a KVM between two machines, a DisplayPort lead of the right
 * length to an HMI screen, a UPS and a PDU in a control rack, a PTZ camera
 * watching a cell.
 * Each of those is here at its real size, with its real sockets, drawing
 * what its maker says it draws.
 *
 * Conventions are the ones in `setup.ts`: mains as l, n and e with the
 * connector bundled so one click plugs it in; loads sized in watts at the
 * region voltage; signal sockets as single `io` ports that exist for reach,
 * routing and the bill of materials; DC inputs as a `vin`/`gnd` pair with a
 * resistance across them sized for the draw. Everything stands on its own
 * footprint at y = 0, centred, facing +z.
 *
 * Nothing here carries a logo or a maker's mesh. Names and dimensions are
 * facts and are used as such.
 */

/* ------------------------------------------------------------------ */
/* Materials                                                           */
/* ------------------------------------------------------------------ */

const SILVER = { color: '#C9CDD2', metal: 0.9, rough: 0.34, density: 2.7, name: 'Aluminium, blasted' }
const GRAPHITE = { color: '#3B3E43', metal: 0.85, rough: 0.4, density: 2.7, name: 'Aluminium, dark' }
const CASE = { color: '#24272C', rough: 0.55, density: 1.3 }
const STEEL_BLACK = { color: '#1D1F23', metal: 0.5, rough: 0.5, density: 7.8, name: 'Powder-coated steel' }
const RUBBER = { color: '#141518', rough: 0.95, density: 1.2 }
const HOLE = { color: '#08090B', rough: 0.6, density: 1.2 }
const PLATE = { color: '#121317', rough: 0.6, density: 1.2 }
const METAL = { color: '#B8BDC4', metal: 1, rough: 0.36, density: 7.8 }
const GLASS = { color: '#0C0E12', rough: 0.1, clearcoat: 1, density: 2.4 }
const BUTTON = { color: '#3A3D44', rough: 0.5, density: 1.2 }
const DARK_PLUG = { color: '#16181C', rough: 0.72, density: 1.2 }

/** An indicator, lit. */
const lamp = (c: string, on = true): MatRef =>
  on
    ? { color: c, rough: 0.3, density: 1.2, emissive: c, emissiveIntensity: 1.4 }
    : { color: '#2A2D33', rough: 0.6, density: 1.2 }

/* ------------------------------------------------------------------ */
/* Shared                                                              */
/* ------------------------------------------------------------------ */

const BACK: Vec3 = [0, 0, -1]
const FRONT: Vec3 = [0, 0, 1]
const LEFT: Vec3 = [-1, 0, 0]
const RIGHT: Vec3 = [1, 0, 0]
const UP: Vec3 = [0, 1, 0]
const DOWN: Vec3 = [0, -1, 0]

const int = (p: Params, k: string, d: string): number => parseInt(str(p, k, d), 10) || parseInt(d, 10)

/**
 * A body with rounded corners in plan, standing on `at`.
 *
 * A bevelled box rounds every edge by the same amount, which turns a Mac
 * mini into a pebble. These are machined from a slab: big corner radius in
 * plan, nearly square edges top and bottom.
 */
function slab(w: number, h: number, d: number, r: number, mat: MatRef, at: Vec3 = [0, 0, 0]): Solid {
  return {
    kind: 'extrude', mat, profile: { outline: roundRect(w, d, r, 0, 0, 6) }, depth: h,
    rot: [-90, 0, 0], at: [at[0], at[1] + h / 2, at[2]],
  }
}

/* Connector openings, width by height as you look at the face. */
type Opening = 'usbc' | 'usba' | 'usbb' | 'hdmi' | 'dp' | 'rj45' | 'audio' | 'sd' | 'microsd' | 'dc' | 'bnc' | 'magsafe' | 'c8' | 'c6' | 'c14' | 'c20'

const OPENING: Record<Opening, [number, number]> = {
  usbc: [9, 3.4], usba: [13, 5.6], usbb: [12, 11], hdmi: [15, 6], dp: [16, 5.4], rj45: [16, 13.5],
  audio: [6, 6], sd: [25, 2.6], microsd: [12, 1.6], dc: [8, 8], bnc: [12, 12], magsafe: [16, 4.2],
  c8: [11, 6.5], c6: [16, 12], c14: [27, 20], c20: [28, 24],
}
const ROUND = new Set<Opening>(['audio', 'dc', 'bnc'])

/** One socket on a face: drawn always, a port unless `port` is false. */
interface Jack { id: string; label: string; type: Opening; at: Vec3; dir: Vec3; port: boolean }

const jack = (id: string, label: string, type: Opening, at: Vec3, dir: Vec3, port = true): Jack =>
  ({ id, label, type, at, dir, port })

const alongX = (dir: Vec3): boolean => Math.abs(dir[0]) > 0.5
const alongY = (dir: Vec3): boolean => Math.abs(dir[1]) > 0.5

/** A cylinder stands along Y; this turns it to face along `dir`. */
const cylRot = (dir: Vec3): Vec3 => (alongX(dir) ? [0, 0, 90] : alongY(dir) ? [0, 0, 0] : [90, 0, 0])

function jackSolids(list: Jack[]): Solid[] {
  return list.map((k): Solid => {
    const [w, h] = OPENING[k.type]
    if (ROUND.has(k.type)) {
      return { kind: 'cyl', mat: HOLE, r: w / 2, h: 1.6, seg: 16, rot: cylRot(k.dir), at: k.at, noCollide: true }
    }
    const size: Vec3 = alongX(k.dir) ? [1.6, h, w] : alongY(k.dir) ? [w, 1.6, h] : [w, h, 1.6]
    return { kind: 'box', mat: HOLE, size, at: k.at, noCollide: true }
  })
}

const tip = (at: Vec3, dir: Vec3, out = 2): Vec3 => [at[0] + dir[0] * out, at[1] + dir[1] * out, at[2] + dir[2] * out]

function jackPorts(list: Jack[]): Port[] {
  return list.filter((k) => k.port).map((k): Port => ({
    id: k.id, label: k.label, kind: 'electrical', pos: tip(k.at, k.dir), dir: k.dir,
    role: 'io', imax: k.type === 'rj45' ? 0.6 : 0.5, solderable: false,
  }))
}

/** A DC input: both pins, because one pin is a floating node. */
function dcPorts(at: Vec3, dir: Vec3, imax: number, what = 'DC in'): Port[] {
  const q: Vec3 = alongX(dir) ? [0, 0, 1] : [1, 0, 0]
  const t = tip(at, dir)
  return [
    { id: 'vin', label: `${what} +`, kind: 'electrical', pos: [t[0] - q[0] * 2, t[1], t[2] - q[2] * 2], dir, role: 'power', imax, solderable: false },
    { id: 'gnd', label: `${what} GND`, kind: 'electrical', pos: [t[0] + q[0] * 2, t[1], t[2] + q[2] * 2], dir, role: 'gnd', imax, solderable: false },
  ]
}

/** A DC load: a resistance across vin and gnd that draws `w` at `v`. */
function dcLoad(vOf: (p: Params) => number, wOf: (p: Params) => number): ElectricalSpec {
  return {
    devices: (p) => [{ type: 'resistor', a: 'vin', b: 'gnd', r: vOf(p) ** 2 / Math.max(0.1, wOf(p)) }],
    limits: { vmax: 60 },
  }
}

/**
 * A mains load on a two-pin inlet.
 *
 * `load()` in setup.ts hangs a leakage resistance off the earth pin, and a
 * figure-8 inlet has no earth pin to hang it off.
 */
function load2(wOf: (p: Params) => number): ElectricalSpec {
  return {
    devices: (p) => [{ type: 'resistor', a: 'l', b: 'n', r: volts(p) ** 2 / Math.max(0.1, wOf(p)) }],
    limits: { vmax: 400 },
  }
}

const face = (id: string, label: string, pos: Vec3, dir: Vec3): Port =>
  ({ id, label, kind: 'mechanical', pos, dir, mate: { type: 'face' } })

const LOAD = (d: number, help = 'Idle at the desktop is 0; every core and the GPU flat out is 100.') => ({
  key: 'load', label: 'Load', type: 'number' as const, unit: '%', default: d, min: 0, max: 100, step: 5, group: 'Control', help,
})

/** Between an idle and a peak figure, by the load slider. */
const between = (lo: number, hi: number, p: Params, d = 10): number => lo + (hi - lo) * (num(p, 'load', d) / 100)

/**
 * The face of one mains socket, on whichever side of a body it is.
 *
 * Drawn only, never collided: a socket is a hole in the body, not a thing
 * on it. Four silhouettes cover the standards the way the power cord does.
 */
function socketFace(standard: string, at: Vec3, dir: Vec3): Solid[] {
  const shape = WALL[standard]?.shape ?? 'coupler'
  const u: Vec3 = alongX(dir) ? [0, 0, 1] : [1, 0, 0]
  const v: Vec3 = alongY(dir) ? [0, 0, 1] : [0, 1, 0]
  const ax = (k: 0 | 1 | 2, su: number, sv: number, t: number): number =>
    Math.abs(u[k]) * su + Math.abs(v[k]) * sv + Math.abs(dir[k]) * t
  const box = (du: number, dv: number, su: number, sv: number, t: number, mat: MatRef): Solid => ({
    kind: 'box', mat, noCollide: true,
    size: [ax(0, su, sv, t), ax(1, su, sv, t), ax(2, su, sv, t)],
    at: [at[0] + u[0] * du + v[0] * dv, at[1] + u[1] * du + v[1] * dv, at[2] + u[2] * du + v[2] * dv],
  })
  if (shape === 'rect3') {
    return [box(0, 0, 38, 38, 1.2, PLATE), box(0, 10, 8, 3.6, 1.6, HOLE), box(-11, -5, 3.6, 7, 1.6, HOLE), box(11, -5, 3.6, 7, 1.6, HOLE)]
  }
  if (shape === 'blade2' || shape === 'blade3') {
    const out = [box(0, 0, 34, 38, 1.2, PLATE), box(-6.3, 3, 2, 7, 1.6, HOLE), box(6.3, 3, 2, 7, 1.6, HOLE)]
    if (shape === 'blade3') out.push(box(0, -9, 4.5, 4.5, 1.6, HOLE))
    return out
  }
  if (shape === 'coupler') {
    const big = standard === 'iec-c20'
    return [
      box(0, 0, big ? 28 : 25, big ? 24 : 19, 1.2, PLATE),
      box(-4, 2, big ? 6 : 1.8, big ? 1.8 : 6, 1.6, HOLE), box(4, 2, big ? 6 : 1.8, big ? 1.8 : 6, 1.6, HOLE),
      box(0, -5, 2.6, 4, 1.6, HOLE),
    ]
  }
  // A round recess with two pins: Schuko and its relatives.
  return [
    box(0, 0, 38, 38, 1.2, PLATE),
    { kind: 'cyl', mat: { color: '#1A1C20', rough: 0.6, density: 1.2 }, r: 17, h: 1.6, seg: 24, rot: cylRot(dir), at, noCollide: true },
    box(-9.5, 0, 4.8, 4.8, 2, HOLE), box(9.5, 0, 4.8, 4.8, 2, HOLE),
  ]
}

/** Each conductor a standard carries, from an internal bus to a socket. */
function tie(bus: string, prefix: string, standard: string): DeviceModel[] {
  return lines(standard).map((line): DeviceModel => ({ type: 'short', a: `${bus}-${line}`, b: `${prefix}${line}` }))
}

/** An inlet or plug onto an internal bus, through the resistance of its cord. */
function feed(bus: string, standard: string, ohm: number): DeviceModel[] {
  return lines(standard).map((line): DeviceModel =>
    line === 'e' ? { type: 'short', a: 'e', b: `${bus}-e` } : { type: 'resistor', a: line, b: `${bus}-${line}`, r: ohm })
}

/* ================================================================== */
/* Apple desktops                                                      */
/* ================================================================== */

interface Chip { label: string; idle: number; max: number; grams: number; price: number; tb: string }

/*
 * Idle and maximum are Apple's own figures, measured at the wall with
 * everything included (support.apple.com/103253 and /102027). The chips
 * share a body, so the choice changes the draw, the weight and the price.
 */
const MINI_CHIPS: Record<string, Chip> = {
  m4: { label: 'M4, 2024', idle: 4, max: 65, grams: 670, price: 599, tb: 'Thunderbolt 4' },
  'm4-pro': { label: 'M4 Pro, 2024', idle: 5, max: 140, grams: 730, price: 1399, tb: 'Thunderbolt 5' },
  m6: { label: 'M6', idle: 4, max: 70, grams: 670, price: 599, tb: 'Thunderbolt 4' },
  'm5-pro': { label: 'M5 Pro', idle: 6, max: 145, grams: 730, price: 1399, tb: 'Thunderbolt 5' },
}
const miniChip = (p: Params): Chip => MINI_CHIPS[str(p, 'chip', 'm4')] ?? MINI_CHIPS.m4

function macMiniJacks(p: Params): Jack[] {
  const c = miniChip(p)
  const y = 17
  return [
    jack('inlet', 'Power inlet, IEC C7', 'c8', [-46, y, -63.5], BACK, false),
    jack('eth', 'Ethernet', 'rj45', [-26, y, -63.5], BACK),
    jack('hdmi', 'HDMI out', 'hdmi', [-6, y, -63.5], BACK),
    jack('tb1', `${c.tb} 1`, 'usbc', [13, y, -63.5], BACK),
    jack('tb2', `${c.tb} 2`, 'usbc', [27, y, -63.5], BACK),
    jack('tb3', `${c.tb} 3`, 'usbc', [41, y, -63.5], BACK),
    jack('usbc1', 'Front USB-C 1, 10 Gb/s', 'usbc', [-17, y, 63.5], FRONT),
    jack('usbc2', 'Front USB-C 2, 10 Gb/s', 'usbc', [-5, y, 63.5], FRONT),
    jack('audio', 'Headphone jack', 'audio', [9, y, 63.5], FRONT, false),
  ]
}

const macMini: PartDef = {
  id: 'mac-mini',
  name: 'Mac mini',
  category: 'computer',
  blurb: 'A 127 mm square computer with its supply inside, to run a rig',
  tags: ['mac mini', 'mac', 'apple', 'macos', 'mini pc', 'desktop', 'computer', 'small form factor', 'sff', 'm4', 'm4 pro', 'thunderbolt'],
  doc: {
    manufacturer: 'Apple',
    price: 599,
    description:
      'Apple Mac mini in its 2024 body, 127 × 127 × 50 mm with the supply inside and a figure-8 mains inlet, often the computer on a test rig, a print farm or a rack shelf. Idle and peak draw are Apple’s wall measurements for each chip.',
  },
  params: [
    REGION_PARAM,
    { key: 'chip', label: 'Chip', type: 'enum', default: 'm4', group: 'Mac', options: Object.entries(MINI_CHIPS).map(([value, c]) => ({ value, label: c.label })) },
    LOAD(10),
  ],
  solids: (p) => [
    // The black foot it stands on, inset from the edge.
    { kind: 'cyl', mat: RUBBER, r: 52, h: 2, seg: 48, at: [0, 1, 0] },
    slab(127, 48, 127, 18, SILVER, [0, 2, 0]),
    { kind: 'cyl', mat: lamp('#F4F7FA'), r: 1, h: 1, seg: 10, rot: [90, 0, 0], at: [52, 26, 63.6], noCollide: true },
    ...jackSolids(macMiniJacks(p)),
  ],
  ports: (p) => [
    ...jackPorts(macMiniJacks(p)),
    ...mainsPorts([-46, 17, -65.5], BACK, '', [5, 0, 0], 'iec-c8'),
    face('base', 'Desk', [0, 0, 0], DOWN),
  ],
  electrical: load2((p) => between(miniChip(p).idle, miniChip(p).max, p)),
  mass: (p) => miniChip(p).grams,
  price: (p) => miniChip(p).price,
  readouts: (p) => {
    const c = miniChip(p)
    const w = between(c.idle, c.max, p)
    return [
      { label: 'Drawing now', value: `${w.toFixed(0)} W, ${amps(p, w)}` },
      { label: 'Apple measures', value: `${c.idle} W idle, ${c.max} W flat out` },
      { label: 'Ports', value: `3 × ${c.tb}, HDMI and Ethernet behind; 2 × USB-C and headphones in front` },
      { label: 'Size', value: '127 × 127 mm, 50 mm tall' },
    ]
  },
}

interface StudioChip extends Chip { ultra: boolean }

const STUDIO_CHIPS: Record<string, StudioChip> = {
  'm4-max': { label: 'M4 Max, 2025', idle: 6, max: 145, grams: 2740, price: 1999, tb: 'Thunderbolt 5', ultra: false },
  'm3-ultra': { label: 'M3 Ultra, 2025', idle: 9, max: 270, grams: 3640, price: 3999, tb: 'Thunderbolt 5', ultra: true },
  'm5-max': { label: 'M5 Max', idle: 7, max: 200, grams: 2700, price: 1999, tb: 'Thunderbolt 5', ultra: false },
  'm5-ultra': { label: 'M5 Ultra', idle: 9, max: 385, grams: 3600, price: 3999, tb: 'Thunderbolt 5', ultra: true },
}
const studioChip = (p: Params): StudioChip => STUDIO_CHIPS[str(p, 'chip', 'm4-max')] ?? STUDIO_CHIPS['m4-max']

function macStudioJacks(p: Params): Jack[] {
  const c = studioChip(p)
  const y = 28
  const z = -98.5
  const front = c.ultra ? 'Front Thunderbolt 5' : 'Front USB-C, 10 Gb/s'
  return [
    jack('inlet', 'Power inlet', 'c6', [-78, y, z], BACK, false),
    jack('tb1', 'Thunderbolt 5, 1', 'usbc', [-56, y, z], BACK),
    jack('tb2', 'Thunderbolt 5, 2', 'usbc', [-42, y, z], BACK),
    jack('tb3', 'Thunderbolt 5, 3', 'usbc', [-28, y, z], BACK),
    jack('tb4', 'Thunderbolt 5, 4', 'usbc', [-14, y, z], BACK),
    jack('eth', '10 Gb Ethernet', 'rj45', [6, y, z], BACK),
    jack('usba1', 'USB-A 1', 'usba', [28, y, z], BACK),
    jack('usba2', 'USB-A 2', 'usba', [46, y, z], BACK),
    jack('hdmi', 'HDMI 2.1 out', 'hdmi', [66, y, z], BACK),
    jack('audio', 'Headphone jack', 'audio', [84, y, z], BACK, false),
    jack('front1', `${front} 1`, 'usbc', [-62, 22, 98.5], FRONT),
    jack('front2', `${front} 2`, 'usbc', [-48, 22, 98.5], FRONT),
    jack('sd', 'SDXC card slot', 'sd', [-20, 22, 98.5], FRONT, false),
  ]
}

const macStudio: PartDef = {
  id: 'mac-studio',
  name: 'Mac Studio',
  category: 'computer',
  blurb: 'Apple’s 197 mm square workstation, for CAD, simulation and rendering',
  tags: ['mac studio', 'mac', 'apple', 'macos', 'workstation', 'desktop', 'computer', 'm4 max', 'm3 ultra', 'ultra', 'thunderbolt 5', 'studio'],
  doc: {
    manufacturer: 'Apple',
    price: 1999,
    description:
      'Apple Mac Studio, 197 × 197 × 95 mm with a 480 W supply inside and a cloverleaf inlet, for CAD, simulation and rendering beside a machine or in a rack. Idle and peak draw are Apple’s wall measurements; the Ultra chips make the two front USB-C ports Thunderbolt 5.',
  },
  params: [
    REGION_PARAM,
    { key: 'chip', label: 'Chip', type: 'enum', default: 'm4-max', group: 'Mac', options: Object.entries(STUDIO_CHIPS).map(([value, c]) => ({ value, label: c.label })) },
    LOAD(10),
  ],
  solids: (p) => [
    // The vented foot: air goes in round the base and out of the back.
    { kind: 'cyl', mat: { color: '#1E2024', rough: 0.85, density: 1.2, name: 'Perforated base' }, r: 84, h: 8, seg: 56, at: [0, 4, 0] },
    slab(197, 87, 197, 26, SILVER, [0, 8, 0]),
    { kind: 'cyl', mat: lamp('#F4F7FA'), r: 1.2, h: 1, seg: 10, rot: [90, 0, 0], at: [80, 22, 98.6], noCollide: true },
    ...jackSolids(macStudioJacks(p)),
  ],
  ports: (p) => [
    ...jackPorts(macStudioJacks(p)),
    ...mainsPorts([-78, 28, -100.5], BACK, '', [5, 0, 0], 'iec-c6'),
    face('base', 'Desk', [0, 0, 0], DOWN),
  ],
  electrical: load((p) => between(studioChip(p).idle, studioChip(p).max, p)),
  mass: (p) => studioChip(p).grams,
  price: (p) => studioChip(p).price,
  readouts: (p) => {
    const c = studioChip(p)
    const w = between(c.idle, c.max, p)
    return [
      { label: 'Drawing now', value: `${w.toFixed(0)} W, ${amps(p, w)}` },
      { label: 'Apple measures', value: `${c.idle} W idle, ${c.max} W flat out; the supply is rated 480 W` },
      { label: 'Ports', value: `4 × Thunderbolt 5, 2 × USB-A, HDMI, 10 Gb Ethernet behind; ${c.ultra ? '2 × Thunderbolt 5' : '2 × USB-C'} and SD in front` },
      { label: 'Size', value: '197 × 197 mm, 95 mm tall' },
    ]
  },
}

/* ================================================================== */
/* MacBook                                                             */
/* ================================================================== */

interface Book { label: string; w: number; t: number; d: number; grams: number; price: number; charge: number; pro: boolean }

/*
 * Sizes and weights from apple.com/macbook-air/specs and
 * /macbook-pro/specs. `charge` is the adapter it ships with, which is what
 * it can pull while working and charging at once.
 */
const BOOKS: Record<string, Book> = {
  air13: { label: 'MacBook Air 13-inch', w: 304.1, t: 11.3, d: 215, grams: 1230, price: 999, charge: 40, pro: false },
  air15: { label: 'MacBook Air 15-inch', w: 340.4, t: 11.5, d: 237.6, grams: 1510, price: 1199, charge: 40, pro: false },
  pro14: { label: 'MacBook Pro 14-inch', w: 312.6, t: 15.5, d: 221.2, grams: 1550, price: 1599, charge: 70, pro: true },
  pro16: { label: 'MacBook Pro 16-inch', w: 355.7, t: 16.8, d: 248.1, grams: 2140, price: 2499, charge: 140, pro: true },
}
const bookOf = (p: Params): Book => BOOKS[str(p, 'model', 'pro14')] ?? BOOKS.pro14

function bookJacks(p: Params): Jack[] {
  const b = bookOf(p)
  const y = (b.t * 0.6) / 2
  const xl = -b.w / 2
  const xr = b.w / 2
  const z0 = -b.d / 2
  const out: Jack[] = [
    jack('magsafe-port', 'MagSafe 3', 'magsafe', [xl, y, z0 + 34], LEFT, false),
    jack('tb1-port', 'Thunderbolt 1', 'usbc', [xl, y, z0 + 58], LEFT, false),
    jack('tb2', 'Thunderbolt 2', 'usbc', [xl, y, z0 + 72], LEFT),
  ]
  if (b.pro) {
    out.push(jack('audio', 'Headphone jack', 'audio', [xl, y, z0 + 92], LEFT, false))
    out.push(jack('tb3', 'Thunderbolt 3', 'usbc', [xr, y, z0 + 58], RIGHT))
    out.push(jack('hdmi', 'HDMI out', 'hdmi', [xr, y, z0 + 78], RIGHT))
    out.push(jack('sd', 'SDXC card slot', 'sd', [xr, y, -z0 - 52], RIGHT, false))
  } else {
    out.push(jack('audio', 'Headphone jack', 'audio', [xr, y, z0 + 50], RIGHT, false))
  }
  return out
}

const macbook: PartDef = {
  id: 'macbook',
  name: 'MacBook',
  category: 'computer',
  blurb: 'MacBook Air or Pro at its real size, open on a bench or shut',
  tags: ['macbook', 'macbook pro', 'macbook air', 'mac', 'apple', 'laptop', 'notebook', 'macos', 'magsafe', 'thunderbolt', 'computer'],
  doc: {
    manufacturer: 'Apple',
    price: 1599,
    description:
      'The four current MacBook bodies at Apple’s published sizes, for the laptop that programs and watches a machine. It charges through MagSafe or Thunderbolt 1, whichever is fed, so a dock on one cable powers it.',
  },
  params: [
    { key: 'model', label: 'Model', type: 'enum', default: 'pro14', group: 'MacBook', options: Object.entries(BOOKS).map(([value, b]) => ({ value, label: b.label })) },
    { key: 'finish', label: 'Finish', type: 'enum', default: 'silver', group: 'MacBook', options: [{ value: 'silver', label: 'Silver' }, { value: 'dark', label: 'Space black, midnight or grey' }] },
    { key: 'lid', label: 'Lid angle', type: 'number', unit: '°', default: 110, min: 0, max: 135, step: 5, group: 'MacBook', help: '0 is shut, for clamshell use behind a monitor.' },
    { key: 'on', label: 'On', type: 'bool', default: true, group: 'Control' },
    LOAD(30, 'How hard it is working while it charges. 100 takes the whole adapter.'),
  ],
  solids: (p) => {
    const b = bookOf(p)
    const shell = str(p, 'finish', 'silver') === 'dark' ? GRAPHITE : SILVER
    const tb = b.t * 0.6
    const tl = b.t - tb
    const deg = num(p, 'lid', 110)
    const a = (deg * Math.PI) / 180
    const L = b.d - 1
    // The lid turns about the back edge of the base. `u` runs up the lid
    // from the hinge, `n` is out of its back.
    const hinge: Vec3 = [0, tb, -b.d / 2 + 0.5]
    const u: Vec3 = [0, Math.sin(a), Math.cos(a)]
    const n: Vec3 = [0, Math.cos(a), -Math.sin(a)]
    const lidAt: Vec3 = [0, hinge[1] + (u[1] * L) / 2 + (n[1] * tl) / 2, hinge[2] + (u[2] * L) / 2 + (n[2] * tl) / 2]
    const glassAt: Vec3 = [0, lidAt[1] - n[1] * (tl / 2 + 0.25), lidAt[2] - n[2] * (tl / 2 + 0.25)]
    const rot: Vec3 = [90 - deg, 0, 0]
    return [
      slab(b.w, tb, b.d, 9, shell),
      { kind: 'box', mat: { color: '#16181B', rough: 0.8, density: 1.2 }, size: [b.w * 0.8, 0.3, b.d * 0.38], at: [0, tb + 0.1, -b.d * 0.1], noCollide: true },
      { kind: 'box', mat: { ...shell, rough: 0.2 }, size: [b.w * 0.42, 0.3, b.d * 0.3], at: [0, tb + 0.1, b.d * 0.29], noCollide: true },
      { kind: 'box', mat: shell, size: [b.w, L, tl], at: lidAt, rot, bevel: Math.min(2, tl / 3) },
      { kind: 'box', mat: screen(bool(p, 'on', true), '#4C6E9E'), size: [b.w - 12, L - 14, 0.4], at: glassAt, rot, noCollide: true },
      ...jackSolids(bookJacks(p)),
    ]
  },
  ports: (p) => {
    const b = bookOf(p)
    const y = (b.t * 0.6) / 2
    const x = -b.w / 2 - 2
    const z0 = -b.d / 2
    return [
      { id: 'magsafe', label: 'MagSafe 3 +', kind: 'electrical', pos: [x, y, z0 + 31], dir: LEFT, role: 'power', imax: 5, solderable: false },
      { id: 'magsafeg', label: 'MagSafe 3 GND', kind: 'electrical', pos: [x, y, z0 + 37], dir: LEFT, role: 'gnd', imax: 5, solderable: false },
      { id: 'usbc', label: 'Thunderbolt 1, charge in +', kind: 'electrical', pos: [x, y, z0 + 56], dir: LEFT, role: 'power', imax: 5, solderable: false },
      { id: 'usbcg', label: 'Thunderbolt 1, GND', kind: 'electrical', pos: [x, y, z0 + 60], dir: LEFT, role: 'gnd', imax: 5, solderable: false },
      ...jackPorts(bookJacks(p)),
      face('base', 'Desk', [0, 0, 0], DOWN),
    ]
  },
  electrical: {
    /* Two ways in, one battery: whichever input is fed charges it. */
    devices: (p) => {
      const b = bookOf(p)
      const draw = bool(p, 'on', true) ? b.charge * (0.12 + 0.88 * (num(p, 'load', 30) / 100)) : 0.5
      return [
        { type: 'diode', a: 'usbc', c: '#rail' },
        { type: 'diode', a: 'magsafe', c: '#rail' },
        { type: 'short', a: 'magsafeg', b: 'usbcg' },
        { type: 'resistor', a: '#rail', b: 'usbcg', r: 400 / Math.max(0.5, draw) },
      ]
    },
    limits: { vmax: 28 },
  },
  mass: (p) => bookOf(p).grams,
  price: (p) => bookOf(p).price,
  readouts: (p) => {
    const b = bookOf(p)
    const deg = num(p, 'lid', 110)
    const lidH = b.t * 0.6 + Math.sin((deg * Math.PI) / 180) * (b.d - 1)
    return [
      { label: 'Footprint', value: `${b.w} × ${b.d} mm, ${b.t} mm closed` },
      { label: 'Lid height', value: deg === 0 ? 'Shut' : `${lidH.toFixed(0)} mm at ${deg}°` },
      { label: 'Adapter', value: `${b.charge} W over MagSafe or USB-C` },
      { label: 'Ports', value: b.pro ? '3 × Thunderbolt, HDMI, SD, MagSafe' : '2 × Thunderbolt, MagSafe' },
    ]
  },
}

/* ================================================================== */
/* iMac                                                                */
/* ================================================================== */

const IMAC_COLOURS: Record<string, [string, string]> = {
  blue: ['Blue', '#6E8FB5'],
  green: ['Green', '#7FA88A'],
  pink: ['Pink', '#D9A3A0'],
  silver: ['Silver', '#D3D6DA'],
  yellow: ['Yellow', '#E0C46E'],
  orange: ['Orange', '#E0916A'],
  purple: ['Purple', '#A592C2'],
}

const IMAC_LIFT = 36
const IMAC_H = 425
const IMAC_Z = -8

function imacJacks(p: Params): Jack[] {
  const four = str(p, 'ports', '4') === '4'
  const z = IMAC_Z - 5.75
  const y = 70
  const out: Jack[] = [
    jack('inlet', 'Power, from its brick', 'c8', [-110, y, z], BACK, false),
    jack('eth', 'Ethernet, on the power brick', 'rj45', [-135, y, z], BACK),
    jack('tb1', 'Thunderbolt 1', 'usbc', [-230, y, z], BACK),
    jack('tb2', 'Thunderbolt 2', 'usbc', [-216, y, z], BACK),
  ]
  if (four) {
    out.push(jack('tb3', 'Thunderbolt 3', 'usbc', [-202, y, z], BACK))
    out.push(jack('tb4', 'Thunderbolt 4', 'usbc', [-188, y, z], BACK))
  }
  return out
}

const imac: PartDef = {
  id: 'imac',
  name: 'iMac 24-inch',
  category: 'computer',
  blurb: 'Apple’s all-in-one, 547 mm wide on its stand',
  tags: ['imac', 'mac', 'apple', 'all in one', 'aio', 'macos', 'desktop', 'computer', '24 inch', 'retina'],
  doc: {
    manufacturer: 'Apple',
    price: 1299,
    description:
      'Apple iMac 24-inch, 547 × 461 × 147 mm at the stand and 4.4 kg, for a design station where the screen is the computer. It runs from a 143 W external brick that carries the Ethernet socket; idle and peak draw are Apple’s figures for the M4 model.',
  },
  params: [
    REGION_PARAM,
    { key: 'ports', label: 'Model', type: 'enum', default: '4', group: 'iMac', options: [{ value: '2', label: 'Two Thunderbolt ports' }, { value: '4', label: 'Four Thunderbolt ports' }] },
    { key: 'colour', label: 'Colour', type: 'enum', default: 'blue', group: 'iMac', options: Object.entries(IMAC_COLOURS).map(([value, [label]]) => ({ value, label })) },
    { key: 'on', label: 'On', type: 'bool', default: true, group: 'Control' },
    LOAD(10),
  ],
  solids: (p) => {
    const [, hex] = IMAC_COLOURS[str(p, 'colour', 'blue')] ?? IMAC_COLOURS.blue
    const shell = { color: hex, metal: 0.7, rough: 0.38, density: 2.7 }
    const top = IMAC_LIFT + IMAC_H
    return [
      { kind: 'box', mat: shell, size: [547, IMAC_H, 11.5], at: [0, IMAC_LIFT + IMAC_H / 2, IMAC_Z], bevel: 3 },
      // The white bezel, the picture, and the coloured chin under it.
      { kind: 'box', mat: { color: '#F2F2F0', rough: 0.4, density: 2.4 }, size: [541, IMAC_H - 106, 0.6], at: [0, top - (IMAC_H - 106) / 2, IMAC_Z + 5.9], noCollide: true },
      { kind: 'box', mat: screen(bool(p, 'on', true), '#6C8FC0'), size: [521, 293, 0.6], at: [0, top - 12 - 146.5, IMAC_Z + 6.3], noCollide: true },
      { kind: 'box', mat: { ...shell, rough: 0.3 }, size: [547, 106, 0.6], at: [0, IMAC_LIFT + 53, IMAC_Z + 5.9], noCollide: true },
      // The stand: a foot and a leaning plate.
      { kind: 'box', mat: shell, size: [140, 5, 147], at: [0, 2.5, 0] },
      { kind: 'box', mat: shell, size: [140, 200, 5], at: [0, 102.5, -37], rot: [13.3, 0, 0] },
      ...jackSolids(imacJacks(p)),
    ]
  },
  ports: (p) => [
    ...jackPorts(imacJacks(p)),
    ...mainsPorts([-110, 70, IMAC_Z - 7.75], BACK, '', [5, 0, 0], 'iec-c8'),
    face('base', 'Desk', [0, 0, 0], DOWN),
  ],
  electrical: load2((p) => (bool(p, 'on', true) ? between(43, 100, p) : 1)),
  mass: (p) => (str(p, 'ports', '4') === '4' ? 4440 : 4420),
  price: (p) => (str(p, 'ports', '4') === '4' ? 1499 : 1299),
  readouts: (p) => {
    const w = bool(p, 'on', true) ? between(43, 100, p) : 1
    return [
      { label: 'Drawing now', value: `${w.toFixed(0)} W, ${amps(p, w)}` },
      { label: 'Apple measures', value: '43 W idle with the screen lit, 100 W flat out' },
      { label: 'Size', value: '547 × 461 mm, 147 mm deep at the stand' },
      { label: 'Screen', value: '24-inch class, 4.5K, 521 × 293 mm of picture' },
    ]
  },
}

/* ================================================================== */
/* Mini PCs and office desktops                                        */
/* ================================================================== */

interface MiniForm { label: string; w: number; h: number; d: number; r: number; grams: number; idle: number; max: number; brick: number; price: number }

/*
 * NUC-class sizes are Intel's NUC 13 Pro kits, which ASUS now builds; the
 * one-litre business size is the Dell OptiPlex Micro, Lenovo ThinkCentre
 * Tiny and HP Elite Mini, which all land within a few millimetres of it.
 */
const MINI_FORMS: Record<string, MiniForm> = {
  slim: { label: 'NUC-class, slim', w: 117, h: 37, d: 112, r: 8, grams: 600, idle: 6, max: 85, brick: 120, price: 550 },
  tall: { label: 'NUC-class, tall, with a 2.5-inch bay', w: 117, h: 54, d: 112, r: 8, grams: 720, idle: 6, max: 85, brick: 120, price: 580 },
  tiny: { label: 'One-litre business PC', w: 182, h: 36, d: 178, r: 3, grams: 1250, idle: 5, max: 60, brick: 90, price: 750 },
}
const miniForm = (p: Params): MiniForm => MINI_FORMS[str(p, 'form', 'slim')] ?? MINI_FORMS.slim
const miniVolts = (p: Params): number => (str(p, 'input', 'barrel') === 'usbc' ? 20 : 19)

function miniPcJacks(p: Params): Jack[] {
  const f = miniForm(p)
  const zb = -f.d / 2
  const zf = f.d / 2
  const lo = 13
  const hi = f.h - 10
  const usbcIn = str(p, 'input', 'barrel') === 'usbc'
  return [
    jack('power', usbcIn ? 'USB-C power in' : 'DC in, barrel', usbcIn ? 'usbc' : 'dc', [-48, lo, zb], BACK, false),
    jack('hdmi1', 'HDMI 1', 'hdmi', [-31, lo, zb], BACK),
    jack('hdmi2', 'HDMI 2', 'hdmi', [-13, lo, zb], BACK),
    jack('eth', '2.5 Gb Ethernet', 'rj45', [8, lo, zb], BACK),
    jack('usba3', 'USB-A 3', 'usba', [28, lo, zb], BACK),
    jack('usba4', 'USB-A 4', 'usba', [44, lo, zb], BACK),
    jack('tb1', 'Thunderbolt 4, 1', 'usbc', [-8, hi, zb], BACK),
    jack('tb2', 'Thunderbolt 4, 2', 'usbc', [6, hi, zb], BACK),
    jack('usba1', 'Front USB-A 1', 'usba', [-30, f.h / 2, zf], FRONT),
    jack('usba2', 'Front USB-A 2', 'usba', [-14, f.h / 2, zf], FRONT),
    jack('usbc1', 'Front USB-C', 'usbc', [2, f.h / 2, zf], FRONT),
    jack('audio', 'Headset jack', 'audio', [16, f.h / 2, zf], FRONT, false),
  ]
}

const miniPc: PartDef = {
  id: 'mini-pc',
  name: 'Mini PC',
  category: 'computer',
  blurb: 'A NUC or one-litre PC that runs a rig, a CNC or an HMI',
  tags: ['mini pc', 'nuc', 'pc', 'small form factor', 'sff', 'tiny pc', 'micro pc', 'ultra compact', '1 litre', 'optiplex micro', 'thinkcentre tiny', 'elitedesk mini', 'computer', 'desktop', 'vesa'],
  doc: {
    price: 550,
    description:
      'A small PC on an external brick that bolts behind a monitor or inside a cabinet on a VESA bracket, the usual computer for a test rig, a CNC sender or an HMI. Three common bodies: the NUC-class slim and tall kits, and the one-litre business size Dell, Lenovo and HP all build to.',
  },
  params: [
    { key: 'form', label: 'Body', type: 'enum', default: 'slim', group: 'PC', options: Object.entries(MINI_FORMS).map(([value, f]) => ({ value, label: f.label })) },
    { key: 'input', label: 'Power in', type: 'enum', default: 'barrel', group: 'Power', options: [{ value: 'barrel', label: '19 V barrel' }, { value: 'usbc', label: 'USB-C, 20 V' }] },
    LOAD(10),
  ],
  solids: (p) => {
    const f = miniForm(p)
    const out: Solid[] = []
    for (const sx of [-1, 1] as const) {
      for (const sz of [-1, 1] as const) {
        out.push({ kind: 'cyl', mat: RUBBER, r: 6, h: 2, seg: 14, at: [sx * (f.w / 2 - 14), 1, sz * (f.d / 2 - 14)] })
      }
    }
    out.push(slab(f.w, f.h - 2, f.d, f.r, f.r > 5 ? CASE : { color: '#2B2E33', metal: 0.4, rough: 0.5, density: 2 }, [0, 2, 0]))
    out.push({ kind: 'box', mat: { color: '#111215', rough: 0.3, clearcoat: 0.6, density: 1.2 }, size: [f.w - 10, 0.4, f.d - 10], at: [0, f.h + 0.1, 0], noCollide: true })
    out.push({ kind: 'cyl', mat: lamp('#5AA8FF'), r: 3.5, h: 1.6, seg: 16, rot: [90, 0, 0], at: [f.w / 2 - 16, f.h / 2, f.d / 2], noCollide: true })
    out.push(...jackSolids(miniPcJacks(p)))
    return out
  },
  ports: (p) => {
    const f = miniForm(p)
    const usbcIn = str(p, 'input', 'barrel') === 'usbc'
    return [
      ...jackPorts(miniPcJacks(p)),
      ...dcPorts([-48, 13, -f.d / 2], BACK, 7, usbcIn ? 'USB-C power in' : 'DC in'),
      face('vesa', 'VESA bracket, underside', [0, 0, 0], DOWN),
    ]
  },
  electrical: dcLoad(miniVolts, (p) => between(miniForm(p).idle, miniForm(p).max, p)),
  mass: (p) => miniForm(p).grams,
  price: (p) => miniForm(p).price,
  readouts: (p) => {
    const f = miniForm(p)
    const w = between(f.idle, f.max, p)
    const v = miniVolts(p)
    return [
      { label: 'Drawing now', value: `${w.toFixed(0)} W, ${(w / v).toFixed(2)} A at ${v} V` },
      { label: 'Brick', value: `${f.brick} W` },
      { label: 'Size', value: `${f.w} × ${f.d} mm, ${f.h} mm tall, ${((f.w * f.h * f.d) / 1e6).toFixed(2)} L` },
      { label: 'Mounts', value: 'Behind a monitor on a VESA 75 or 100 bracket' },
    ]
  },
}

/*
 * The Dell OptiPlex SFF body, 290 × 92.6 × 292.8 mm, which is what the
 * Lenovo and HP small-form-factor machines are within a centimetre of.
 * Laid out lying flat; stood up it is turned about its front-to-back axis.
 */
const SFF_W = 290
const SFF_H = 93
const SFF_D = 293

const sffUpright = (p: Params): boolean => str(p, 'stand', 'upright') === 'upright'
/** A point given in the lying-flat frame, in whichever way up it is. */
const sffAt = (p: Params, x: number, y: number, z: number): Vec3 =>
  sffUpright(p) ? [-(y - SFF_H / 2), x + SFF_W / 2, z] : [x, y, z]

function sffJacks(p: Params): Jack[] {
  const zb = -SFF_D / 2
  const zf = SFF_D / 2
  const at = (x: number, y: number, z: number): Vec3 => sffAt(p, x, y, z)
  return [
    jack('inlet', 'Power inlet, IEC C14', 'c14', at(112, 50, zb), BACK, false),
    jack('dp1', 'DisplayPort 1', 'dp', at(-124, 26, zb), BACK),
    jack('dp2', 'DisplayPort 2', 'dp', at(-104, 26, zb), BACK),
    jack('hdmi', 'HDMI out', 'hdmi', at(-84, 26, zb), BACK),
    jack('eth', 'Ethernet', 'rj45', at(-124, 52, zb), BACK),
    jack('usba1', 'USB-A 1', 'usba', at(-102, 48, zb), BACK),
    jack('usba2', 'USB-A 2', 'usba', at(-84, 48, zb), BACK),
    jack('usba3', 'USB-A 3', 'usba', at(-102, 62, zb), BACK),
    jack('usba4', 'USB-A 4', 'usba', at(-84, 62, zb), BACK),
    jack('usbc', 'Front USB-C', 'usbc', at(100, 66, zf), FRONT),
    jack('usba5', 'Front USB-A 1', 'usba', at(82, 66, zf), FRONT),
    jack('usba6', 'Front USB-A 2', 'usba', at(64, 66, zf), FRONT),
    jack('audio', 'Headset jack', 'audio', at(50, 66, zf), FRONT, false),
  ]
}

const pcSff: PartDef = {
  id: 'pc-sff',
  name: 'Small form factor PC',
  category: 'computer',
  blurb: 'A 93 mm thin desktop with room for one low-profile card',
  tags: ['small form factor pc', 'sff', 'small form factor', 'office pc', 'business desktop', 'desktop', 'pc', 'computer', 'optiplex', 'thinkcentre', 'elitedesk', 'compact desktop'],
  doc: {
    price: 700,
    description:
      'A business small-form-factor desktop, 290 × 93 × 293 mm, with its supply inside on an IEC inlet and room for one low-profile card, such as a motion controller or a frame grabber that a mini PC cannot take. It lies flat on a shelf or stands upright beside the machine.',
  },
  params: [
    REGION_PARAM,
    { key: 'stand', label: 'Orientation', type: 'enum', default: 'upright', group: 'PC', options: [{ value: 'upright', label: 'Standing on its side' }, { value: 'flat', label: 'Lying flat' }] },
    { key: 'gpu', label: 'Low-profile graphics card', type: 'bool', default: false, group: 'PC' },
    LOAD(10),
  ],
  solids: (p) => {
    const up = sffUpright(p)
    const size: Vec3 = up ? [SFF_H, SFF_W, SFF_D] : [SFF_W, SFF_H, SFF_D]
    const out: Solid[] = [
      { kind: 'box', mat: { color: '#1F2226', metal: 0.3, rough: 0.55, density: 1.6 }, size, at: [0, size[1] / 2, 0], bevel: 3 },
      // The vented front.
      { kind: 'box', mat: { color: '#121316', rough: 0.85, density: 1.2 }, size: up ? [SFF_H - 16, SFF_W - 30, 0.8] : [SFF_W - 30, SFF_H - 16, 0.8], at: [0, size[1] / 2, SFF_D / 2 + 0.1], noCollide: true },
      { kind: 'cyl', mat: lamp('#F4F7FA'), r: 4, h: 1.6, seg: 16, rot: [90, 0, 0], at: sffAt(p, 122, 66, SFF_D / 2), noCollide: true },
      ...jackSolids(sffJacks(p)),
    ]
    // Expansion slot covers on the back.
    for (let i = 0; i < 3; i++) {
      const c = sffAt(p, -40 + i * 22, 46, -SFF_D / 2)
      out.push({ kind: 'box', mat: { color: '#3A3D42', metal: 0.6, rough: 0.5, density: 7.8 }, size: up ? [60, 14, 1.2] : [14, 60, 1.2], at: c, noCollide: true })
    }
    return out
  },
  ports: (p) => [
    ...jackPorts(sffJacks(p)),
    ...mainsPorts(tip(sffAt(p, 112, 50, -SFF_D / 2), BACK), BACK, '', [6, 0, 0]),
    face('base', 'Desk', [0, 0, 0], DOWN),
  ],
  electrical: load((p) => between(12, bool(p, 'gpu', false) ? 165 : 95, p)),
  mass: (p) => (bool(p, 'gpu', false) ? 5000 : 4700),
  price: (p) => (bool(p, 'gpu', false) ? 880 : 700),
  readouts: (p) => {
    const max = bool(p, 'gpu', false) ? 165 : 95
    const w = between(12, max, p)
    return [
      { label: 'Drawing now', value: `${w.toFixed(0)} W, ${amps(p, w)}` },
      { label: 'Range', value: `about 12 W idle, ${max} W flat out` },
      { label: 'Video', value: '2 × DisplayPort and HDMI from the processor' },
      { label: 'Size', value: '290 × 93 × 293 mm' },
    ]
  },
}

/* ================================================================== */
/* Docks, switches and adapters                                        */
/* ================================================================== */

/*
 * A CalDigit TS4-sized dock: 141 mm tall, 42 wide, 113 deep, 0.64 kg, on a
 * 230 W brick. The brick's mains inlet is drawn at the dock, as the USB-C
 * dock does, because it is one thing on the bill and one thing to plug in.
 */
const TBD_W = 42
const TBD_H = 141
const TBD_D = 113

function tbDockJacks(): Jack[] {
  const zb = -TBD_D / 2
  const zf = TBD_D / 2
  return [
    jack('host-port', 'Thunderbolt host', 'usbc', [0, 125, zb], BACK, false),
    jack('tb1', 'Thunderbolt out 1', 'usbc', [0, 111, zb], BACK),
    jack('tb2', 'Thunderbolt out 2', 'usbc', [0, 99, zb], BACK),
    jack('tb3', 'Thunderbolt out 3', 'usbc', [0, 87, zb], BACK),
    jack('dp', 'DisplayPort 1.4', 'dp', [0, 73, zb], BACK),
    jack('eth', '2.5 Gb Ethernet', 'rj45', [0, 56, zb], BACK),
    jack('usba3', 'USB-A 3', 'usba', [0, 40, zb], BACK),
    jack('usba4', 'USB-A 4', 'usba', [0, 28, zb], BACK),
    jack('dcin', 'From the brick', 'dc', [0, 13, zb], BACK, false),
    jack('usbcf', 'Front USB-C, 20 W', 'usbc', [0, 118, zf], FRONT),
    jack('usba1', 'Front USB-A 1', 'usba', [0, 104, zf], FRONT),
    jack('usba2', 'Front USB-A 2', 'usba', [0, 91, zf], FRONT),
    jack('sd', 'SD card', 'sd', [0, 74, zf], FRONT, false),
    jack('microsd', 'microSD card', 'microsd', [0, 64, zf], FRONT, false),
    jack('audio', 'Audio', 'audio', [0, 50, zf], FRONT, false),
  ]
}

const tbHost = (p: Params): number => (str(p, 'gen', 'tb4') === 'tb5' ? 140 : 98)

const dockThunderbolt: PartDef = {
  id: 'dock-thunderbolt',
  name: 'Thunderbolt dock',
  category: 'peripheral',
  blurb: 'One cable from a laptop to its power, screens, network and drives',
  tags: ['thunderbolt dock', 'thunderbolt', 'dock', 'docking station', 'tb4', 'tb5', 'usb4', 'caldigit', 'ts4', 'macbook dock', 'laptop dock', 'desk'],
  doc: {
    price: 400,
    description:
      'A vertical Thunderbolt dock the size of a CalDigit TS4, so a laptop at a bench or a rig connects to everything with one cable. That cable carries up to 98 W of charge (140 W on Thunderbolt 5), and the dock fans it out to three more Thunderbolt ports, DisplayPort, 2.5 Gb Ethernet and USB.',
  },
  params: [
    REGION_PARAM,
    { key: 'gen', label: 'Generation', type: 'enum', default: 'tb4', group: 'Dock', options: [{ value: 'tb4', label: 'Thunderbolt 4, 40 Gb/s' }, { value: 'tb5', label: 'Thunderbolt 5, 80 Gb/s' }] },
    { key: 'host', label: 'Charging the host', type: 'number', unit: 'W', default: 60, min: 0, max: 140, step: 5, group: 'Control' },
    { key: 'draw', label: 'Peripheral draw', type: 'number', unit: 'W', default: 15, min: 0, max: 90, step: 1, group: 'Control', help: 'What the downstream ports are feeding right now.' },
  ],
  solids: () => [
    { kind: 'box', mat: GRAPHITE, size: [TBD_W, TBD_H, TBD_D], at: [0, TBD_H / 2, 0], bevel: 5 },
    { kind: 'box', mat: RUBBER, size: [TBD_W - 6, 1, TBD_D - 6], at: [0, 0.5, 0], noCollide: true },
    { kind: 'cyl', mat: lamp('#F4F7FA'), r: 1.5, h: 1, seg: 10, rot: [90, 0, 0], at: [0, 132, TBD_D / 2], noCollide: true },
    ...jackSolids(tbDockJacks()),
  ],
  ports: () => [
    { id: 'host', label: 'Thunderbolt host, data', kind: 'electrical', pos: [0, 125, -TBD_D / 2 - 2], dir: BACK, role: 'io', imax: 0.5, solderable: false },
    { id: 'hostvbus', label: 'Thunderbolt host, power +', kind: 'electrical', pos: [-4, 125, -TBD_D / 2 - 2], dir: BACK, role: 'power', imax: 5, solderable: false },
    { id: 'hostgnd', label: 'Thunderbolt host, GND', kind: 'electrical', pos: [4, 125, -TBD_D / 2 - 2], dir: BACK, role: 'gnd', imax: 5, solderable: false },
    ...jackPorts(tbDockJacks()),
    ...connectorPorts({ at: [0, 13, -TBD_D / 2 - 6], dir: BACK, standard: 'iec-c14', end: 'plug', name: 'Brick inlet', spread: [6, 0, 0], imax: 16 }),
    face('desk', 'Desk', [0, 0, 0], DOWN),
  ],
  electrical: {
    devices: (p) => {
      const v = volts(p)
      const host = Math.min(num(p, 'host', 60), tbHost(p))
      const total = (10 + host + num(p, 'draw', 15)) / 0.9
      return [
        { type: 'resistor', a: 'l', b: 'n', r: (v * v) / Math.max(1, total) },
        { type: 'resistor', a: 'e', b: 'n', r: 2e6 },
        // Power delivery settles at 20 V for anything this size.
        { type: 'vsource', v: 20, a: 'hostvbus', b: 'hostgnd', rint: 0.04 },
      ]
    },
    supplies: ['hostvbus'],
    limits: { vmax: 400 },
  },
  mass: () => 640,
  price: (p) => (str(p, 'gen', 'tb4') === 'tb5' ? 500 : 400),
  readouts: (p) => {
    const cap = tbHost(p)
    const host = Math.min(num(p, 'host', 60), cap)
    const left = 230 - 10 - host - num(p, 'draw', 15)
    return [
      { label: 'To the host', value: `up to ${cap} W; ${host} W now` },
      { label: 'Brick', value: `230 W, ${left >= 0 ? `${left} W spare` : `${-left} W over`}` },
      { label: 'Bandwidth', value: str(p, 'gen', 'tb4') === 'tb5' ? '80 Gb/s, 120 Gb/s to displays' : '40 Gb/s shared by everything downstream' },
      { label: 'Size', value: '141 × 42 × 113 mm, standing' },
    ]
  },
}

/* ------------------------------------------------------------------ */

interface KvmLayout { W: number; H: number; D: number; rear: Jack[]; front: Jack[]; dc: Vec3 }

function kvmLayout(p: Params): KvmLayout {
  const n = int(p, 'computers', '2')
  const d = int(p, 'displays', '1')
  const vt: Opening = str(p, 'video', 'hdmi') === 'dp' ? 'dp' : 'hdmi'
  const vname = vt === 'dp' ? 'DisplayPort' : 'HDMI'
  const H = n > 2 ? 44 : 30
  const D = d > 1 ? 110 : 90
  const items: [string, string, Opening][] = []
  for (let i = 1; i <= n; i++) {
    for (let k = 1; k <= d; k++) items.push([`pc${i}v${k}`, `Computer ${i}, ${vname} in${d > 1 ? ` ${k}` : ''}`, vt])
    items.push([`pc${i}usb`, `Computer ${i}, USB-B`, 'usbb'])
  }
  for (let k = 1; k <= d; k++) items.push([`out${k}`, `Monitor ${k}, ${vname} out`, vt])
  items.push(['kb', 'Keyboard, USB-A', 'usba'], ['mouse', 'Mouse, USB-A', 'usba'])
  const pitch = 20
  const W = Math.max(150, items.length * pitch + 40)
  const half = ((items.length - 1) * pitch) / 2
  const rear = items.map(([id, label, type], i) => jack(id, label, type, [-10 - half + i * pitch, H / 2, -D / 2], BACK))
  const front = [jack('usbf1', 'Front USB-A 1', 'usba', [W / 2 - 40, H / 2, D / 2], FRONT), jack('usbf2', 'Front USB-A 2', 'usba', [W / 2 - 22, H / 2, D / 2], FRONT)]
  return { W, H, D, rear, front, dc: [W / 2 - 14, H / 2, -D / 2] }
}

const kvmSwitch: PartDef = {
  id: 'kvm-switch',
  name: 'KVM switch',
  category: 'peripheral',
  blurb: 'One keyboard, mouse and set of screens for two or four computers',
  tags: ['kvm switch', 'kvm', 'keyboard video mouse', 'kvm switcher', 'usb switch', 'monitor switch', 'displayport kvm', 'hdmi kvm', 'desk', 'switch'],
  doc: {
    price: 90,
    description:
      'A KVM switch that lets one keyboard, mouse and set of monitors work two or four computers, as on a control desk or in a test cell. Each computer needs one video cable per screen and one USB cable, so a four-computer, two-screen KVM has twelve leads from the computers alone.',
  },
  params: [
    { key: 'computers', label: 'Computers', type: 'enum', default: '2', group: 'KVM', options: [{ value: '2', label: 'Two' }, { value: '4', label: 'Four' }] },
    { key: 'displays', label: 'Screens', type: 'enum', default: '1', group: 'KVM', options: [{ value: '1', label: 'One' }, { value: '2', label: 'Two' }] },
    { key: 'video', label: 'Video', type: 'enum', default: 'hdmi', group: 'KVM', options: [{ value: 'hdmi', label: 'HDMI 2.0' }, { value: 'dp', label: 'DisplayPort 1.4' }] },
  ],
  solids: (p) => {
    const k = kvmLayout(p)
    const n = int(p, 'computers', '2')
    const out: Solid[] = [
      { kind: 'box', mat: STEEL_BLACK, size: [k.W, k.H, k.D], at: [0, k.H / 2, 0], bevel: 2 },
      ...jackSolids([...k.rear, ...k.front]),
      { kind: 'cyl', mat: HOLE, r: 4, h: 1.6, seg: 14, rot: [90, 0, 0], at: k.dc, noCollide: true },
    ]
    // A select button per computer, and the lamp over the live one.
    for (let i = 0; i < n; i++) {
      const x = -k.W / 2 + 22 + i * 18
      out.push({ kind: 'box', mat: BUTTON, size: [12, 7, 2], at: [x, k.H / 2 - 4, k.D / 2 + 0.5], noCollide: true })
      out.push({ kind: 'cyl', mat: lamp('#3DD68C', i === 0), r: 1.4, h: 1, seg: 10, rot: [90, 0, 0], at: [x, k.H / 2 + 6, k.D / 2 + 0.3], noCollide: true })
    }
    return out
  },
  ports: (p) => {
    const k = kvmLayout(p)
    return [...jackPorts([...k.rear, ...k.front]), ...dcPorts(k.dc, BACK, 2, '12 V in'), face('desk', 'Desk', [0, 0, 0], DOWN)]
  },
  electrical: dcLoad(() => 12, (p) => 3 + int(p, 'computers', '2') * int(p, 'displays', '1') * 1.2),
  mass: (p) => (int(p, 'computers', '2') > 2 ? 1100 : 520),
  price: (p) => 40 + int(p, 'computers', '2') * int(p, 'displays', '1') * 25 + (str(p, 'video', 'hdmi') === 'dp' ? 40 : 0),
  readouts: (p) => {
    const n = int(p, 'computers', '2')
    const d = int(p, 'displays', '1')
    const dp = str(p, 'video', 'hdmi') === 'dp'
    return [
      { label: 'Switches', value: `${n} computers across ${d} screen${d > 1 ? 's' : ''}` },
      { label: 'Leads behind it', value: `${n * (d + 1) + d + 2}, counting keyboard and mouse` },
      { label: 'Video', value: dp ? 'DisplayPort 1.4, 4K at 144 Hz' : 'HDMI 2.0, 4K at 60 Hz' },
      { label: 'Power', value: `12 V, ${(3 + n * d * 1.2).toFixed(0)} W` },
    ]
  },
}

/* ------------------------------------------------------------------ */

function hdmiSwitchLayout(p: Params): { W: number; rear: Jack[]; dc: Vec3 } {
  const n = int(p, 'inputs', '3')
  const items: [string, string, Opening][] = []
  for (let i = 1; i <= n; i++) items.push([`in${i}`, `HDMI in ${i}`, 'hdmi'])
  items.push(['out', 'HDMI out', 'hdmi'])
  const W = items.length * 20 + 36
  const half = ((items.length - 1) * 20) / 2
  return {
    W,
    rear: items.map(([id, label, type], i) => jack(id, label, type, [-8 - half + i * 20, 9, -28], BACK)),
    dc: [W / 2 - 10, 9, -28],
  }
}

const hdmiSwitch: PartDef = {
  id: 'hdmi-switch',
  name: 'HDMI switch',
  category: 'av',
  blurb: 'Several sources, one screen, a button or a remote to pick',
  tags: ['hdmi switch', 'hdmi switcher', 'hdmi selector', 'switch', 'hdmi', 'input selector', 'av', '4k', '8k'],
  doc: {
    price: 30,
    description:
      'A small HDMI selector for when there are more sources than the screen has inputs, such as two machines sharing one panel. It passes one input at a time; the HDMI 2.1 kind carries 4K at 120 Hz and the HDMI 2.0 kind stops at 4K 60.',
  },
  params: [
    { key: 'inputs', label: 'Inputs', type: 'enum', default: '3', group: 'Switch', options: ['2', '3', '4', '5'].map((v) => ({ value: v, label: `${v} in, 1 out` })) },
    { key: 'gen', label: 'Standard', type: 'enum', default: 'hdmi21', group: 'Switch', options: [{ value: 'hdmi20', label: 'HDMI 2.0, 4K 60' }, { value: 'hdmi21', label: 'HDMI 2.1, 4K 120 / 8K 60' }] },
  ],
  solids: (p) => {
    const s = hdmiSwitchLayout(p)
    const n = int(p, 'inputs', '3')
    const out: Solid[] = [
      { kind: 'box', mat: CASE, size: [s.W, 18, 56], at: [0, 9, 0], bevel: 2 },
      ...jackSolids(s.rear),
      { kind: 'cyl', mat: HOLE, r: 3, h: 1.6, seg: 12, rot: [90, 0, 0], at: s.dc, noCollide: true },
      { kind: 'box', mat: BUTTON, size: [10, 6, 2], at: [s.W / 2 - 14, 9, 28.5], noCollide: true },
    ]
    for (let i = 0; i < n; i++) out.push({ kind: 'cyl', mat: lamp('#4C8DFF', i === 0), r: 1.2, h: 1, seg: 10, rot: [90, 0, 0], at: [-s.W / 2 + 14 + i * 9, 9, 28.3], noCollide: true })
    return out
  },
  ports: (p) => {
    const s = hdmiSwitchLayout(p)
    return [...jackPorts(s.rear), ...dcPorts(s.dc, BACK, 1, '5 V in'), face('desk', 'Desk', [0, 0, 0], DOWN)]
  },
  electrical: dcLoad(() => 5, () => 1.5),
  mass: () => 130,
  price: (p) => 18 + int(p, 'inputs', '3') * 4 + (str(p, 'gen', 'hdmi21') === 'hdmi21' ? 15 : 0),
  readouts: (p) => {
    const s = hdmiSwitchLayout(p)
    return [
      { label: 'Inputs', value: `${int(p, 'inputs', '3')} to 1` },
      { label: 'Carries', value: str(p, 'gen', 'hdmi21') === 'hdmi21' ? '4K 120 Hz, 8K 60 Hz, 48 Gb/s' : '4K 60 Hz, 18 Gb/s' },
      { label: 'Size', value: `${s.W} × 56 × 18 mm` },
      { label: 'Power', value: '5 V USB, 1.5 W' },
    ]
  },
}

function splitterLayout(p: Params): { W: number; H: number; D: number; front: Jack[]; rear: Jack[]; dc: Vec3 } {
  const n = int(p, 'outputs', '2')
  const W = Math.max(94, n * 22 + 50)
  const H = n > 2 ? 25 : 22
  const D = n > 2 ? 80 : 60
  const half = ((n - 1) * 22) / 2
  const front = Array.from({ length: n }, (_, i) => jack(`out${i + 1}`, `HDMI out ${i + 1}`, 'hdmi', [-half + i * 22, H / 2, D / 2], FRONT))
  const rear = [jack('in', 'HDMI in', 'hdmi', [-12, H / 2, -D / 2], BACK)]
  return { W, H, D, front, rear, dc: [W / 2 - 14, H / 2, -D / 2] }
}

const hdmiSplitter: PartDef = {
  id: 'hdmi-splitter',
  name: 'HDMI splitter',
  category: 'av',
  blurb: 'One source to several screens, the same picture on each',
  tags: ['hdmi splitter', 'splitter', 'hdmi distribution amplifier', 'distribution amplifier', 'hdmi', 'duplicate', 'mirror', 'video wall', 'av', '4k'],
  doc: {
    price: 30,
    description:
      'An HDMI distribution amplifier that repeats one input to two, four or eight outputs, for example one machine’s status on several screens. Unless it scales each output, every screen gets the resolution the weakest one accepts, so mixing 4K and 1080p panels is worth checking.',
  },
  params: [
    { key: 'outputs', label: 'Outputs', type: 'enum', default: '2', group: 'Splitter', options: ['2', '4', '8'].map((v) => ({ value: v, label: `1 in, ${v} out` })) },
  ],
  solids: (p) => {
    const s = splitterLayout(p)
    return [
      { kind: 'box', mat: STEEL_BLACK, size: [s.W, s.H, s.D], at: [0, s.H / 2, 0], bevel: 2 },
      ...jackSolids([...s.front, ...s.rear]),
      { kind: 'cyl', mat: HOLE, r: 3.5, h: 1.6, seg: 12, rot: [90, 0, 0], at: s.dc, noCollide: true },
      { kind: 'cyl', mat: lamp('#3DD68C'), r: 1.2, h: 1, seg: 10, rot: [90, 0, 0], at: [s.W / 2 - 8, s.H - 5, s.D / 2 + 0.3], noCollide: true },
    ]
  },
  ports: (p) => {
    const s = splitterLayout(p)
    return [...jackPorts([...s.front, ...s.rear]), ...dcPorts(s.dc, BACK, 2, int(p, 'outputs', '2') > 2 ? '12 V in' : '5 V in'), face('desk', 'Desk', [0, 0, 0], DOWN)]
  },
  electrical: dcLoad((p) => (int(p, 'outputs', '2') > 2 ? 12 : 5), (p) => 1.5 + int(p, 'outputs', '2') * 0.8),
  mass: (p) => 150 + int(p, 'outputs', '2') * 30,
  price: (p) => 15 + int(p, 'outputs', '2') * 7,
  readouts: (p) => {
    const s = splitterLayout(p)
    const n = int(p, 'outputs', '2')
    return [
      { label: 'Outputs', value: `${n}, all showing the same picture` },
      { label: 'Size', value: `${s.W} × ${s.D} × ${s.H} mm` },
      { label: 'Power', value: `${n > 2 ? 12 : 5} V, ${(1.5 + n * 0.8).toFixed(1)} W` },
    ]
  },
}

/* ------------------------------------------------------------------ */

/* 160 mm from the USB-C tip to the face of the output socket. */
const ADAPTER_L = 160

const adapterUsbcVideo: PartDef = {
  id: 'adapter-usbc-video',
  name: 'USB-C video adapter',
  category: 'peripheral',
  blurb: 'USB-C or Thunderbolt to an HDMI or DisplayPort socket',
  tags: ['usb-c to hdmi adapter', 'usb-c adapter', 'usb-c to hdmi', 'usb-c to displayport', 'dongle', 'video adapter', 'display adapter', 'adapter', 'usb-c', 'hdmi', 'dp alt mode'],
  doc: {
    price: 20,
    description:
      'A short-tail adapter that turns DisplayPort Alt Mode on a USB-C or Thunderbolt port into a full-size HDMI or DisplayPort socket, so a laptop can drive a monitor or an HMI screen. The port has to carry video; a charge-only USB-C port will not drive it.',
  },
  params: [
    { key: 'out', label: 'Output', type: 'enum', default: 'hdmi', group: 'Adapter', options: [{ value: 'hdmi', label: 'HDMI 2.0, 4K 60' }, { value: 'dp', label: 'DisplayPort 1.4, 4K 144' }] },
  ],
  solids: (p) => {
    const y = 5.5
    const end = ADAPTER_L / 2
    return [
      { kind: 'box', mat: CASE, size: [36, 11, 24], at: [end - 18, y, 0], bevel: 3 },
      { kind: 'tube', mat: { color: '#1B1D21', rough: 0.6, density: 1.3 }, r: 2, seg: 10, path: [[-end + 22.5, y, 0], [-10, y, 0], [end - 36, y, 0]] },
      { kind: 'box', mat: CASE, size: [16, 6.5, 12], at: [-end + 6.5 + 8, y, 0], bevel: 2 },
      { kind: 'box', mat: METAL, size: [6.5, 2.6, 8.4], at: [-end + 3.25, y, 0], bevel: 0.6 },
      ...jackSolids([jack('b', '', str(p, 'out', 'hdmi') === 'dp' ? 'dp' : 'hdmi', [end, y, 0], RIGHT, false)]),
    ]
  },
  ports: (p) => [
    { id: 'a', label: 'USB-C plug, to the computer', kind: 'electrical', pos: [-ADAPTER_L / 2 - 1, 5.5, 0], dir: LEFT, role: 'io', imax: 0.5, solderable: false },
    { id: 'b', label: str(p, 'out', 'hdmi') === 'dp' ? 'DisplayPort socket' : 'HDMI socket', kind: 'electrical', pos: [ADAPTER_L / 2 + 1, 5.5, 0], dir: RIGHT, role: 'io', imax: 0.5, solderable: false },
  ],
  mass: () => 35,
  price: (p) => (str(p, 'out', 'hdmi') === 'dp' ? 22 : 20),
  readouts: (p) => [
    { label: 'Carries', value: str(p, 'out', 'hdmi') === 'dp' ? '4K at 144 Hz, from DP Alt Mode' : '4K at 60 Hz, from DP Alt Mode' },
    { label: 'Needs', value: 'A USB-C port with video: Thunderbolt, USB4, or one marked DP' },
  ],
}

/* ------------------------------------------------------------------ */

const HDBT: Record<string, { label: string; uhd: number; hd: number; price: number }> = {
  full: { label: 'HDBaseT, Class A', uhd: 70, hd: 100, price: 180 },
  lite: { label: 'HDBaseT Lite, Class B', uhd: 40, hd: 70, price: 90 },
}
const hdbt = (p: Params) => HDBT[str(p, 'grade', 'full')] ?? HDBT.full

function extenderJacks(p: Params): Jack[] {
  const tx = str(p, 'end', 'tx') === 'tx'
  const out: Jack[] = [
    jack('hdmi', tx ? 'HDMI in, from the source' : 'HDMI out, to the screen', 'hdmi', [-25, 12, 39], FRONT),
    jack('hdbt', 'HDBaseT, Cat 6 to the other end', 'rj45', [-20, 12, -39], BACK),
    jack('ir', 'IR pass-through', 'audio', [10, 12, -39], BACK, false),
    jack('power', '12 V in', 'dc', [36, 12, -39], BACK, false),
  ]
  if (tx) out.push(jack('loop', 'HDMI loop out', 'hdmi', [0, 12, 39], FRONT))
  return out
}

const extenderHdbaset: PartDef = {
  id: 'extender-hdbaset',
  name: 'HDBaseT extender',
  category: 'av',
  blurb: 'HDMI down one Cat 6 run, from a source to a distant screen',
  tags: ['hdbaset extender', 'hdmi extender', 'hdbaset', 'extender', 'hdmi over cat6', 'hdmi over ethernet', 'balun', 'transmitter', 'receiver', 'av', 'cat6'],
  doc: {
    price: 180,
    description:
      'One half of an HDBaseT kit for a screen far from its source, such as a display on a machine across the floor: a transmitter by the source, a receiver behind the screen, and one solid Cat 6 run between them that does not pass through a network switch. With power over the cable only one end needs a supply.',
  },
  params: [
    { key: 'end', label: 'End', type: 'enum', default: 'tx', group: 'Extender', options: [{ value: 'tx', label: 'Transmitter, at the source' }, { value: 'rx', label: 'Receiver, at the screen' }] },
    { key: 'grade', label: 'Grade', type: 'enum', default: 'full', group: 'Extender', options: Object.entries(HDBT).map(([value, g]) => ({ value, label: g.label })) },
    { key: 'run', label: 'Cable run', type: 'number', unit: 'm', default: 40, min: 1, max: 150, step: 1, group: 'Extender' },
    { key: 'poc', label: 'Power over the cable', type: 'bool', default: true, group: 'Power' },
  ],
  solids: (p) => [
    { kind: 'box', mat: STEEL_BLACK, size: [108, 24, 78], at: [0, 12, 0], bevel: 2 },
    { kind: 'cyl', mat: lamp('#3DD68C'), r: 1.2, h: 1, seg: 10, rot: [90, 0, 0], at: [40, 16, 39.3], noCollide: true },
    ...jackSolids(extenderJacks(p)),
  ],
  ports: (p) => [...jackPorts(extenderJacks(p)), ...dcPorts([36, 12, -39], BACK, 1, '12 V in'), face('mount', 'Shelf or wall', [0, 0, 0], DOWN)],
  electrical: dcLoad(() => 12, () => 5),
  mass: () => 320,
  price: (p) => hdbt(p).price,
  readouts: (p) => {
    const g = hdbt(p)
    const run = num(p, 'run', 40)
    return [
      { label: 'Reaches', value: `4K to ${g.uhd} m, 1080p to ${g.hd} m, on solid Cat 6` },
      { label: 'This run', value: run <= g.uhd ? `${run} m: 4K is fine` : run <= g.hd ? `${run} m: 1080p only` : `${run} m: too far for either` },
      { label: 'Power', value: bool(p, 'poc', true) ? 'One 12 V supply at either end runs both' : '12 V at each end, 5 W each' },
      { label: 'A kit is', value: 'One transmitter and one receiver: place one of each' },
    ]
  },
}

/* ------------------------------------------------------------------ */

const captureBox = (p: Params): boolean => str(p, 'form', 'box') === 'box'

function captureJacks(p: Params): Jack[] {
  if (!captureBox(p)) return [jack('hdmiin', 'HDMI in', 'hdmi', [-55, 6, 0], LEFT)]
  return [
    jack('hdmiin', 'HDMI in', 'hdmi', [-30, 9, -37.5], BACK),
    jack('hdmiout', 'HDMI out, pass-through', 'hdmi', [-8, 9, -37.5], BACK),
    jack('usb-port', 'USB-C to the computer', 'usbc', [28, 9, -37.5], BACK, false),
  ]
}

const captureCard: PartDef = {
  id: 'capture-card',
  name: 'Video capture card',
  category: 'peripheral',
  blurb: 'An HDMI source in, a USB video device out',
  tags: ['capture card', 'video capture', 'hdmi capture', 'capture', 'elgato', 'cam link', 'game capture', 'hdmi to usb', 'uvc', 'stream', 'obs'],
  doc: {
    price: 150,
    description:
      'Brings a camera, a machine’s HMI output or a second computer into a PC over HDMI, where it appears as a USB video device with no driver, for recording or inspection. The box kind passes the picture on to a monitor without delay; the stick kind only captures.',
  },
  params: [
    { key: 'form', label: 'Form', type: 'enum', default: 'box', group: 'Capture', options: [{ value: 'box', label: 'Box with pass-through' }, { value: 'stick', label: 'Stick, HDMI to USB' }] },
    { key: 'res', label: 'Captures', type: 'enum', default: '4k30', group: 'Capture', options: [{ value: '1080p60', label: '1080p 60' }, { value: '4k30', label: '4K 30' }, { value: '4k60', label: '4K 60' }] },
  ],
  solids: (p) => {
    if (!captureBox(p)) {
      return [
        { kind: 'box', mat: CASE, size: [92, 12, 32], at: [-9, 6, 0], bevel: 3 },
        { kind: 'box', mat: METAL, size: [18, 4.5, 12], at: [46, 6, 0], bevel: 0.4 },
        ...jackSolids(captureJacks(p)),
      ]
    }
    return [
      { kind: 'box', mat: CASE, size: [112, 18, 75], at: [0, 9, 0], bevel: 5 },
      { kind: 'cyl', mat: lamp('#FFFFFF'), r: 1.2, h: 1, seg: 10, rot: [90, 0, 0], at: [40, 9, 37.8], noCollide: true },
      ...jackSolids(captureJacks(p)),
    ]
  },
  ports: (p) => [
    ...jackPorts(captureJacks(p)),
    ...(captureBox(p) ? usbPorts([28, 9, -39.5], BACK, 0.9) : usbPorts([56, 6, 0], RIGHT, 0.9)),
    face('desk', 'Desk', [0, 0, 0], DOWN),
  ],
  electrical: usbLoad((p) => (captureBox(p) ? 2.5 : 2) + (str(p, 'res', '4k30') === '4k60' ? 0.8 : 0)),
  mass: (p) => (captureBox(p) ? 120 : 40),
  price: (p) => (captureBox(p) ? (str(p, 'res', '4k30') === '1080p60' ? 150 : 200) : 110),
  readouts: (p) => [
    { label: 'Captures', value: ({ '1080p60': '1080p at 60 fps', '4k30': '4K at 30 fps', '4k60': '4K at 60 fps' } as Record<string, string>)[str(p, 'res', '4k30')] ?? '4K at 30 fps' },
    { label: 'Host link', value: str(p, 'res', '4k30') === '4k60' ? 'USB 3.2 Gen 2, 10 Gb/s' : 'USB 3.0, 5 Gb/s' },
    { label: 'Size', value: captureBox(p) ? '112 × 75 × 18 mm' : '110 × 32 × 12 mm' },
  ],
}

/* ================================================================== */
/* Studio and meeting-room AV                                          */
/* ================================================================== */

/*
 * The ATEM Mini Pro and ATEM Mini Extreme bodies, 237.5 × 35 × 103.5 mm
 * and 370 × 39.6 × 136.6 mm, both on a 12 V supply rated 36 W.
 */
function switcherDims(p: Params): Vec3 {
  return int(p, 'inputs', '4') > 4 ? [370, 39.6, 136.6] : [237.5, 35, 103.5]
}

function switcherJacks(p: Params): Jack[] {
  const eight = int(p, 'inputs', '4') > 4
  const [, H, D] = switcherDims(p)
  const y = H / 2
  const z = -D / 2
  const out: Jack[] = []
  const n = eight ? 8 : 4
  const x0 = eight ? -160 : -90
  for (let i = 0; i < n; i++) out.push(jack(`in${i + 1}`, `HDMI in ${i + 1}`, 'hdmi', [x0 + i * 22, y, z], BACK))
  let x = x0 + n * 22 + 6
  const add = (id: string, label: string, type: Opening, port = true, step = 22): void => {
    out.push(jack(id, label, type, [x, y, z], BACK, port))
    x += step
  }
  add('out', 'HDMI out, programme', 'hdmi')
  if (eight) add('out2', 'HDMI out 2', 'hdmi')
  add('usbc', 'USB-C, webcam out to the computer', 'usbc')
  add('eth', 'Ethernet, control and streaming', 'rj45')
  add('mic1', 'Mic 1', 'audio', false, 12)
  add('mic2', 'Mic 2', 'audio', false, 18)
  add('power', '12 V in', 'dc', false)
  return out
}

const switcherVideo: PartDef = {
  id: 'switcher-video',
  name: 'Video production switcher',
  category: 'av',
  blurb: 'Four or eight HDMI cameras in, one programme out and a webcam feed',
  tags: ['video switcher', 'production switcher', 'vision mixer', 'atem', 'atem mini', 'live switcher', 'video mixer', 'multicam', 'stream', 'broadcast', 'hdmi switcher'],
  doc: {
    price: 495,
    description:
      'A desktop live switcher in the ATEM Mini class, for filming a rig or a demonstration from several cameras: HDMI inputs along the back, one programme out to a monitor or recorder, and a USB-C output the computer sees as a webcam. The eight-input size is the ATEM Mini Extreme body.',
  },
  params: [
    { key: 'inputs', label: 'Inputs', type: 'enum', default: '4', group: 'Switcher', options: [{ value: '4', label: 'Four HDMI' }, { value: '8', label: 'Eight HDMI' }] },
  ],
  solids: (p) => {
    const [W, H, D] = switcherDims(p)
    const n = int(p, 'inputs', '4') > 4 ? 8 : 4
    const out: Solid[] = [
      { kind: 'box', mat: { color: '#2A2C30', metal: 0.4, rough: 0.5, density: 2 }, size: [W, H, D], at: [0, H / 2, 0], bevel: 3 },
      ...jackSolids(switcherJacks(p)),
    ]
    // Programme and preview rows on the top, and the audio row in front of them.
    for (let r = 0; r < 3; r++) {
      for (let i = 0; i < n; i++) {
        const lit = (r === 0 && i === 0) || (r === 1 && i === 1)
        out.push({
          kind: 'box', size: [14, 1.4, 11], at: [-W / 2 + 22 + i * 17, H + 0.7, D / 2 - 18 - r * 18], noCollide: true,
          mat: lit ? lamp(r === 0 ? '#FF3B30' : '#34C759') : BUTTON,
        })
      }
    }
    return out
  },
  ports: (p) => {
    const [, H, D] = switcherDims(p)
    const dc = switcherJacks(p).find((k) => k.id === 'power')
    return [...jackPorts(switcherJacks(p)), ...dcPorts(dc ? dc.at : [100, H / 2, -D / 2], BACK, 3, '12 V in'), face('desk', 'Desk', [0, 0, 0], DOWN)]
  },
  electrical: dcLoad(() => 12, () => 36),
  mass: (p) => (int(p, 'inputs', '4') > 4 ? 1230 : 550),
  price: (p) => (int(p, 'inputs', '4') > 4 ? 995 : 495),
  readouts: (p) => {
    const [W, H, D] = switcherDims(p)
    return [
      { label: 'Inputs', value: `${int(p, 'inputs', '4') > 4 ? 8 : 4} × HDMI` },
      { label: 'Outputs', value: 'HDMI programme, USB-C webcam, Ethernet streaming' },
      { label: 'Power', value: '12 V, rated 36 W' },
      { label: 'Size', value: `${W} × ${D} × ${H} mm` },
    ]
  },
}

/* ------------------------------------------------------------------ */

/*
 * A PTZOptics Move 4K-sized camera: 141.5 wide, 164.5 tall, 168.4 deep,
 * 1.47 kg, on 12 V DC or PoE+, 18 W at most.
 */
const PTZ_ZOOM: Record<string, { label: string; price: number }> = {
  '12': { label: '12× optical', price: 1299 },
  '20': { label: '20× optical', price: 1599 },
  '30': { label: '30× optical', price: 1999 },
}

function ptzJacks(): Jack[] {
  const z = -84.2
  return [
    jack('hdmi', 'HDMI out', 'hdmi', [-48, 31, z], BACK),
    jack('sdi', '3G-SDI out', 'bnc', [-26, 31, z], BACK),
    jack('usb', 'USB 3 video out', 'usbc', [-8, 31, z], BACK),
    jack('eth', 'Ethernet, NDI and PoE+', 'rj45', [14, 31, z], BACK),
    jack('power', '12 V in', 'dc', [38, 31, z], BACK, false),
    jack('audio', 'Line in', 'audio', [56, 31, z], BACK, false),
  ]
}

const ptzWatts = (p: Params): number => (bool(p, 'moving', false) ? 18 : 12)

const cameraPtz: PartDef = {
  id: 'camera-ptz',
  name: 'PTZ camera',
  category: 'av',
  blurb: 'Pan, tilt and zoom on one PoE cable, to watch a cell or a room',
  tags: ['ptz camera', 'ptz', 'conference camera', 'pan tilt zoom', 'camera', 'ptzoptics', 'ndi', 'sdi', 'video conferencing', 'meeting room', 'broadcast', 'stream'],
  doc: {
    price: 1599,
    description:
      'A pan-tilt-zoom camera the size of a PTZOptics Move 4K, for watching a machine, a test cell or a room, with HDMI, SDI, USB and NDI over Ethernet out of the base. It runs from 12 V or a PoE+ switch port, at up to 18 W while it moves.',
  },
  params: [
    { key: 'zoom', label: 'Zoom', type: 'enum', default: '20', group: 'Camera', options: Object.entries(PTZ_ZOOM).map(([value, z]) => ({ value, label: z.label })) },
    { key: 'power', label: 'Powered by', type: 'enum', default: 'poe', group: 'Power', options: [{ value: 'poe', label: 'PoE+, 802.3at' }, { value: 'dc', label: '12 V supply' }] },
    { key: 'moving', label: 'Moving', type: 'bool', default: false, group: 'Control' },
    { key: 'finish', label: 'Finish', type: 'enum', default: 'grey', group: 'Camera', options: [{ value: 'grey', label: 'Grey' }, { value: 'white', label: 'White' }] },
  ],
  solids: (p) => {
    const body = str(p, 'finish', 'grey') === 'white'
      ? { color: '#E6E7E9', rough: 0.45, density: 1.4 }
      : { color: '#4A4D52', metal: 0.3, rough: 0.45, density: 1.6 }
    return [
      { kind: 'box', mat: body, size: [141.5, 62, 150], at: [0, 31, -9.2], bevel: 6 },
      { kind: 'cyl', mat: { color: '#1C1E22', rough: 0.6, density: 1.2 }, r: 62, h: 8, seg: 40, at: [0, 66, -9.2] },
      { kind: 'box', mat: body, size: [104, 94.5, 140], at: [0, 117.25, -4.2], bevel: 10 },
      { kind: 'cyl', mat: { color: '#16181B', rough: 0.4, density: 1.4 }, r: 34, h: 18.4, seg: 36, rot: [90, 0, 0], at: [0, 117.25, 75] },
      { kind: 'cyl', mat: GLASS, r: 24, h: 1, seg: 32, rot: [90, 0, 0], at: [0, 117.25, 84.4], noCollide: true },
      { kind: 'cyl', mat: lamp('#FF3B30', bool(p, 'moving', false)), r: 2, h: 1, seg: 10, rot: [90, 0, 0], at: [40, 150, 65.9], noCollide: true },
      ...jackSolids(ptzJacks()),
    ]
  },
  ports: () => [
    ...jackPorts(ptzJacks()),
    { id: 'poe', label: 'PoE +', kind: 'electrical', pos: [10, 24, -86.2], dir: BACK, role: 'power', imax: 0.6, solderable: false },
    { id: 'poen', label: 'PoE return', kind: 'electrical', pos: [18, 24, -86.2], dir: BACK, role: 'gnd', imax: 0.6, solderable: false },
    ...dcPorts([38, 31, -84.2], BACK, 2, '12 V in'),
    { id: 'mount', label: '1/4-20 tripod thread', kind: 'mechanical', pos: [0, 0, 0], dir: DOWN, mate: { type: 'thread', size: 6.35 } },
  ],
  electrical: {
    devices: (p) =>
      str(p, 'power', 'poe') === 'poe'
        ? [{ type: 'resistor', a: 'poe', b: 'poen', r: (48 * 48) / ptzWatts(p) }]
        : [{ type: 'resistor', a: 'vin', b: 'gnd', r: (12 * 12) / ptzWatts(p) }],
    limits: { vmax: 60 },
  },
  mass: () => 1470,
  price: (p) => (PTZ_ZOOM[str(p, 'zoom', '20')] ?? PTZ_ZOOM['20']).price,
  readouts: (p) => [
    { label: 'Draw', value: `${ptzWatts(p)} W ${bool(p, 'moving', false) ? 'moving' : 'holding a shot'}; 18 W at most` },
    { label: 'Power', value: str(p, 'power', 'poe') === 'poe' ? 'PoE+ class 4: one 30 W switch port' : '12 V, 2 A supply' },
    { label: 'Outputs', value: 'HDMI, 3G-SDI, USB 3 and NDI over Ethernet' },
    { label: 'Size', value: '141.5 × 164.5 × 168.4 mm, 1.47 kg' },
  ],
}

/* ------------------------------------------------------------------ */

/*
 * A Logitech Rally Bar-sized video bar: 910 × 164 × 130.5 mm, 7.08 kg, on a
 * 19 V, 4.74 A brick.
 */
function videoBarJacks(): Jack[] {
  const z = -65.25
  const y = 40
  return [
    jack('hdmiout1', 'HDMI out, display 1', 'hdmi', [-80, y, z], BACK),
    jack('hdmiout2', 'HDMI out, display 2', 'hdmi', [-58, y, z], BACK),
    jack('hdmiin', 'HDMI in, laptop share', 'hdmi', [-36, y, z], BACK),
    jack('usbc', 'USB-C to the room computer', 'usbc', [-14, y, z], BACK),
    jack('eth', 'Ethernet', 'rj45', [8, y, z], BACK),
    jack('mic', 'Mic pod', 'rj45', [30, y, z], BACK),
    jack('power', '19 V in', 'dc', [55, y, z], BACK, false),
  ]
}

const videoBarWatts = (p: Params): number => (bool(p, 'call', true) ? 45 : 10)

const videoBar: PartDef = {
  id: 'video-bar',
  name: 'Video conferencing bar',
  category: 'av',
  blurb: 'Camera, speakers and microphones in one bar under the screen',
  tags: ['video bar', 'conference camera', 'video conferencing', 'meeting room', 'rally bar', 'teams room', 'zoom room', 'conference room', 'speakerphone', 'camera', 'av'],
  doc: {
    price: 3999,
    description:
      'An all-in-one conference bar the size of a Logitech Rally Bar, 910 mm wide, with a motorised camera, speakers and a microphone array, for a project or design-review room. It runs from a 90 W, 19 V brick; the draw in a call is an estimate.',
  },
  params: [
    { key: 'call', label: 'In a call', type: 'bool', default: true, group: 'Control' },
    { key: 'mount', label: 'Mounted', type: 'enum', default: 'shelf', group: 'Bar', options: [{ value: 'shelf', label: 'On a shelf or credenza' }, { value: 'wall', label: 'On the wall' }, { value: 'tv', label: 'On the display’s VESA' }] },
  ],
  solids: (p) => [
    { kind: 'box', mat: { color: '#2B2D31', rough: 0.7, density: 1 }, size: [910, 164, 130.5], at: [0, 82, 0], bevel: 30 },
    { kind: 'box', mat: { color: '#1A1B1E', rough: 0.95, density: 1 }, size: [860, 130, 0.6], at: [0, 82, 65.4], noCollide: true },
    { kind: 'cyl', mat: GLASS, r: 46, h: 1, seg: 40, rot: [90, 0, 0], at: [0, 82, 65.6], noCollide: true },
    { kind: 'cyl', mat: lamp('#3DD68C', bool(p, 'call', true)), r: 2, h: 1, seg: 10, rot: [90, 0, 0], at: [0, 140, 65.6], noCollide: true },
    ...jackSolids(videoBarJacks()),
  ],
  ports: (p) => [
    ...jackPorts(videoBarJacks()),
    ...dcPorts([55, 40, -65.25], BACK, 5, '19 V in'),
    str(p, 'mount', 'shelf') === 'shelf' ? face('mount', 'Shelf', [0, 0, 0], DOWN) : face('mount', str(p, 'mount', 'shelf') === 'wall' ? 'Wall bracket' : 'Display mount', [0, 82, -65.25], BACK),
  ],
  electrical: dcLoad(() => 19, videoBarWatts),
  mass: () => 7080,
  readouts: (p) => [
    { label: 'Draw', value: `about ${videoBarWatts(p)} W ${bool(p, 'call', true) ? 'in a call' : 'waiting'}` },
    { label: 'Brick', value: '19 V, 4.74 A, 90 W' },
    { label: 'Size', value: '910 × 164 × 130.5 mm, 7.08 kg' },
    { label: 'Mounting', value: 'Centre it on the display, within the display’s width' },
  ],
}

/* ================================================================== */
/* Mains: strips, UPSs and PDUs                                        */
/* ================================================================== */

/*
 * Everything in this section gives sockets, and gives them the way
 * `extension-lead` does: an inlet or plug feeds an internal bus through the
 * resistance of its cord, and every socket is a bundle of the conductors its
 * standard carries, tied to that bus. That shape is what `plug_in` looks
 * for, so a monitor finds a free socket on any of these.
 */

const stripPitch = (standard: string): number => {
  const shape = WALL[standard]?.shape
  return shape === 'rect3' ? 70 : shape === 'blade2' || shape === 'blade3' ? 46 : 56
}

interface StripDims { std: string; n: number; pitch: number; L: number; H: number; D: number }

function stripDims(p: Params): StripDims {
  const std = regionStandard(p)
  const n = int(p, 'ways', '6')
  const pitch = stripPitch(std)
  return { std, n, pitch, L: n * pitch + 76, H: 42, D: WALL[std]?.shape === 'rect3' ? 64 : 58 }
}

const stripSocketX = (d: StripDims, i: number): number => -d.L / 2 + 20 + d.pitch / 2 + i * d.pitch
/** Where the plug ends up: one place whatever the cord length, as the extension lead does. */
const stripPlug = (d: StripDims): Vec3 => [-d.L / 2 - 150, 12, 110]

const surgeProtector: PartDef = {
  id: 'surge-protector',
  name: 'Surge protector strip',
  category: 'mains',
  blurb: 'Switched, surge-protected sockets for a bench or a rig',
  tags: ['surge protector', 'power strip', 'power bar', 'surge', 'surge suppressor', 'multi plug', 'extension lead', 'extension cord', 'powerboard', 'plug board', 'outlets', 'mains'],
  doc: {
    price: 35,
    description:
      'A rigid power strip for a bench or a rig, with a varistor across the supply, a lamp that goes out when it has worn through, and one switch for every socket. All its sockets share one plug and cord, rated at what the plug is rated at.',
  },
  params: [
    REGION_PARAM,
    { key: 'ways', label: 'Sockets', type: 'enum', default: '6', group: 'Strip', options: ['4', '6', '8', '10', '12'].map((v) => ({ value: v, label: `${v} way` })) },
    { key: 'joules', label: 'Surge rating', type: 'enum', default: '2000', group: 'Strip', options: ['1000', '2000', '3000', '4000'].map((v) => ({ value: v, label: `${v} J` })) },
    { key: 'usb', label: 'USB charging ports', type: 'bool', default: false, group: 'Strip' },
    { key: 'length', label: 'Cord length', type: 'number', unit: 'mm', default: 2000, min: 1000, max: 5000, step: 250, group: 'Strip' },
    { key: 'on', label: 'Switched on', type: 'bool', default: true, group: 'Control' },
  ],
  solids: (p) => {
    const d = stripDims(p)
    const on = bool(p, 'on', true)
    const out: Solid[] = [
      { kind: 'box', mat: PLASTIC, size: [d.L, d.H, d.D], at: [0, d.H / 2, 0], bevel: 6 },
      { kind: 'box', mat: on ? lamp('#E5483B') : { color: '#7A2A25', rough: 0.4, density: 1.2 }, size: [16, 6, 24], at: [d.L / 2 - 22, d.H + 1, 0], bevel: 1.5, noCollide: true },
      { kind: 'cyl', mat: lamp('#3DD68C', on), r: 2.4, h: 1.2, seg: 12, at: [d.L / 2 - 44, d.H + 0.4, -12], noCollide: true },
    ]
    for (let i = 0; i < d.n; i++) out.push(...socketFace(d.std, [stripSocketX(d, i), d.H, 0], UP))
    if (bool(p, 'usb', false)) {
      out.push(...jackSolids([jack('a', '', 'usba', [d.L / 2, 21, -10], RIGHT, false), jack('c', '', 'usbc', [d.L / 2, 21, 10], RIGHT, false)]))
    }
    // The cord to the plug, noted and weighed, and walked round rather than collided with.
    const plug = stripPlug(d)
    out.push({
      kind: 'tube', mat: { color: '#D9D7D2', rough: 0.7, density: 1.3 }, r: 3.5, seg: 10, noCollide: true,
      path: [[-d.L / 2, 14, 0], [-d.L / 2 - 50, 6, 12], [-d.L / 2 - 110, 6, 60], [plug[0] + 30, 12, plug[2]]],
    })
    out.push({ kind: 'box', mat: PLASTIC, size: [30, 24, 40], at: [plug[0] + 15, 12, plug[2]], bevel: 4, noCollide: true })
    return out
  },
  ports: (p) => {
    const d = stripDims(p)
    const out: Port[] = mainsPorts(stripPlug(d), LEFT, '', [0, 7, 0], d.std, 'plug')
    for (let i = 0; i < d.n; i++) out.push(...mainsPorts([stripSocketX(d, i), d.H + 1, 0], UP, String(i + 1), [9, 0, 0], d.std, 'socket'))
    if (bool(p, 'usb', false)) out.push(...usbPorts([d.L / 2 + 2, 21, 0], RIGHT, 2.4, 'usb'))
    out.push(face('floor', 'Floor or desk', [0, 0, 0], DOWN))
    return out
  },
  electrical: {
    devices: (p) => {
      const d = stripDims(p)
      const r = Math.max(0.005, (num(p, 'length', 2000) / 1000) * 0.014)
      const v = volts(p)
      const out: DeviceModel[] = [
        { type: 'switch', a: 'l', b: '#sw-l', closed: bool(p, 'on', true), ron: 0.005, roff: 1e9 },
        { type: 'resistor', a: '#sw-l', b: '#bus-l', r },
        { type: 'resistor', a: 'n', b: '#bus-n', r },
        // The lamp and the protection circuit behind it.
        { type: 'resistor', a: '#bus-l', b: '#bus-n', r: (v * v) / 0.4 },
      ]
      if (lines(d.std).includes('e')) out.push({ type: 'short', a: 'e', b: '#bus-e' })
      for (let i = 1; i <= d.n; i++) out.push(...tie('#bus', String(i), d.std))
      if (bool(p, 'usb', false)) out.push({ type: 'vsource', v: 5.1, a: 'usbvbus', b: 'usbgnd', rint: 0.05 })
      return out
    },
    supplies: ['usbvbus'],
    limits: { imax: 13, vmax: 400 },
  },
  mass: (p) => 380 + int(p, 'ways', '6') * 60 + num(p, 'length', 2000) * 0.06,
  price: (p) => 12 + int(p, 'ways', '6') * 2.5 + (int(p, 'joules', '2000') / 1000) * 5 + (bool(p, 'usb', false) ? 10 : 0),
  readouts: (p) => {
    const d = stripDims(p)
    const a = WALL[d.std]?.amps ?? 13
    return [
      { label: 'Total capacity', value: `${a} A at the plug, shared by all ${d.n} sockets` },
      { label: 'At the plug', value: `${Math.round(a * volts(p))} W across the whole strip` },
      { label: 'Surge rating', value: `${str(p, 'joules', '2000')} J; replace it when the lamp goes out` },
      { label: 'Size', value: `${d.L} × ${d.D} × ${d.H} mm` },
    ]
  },
}

/* ------------------------------------------------------------------ */

interface Outlet { prefix: string; standard: string; backed: boolean; at: Vec3; dir: Vec3 }

/**
 * A UPS, electrically.
 *
 * On mains the inlet feeds the outlets through a closed transfer relay and
 * the charger takes a few watts. On battery the relay opens on live, an
 * inverter drives the backed outlets, and the surge-only ones go dead,
 * which is the thing people find out in the first power cut.
 */
function upsElectrical(inlet: (p: Params) => string, outlets: (p: Params) => Outlet[], overhead: number, imax: number): ElectricalSpec {
  return {
    devices: (p) => {
      const battery = str(p, 'mode', 'mains') === 'battery'
      const v = volts(p)
      const out: DeviceModel[] = [
        ...feed('#in', inlet(p), 0.01),
        { type: 'switch', a: '#in-l', b: '#ups-l', closed: !battery, ron: 0.01, roff: 1e9 },
        { type: 'short', a: '#in-n', b: '#ups-n' },
        { type: 'short', a: '#in-e', b: '#ups-e' },
      ]
      if (battery) out.push({ type: 'vsource', v, a: '#ups-l', b: 'n', rint: 0.3 })
      else out.push({ type: 'resistor', a: '#in-l', b: '#in-n', r: (v * v) / overhead })
      for (const o of outlets(p)) out.push(...tie(o.backed ? '#ups' : '#in', o.prefix, o.standard))
      return out
    },
    supplies: [...Array.from({ length: 10 }, (_, i) => `b${i + 1}l`), ...Array.from({ length: 10 }, (_, i) => `o${i + 1}l`), 'h1l'],
    limits: { imax, vmax: 400 },
  }
}

/** Minutes on battery, from the half-load figure, with the battery's usual curve. */
const runtime = (watts: number, halfMin: number, load: number): string => {
  if (load <= 0) return 'Nothing on it'
  if (load > watts) return `Overloaded by ${Math.round(load - watts)} W: it will not carry this`
  const min = halfMin * Math.pow(watts / 2 / load, 1.5)
  return min >= 120 ? `about ${(min / 60).toFixed(1)} h at ${load} W` : `about ${Math.round(min)} min at ${load} W`
}

interface DeskUps { w: number; h: number; d: number; grams: number; watts: number; backed: number; surge: number; half: number; price: number }

/*
 * The 1500 VA size is the APC Back-UPS Pro BR1500MS2: 100 × 260 × 368 mm,
 * 12.5 kg, 900 W, six battery and four surge-only outlets. The smaller two
 * are that family's proportions scaled to their batteries.
 */
const DESK_UPS: Record<string, DeskUps> = {
  '600': { w: 92, h: 190, d: 290, grams: 5300, watts: 360, backed: 4, surge: 2, half: 6, price: 90 },
  '1000': { w: 100, h: 230, d: 330, grams: 8500, watts: 600, backed: 5, surge: 3, half: 7, price: 160 },
  '1500': { w: 100, h: 260, d: 368, grams: 12500, watts: 900, backed: 6, surge: 4, half: 9, price: 230 },
}
const deskUps = (p: Params): DeskUps => DESK_UPS[str(p, 'va', '1500')] ?? DESK_UPS['1500']

function deskUpsOutlets(p: Params): Outlet[] {
  const u = deskUps(p)
  const std = regionStandard(p)
  const n = u.backed + u.surge
  const rows = Math.ceil(n / 2)
  const pitch = Math.min(46, (u.h - 60) / Math.max(1, rows - 1))
  return Array.from({ length: n }, (_, k) => {
    const backed = k < u.backed
    return {
      prefix: backed ? `b${k + 1}` : `s${k - u.backed + 1}`,
      standard: std,
      backed,
      at: [k % 2 === 0 ? -23 : 23, u.h - 32 - Math.floor(k / 2) * pitch, -u.d / 2] as Vec3,
      dir: BACK,
    }
  })
}

const deskUpsPlug = (u: DeskUps): Vec3 => [60, 12, -u.d / 2 - 220]

const upsDesktop: PartDef = {
  id: 'ups-desktop',
  name: 'Desktop UPS',
  category: 'mains',
  blurb: 'Battery-backed sockets, so a rig’s computer rides through a cut',
  tags: ['ups', 'uninterruptible power supply', 'battery backup', 'backup power', 'power backup', 'desktop ups', 'tower ups', 'apc', 'back-ups', 'cyberpower', 'surge', 'mains'],
  doc: {
    price: 230,
    description:
      'A tower UPS with a captive plug and sockets on the back, so the computer running a machine or a test rides through a cut or shuts down cleanly. Only the battery sockets stay live in a cut and the surge-only ones go dead, so the controller and its screen go on the battery side.',
  },
  params: [
    REGION_PARAM,
    { key: 'va', label: 'Rating', type: 'enum', default: '1500', group: 'UPS', options: Object.entries(DESK_UPS).map(([value, u]) => ({ value, label: `${value} VA, ${u.watts} W` })) },
    { key: 'mode', label: 'Running on', type: 'enum', default: 'mains', group: 'Control', options: [{ value: 'mains', label: 'Mains' }, { value: 'battery', label: 'Battery, the mains has gone' }] },
    { key: 'load', label: 'Load on battery', type: 'number', unit: 'W', default: 200, min: 0, max: 1500, step: 10, group: 'Control', help: 'For the runtime estimate.' },
  ],
  solids: (p) => {
    const u = deskUps(p)
    const battery = str(p, 'mode', 'mains') === 'battery'
    const out: Solid[] = [
      { kind: 'box', mat: { color: '#1B1D21', rough: 0.6, density: 1.3 }, size: [u.w, u.h, u.d], at: [0, u.h / 2, 0], bevel: 6 },
      { kind: 'box', mat: lamp(battery ? '#FFB020' : '#7FD1FF'), size: [50, 28, 0.8], at: [0, u.h - 50, u.d / 2 + 0.1], noCollide: true },
      { kind: 'cyl', mat: BUTTON, r: 7, h: 2, seg: 18, rot: [90, 0, 0], at: [0, u.h - 95, u.d / 2 + 0.5], noCollide: true },
    ]
    for (const o of deskUpsOutlets(p)) out.push(...socketFace(o.standard, o.at, o.dir))
    const plug = deskUpsPlug(u)
    out.push({
      kind: 'tube', mat: { color: '#111318', rough: 0.85, density: 1.3 }, r: 3.5, seg: 10, noCollide: true,
      path: [[-30, 20, -u.d / 2], [-20, 8, -u.d / 2 - 60], [30, 8, -u.d / 2 - 150], [plug[0], plug[1], plug[2] + 20]],
    })
    out.push({ kind: 'box', mat: DARK_PLUG, size: [40, 24, 30], at: [plug[0], plug[1], plug[2] + 15], bevel: 4, noCollide: true })
    return out
  },
  ports: (p) => {
    const u = deskUps(p)
    const std = regionStandard(p)
    const out: Port[] = mainsPorts(deskUpsPlug(u), BACK, '', [7, 0, 0], std, 'plug')
    for (const o of deskUpsOutlets(p)) out.push(...mainsPorts(tip(o.at, o.dir), o.dir, o.prefix, [9, 0, 0], o.standard, 'socket'))
    out.push(face('floor', 'Floor', [0, 0, 0], DOWN))
    return out
  },
  electrical: upsElectrical(regionStandard, deskUpsOutlets, 8, 13),
  mass: (p) => deskUps(p).grams,
  price: (p) => deskUps(p).price,
  readouts: (p) => {
    const u = deskUps(p)
    return [
      { label: 'Capacity', value: `${str(p, 'va', '1500')} VA, ${u.watts} W` },
      { label: 'Sockets', value: `${u.backed} on battery, ${u.surge} surge only` },
      { label: 'Runtime', value: runtime(u.watts, u.half, num(p, 'load', 200)) },
      { label: 'Size', value: `${u.w} × ${u.h} × ${u.d} mm, ${(u.grams / 1000).toFixed(1)} kg` },
    ]
  },
}


/* ------------------------------------------------------------------ */

interface RackUps { depth: number; grams: number; watts: number; c13: number; c19: number; inlet: string; half: number; price: number }

/*
 * APC Smart-UPS 2U sizes: the 1500 VA is 432 × 86 × 477 mm and 26.5 kg,
 * the 3000 VA 432 × 86 × 683 mm and 44.3 kg. Drawn with the ears on, which
 * makes them the 482.6 mm a rack is.
 */
const RACK_UPS: Record<string, RackUps> = {
  '1500': { depth: 477, grams: 26500, watts: 1000, c13: 4, c19: 0, inlet: 'iec-c14', half: 13, price: 950 },
  '3000': { depth: 683, grams: 44300, watts: 2700, c13: 8, c19: 1, inlet: 'iec-c20', half: 7, price: 2200 },
}
const rackUps = (p: Params): RackUps => RACK_UPS[str(p, 'va', '1500')] ?? RACK_UPS['1500']

const RACK_EAR = (482.6 - 432) / 2

function rackUpsOutlets(p: Params): Outlet[] {
  const u = rackUps(p)
  const z = -u.depth / 2
  const out: Outlet[] = Array.from({ length: u.c13 }, (_, k) => ({ prefix: `o${k + 1}`, standard: 'iec-c14', backed: true, at: [-170 + k * 34, 43, z] as Vec3, dir: BACK }))
  for (let k = 0; k < u.c19; k++) out.push({ prefix: `h${k + 1}`, standard: 'iec-c20', backed: true, at: [-170 + u.c13 * 34 + 6, 43, z], dir: BACK })
  return out
}

const upsRack: PartDef = {
  id: 'ups-rack',
  name: 'Rack UPS',
  category: 'mains',
  blurb: 'Two units of battery for a control or server rack',
  tags: ['rack ups', 'ups', 'rackmount ups', '2u ups', 'uninterruptible power supply', 'battery backup', 'smart-ups', 'apc', 'eaton', 'server rack', 'rack', '19 inch'],
  doc: {
    price: 950,
    description:
      'A 2U line-interactive UPS the size of an APC Smart-UPS 1500 or 3000, for a control or server rack, with an IEC inlet and C13 sockets (plus a C19 on the bigger one) that a PDU or the servers plug into directly. It is heavy and deep, so it needs rear support rails as well as the front ears.',
  },
  params: [
    REGION_PARAM,
    { key: 'va', label: 'Rating', type: 'enum', default: '1500', group: 'UPS', options: Object.entries(RACK_UPS).map(([value, u]) => ({ value, label: `${value} VA, ${u.watts} W` })) },
    { key: 'mode', label: 'Running on', type: 'enum', default: 'mains', group: 'Control', options: [{ value: 'mains', label: 'Mains' }, { value: 'battery', label: 'Battery, the mains has gone' }] },
    { key: 'load', label: 'Load on battery', type: 'number', unit: 'W', default: 500, min: 0, max: 3000, step: 50, group: 'Control', help: 'For the runtime estimate.' },
  ],
  solids: (p) => {
    const u = rackUps(p)
    const battery = str(p, 'mode', 'mains') === 'battery'
    const out: Solid[] = [
      { kind: 'box', mat: STEEL_BLACK, size: [432, 86, u.depth], at: [0, 43, 0], bevel: 1.5 },
      { kind: 'box', mat: { color: '#202226', rough: 0.7, density: 1.2 }, size: [430, 84, 0.8], at: [0, 43, u.depth / 2 + 0.1], noCollide: true },
      { kind: 'box', mat: lamp(battery ? '#FFB020' : '#7FD1FF'), size: [60, 22, 0.8], at: [140, 50, u.depth / 2 + 0.3], noCollide: true },
      ...jackSolids([jack('inlet', '', u.inlet === 'iec-c20' ? 'c20' : 'c14', [175, 43, -u.depth / 2], BACK, false)]),
    ]
    for (const sx of [-1, 1] as const) {
      out.push({ kind: 'box', mat: STEEL_BLACK, size: [RACK_EAR, 86, 3], at: [sx * (216 + RACK_EAR / 2), 43, u.depth / 2 - 1.5] })
    }
    for (const o of rackUpsOutlets(p)) out.push(...socketFace(o.standard, o.at, o.dir))
    return out
  },
  ports: (p) => {
    const u = rackUps(p)
    const out: Port[] = mainsPorts([175, 43, -u.depth / 2 - 2], BACK, '', [8, 0, 0], u.inlet, 'plug')
    for (const o of rackUpsOutlets(p)) out.push(...mainsPorts(tip(o.at, o.dir), o.dir, o.prefix, [6, 0, 0], o.standard, 'socket'))
    out.push({ id: 'rail', label: 'Rack rail', kind: 'mechanical', pos: [0, 43, u.depth / 2 - 3], dir: BACK, mate: { type: 'rail', size: 482.6 } })
    return out
  },
  electrical: upsElectrical((p) => rackUps(p).inlet, rackUpsOutlets, 25, 16),
  mass: (p) => rackUps(p).grams,
  price: (p) => rackUps(p).price,
  readouts: (p) => {
    const u = rackUps(p)
    return [
      { label: 'Capacity', value: `${str(p, 'va', '1500')} VA, ${u.watts} W` },
      { label: 'Sockets', value: `${u.c13} × C13${u.c19 ? `, ${u.c19} × C19` : ''}, all on battery` },
      { label: 'Inlet', value: u.inlet === 'iec-c20' ? 'C20, 16 A' : 'C14, 10 A' },
      { label: 'Runtime', value: runtime(u.watts, u.half, num(p, 'load', 500)) },
      { label: 'Rack', value: `2U, ${u.depth} mm deep, ${(u.grams / 1000).toFixed(1)} kg` },
    ]
  },
}

/* ------------------------------------------------------------------ */

const PDU_INPUT: Record<string, { label: string; std: (p: Params) => string; amps: string }> = {
  c14: { label: 'C14 plug, 10 A, from a UPS', std: () => 'iec-c14', amps: '10 A' },
  c20: { label: 'C20 plug, 16 A', std: () => 'iec-c20', amps: '16 A' },
  wall: { label: 'Wall plug', std: regionStandard, amps: 'the wall plug’s rating' },
}
const pduInput = (p: Params) => PDU_INPUT[str(p, 'input', 'c14')] ?? PDU_INPUT.c14

interface PduDims { vertical: boolean; n: number; c19: number; W: number; H: number; D: number; outlets: Outlet[]; plug: Vec3 }

function pduDims(p: Params): PduDims {
  const vertical = str(p, 'form', '1u') === '0u'
  const n = vertical ? int(p, 'outlets', '8') : Math.min(12, int(p, 'outlets', '8'))
  if (!vertical) {
    const D = 100
    const outlets = Array.from({ length: n }, (_, k): Outlet => ({ prefix: `o${k + 1}`, standard: 'iec-c14', backed: true, at: [(k - (n - 1) / 2) * 32 + 20, 22, D / 2], dir: FRONT }))
    return { vertical, n, c19: 0, W: 482.6, H: 44, D, outlets, plug: [150, 22, -D / 2 - 300] }
  }
  const c19 = 3
  const H = 60 + n * 46 + c19 * 52 + 40
  const outlets: Outlet[] = Array.from({ length: n }, (_, k): Outlet => ({ prefix: `o${k + 1}`, standard: 'iec-c14', backed: true, at: [0, 60 + k * 46, 26], dir: FRONT }))
  for (let k = 0; k < c19; k++) outlets.push({ prefix: `h${k + 1}`, standard: 'iec-c20', backed: true, at: [0, 70 + n * 46 + k * 52, 26], dir: FRONT })
  return { vertical, n, c19, W: 56, H, D: 52, outlets, plug: [0, 10, -330] }
}

const pduRack: PartDef = {
  id: 'pdu-rack',
  name: 'Rack PDU',
  category: 'mains',
  blurb: 'A row of IEC sockets that lives in the rack',
  tags: ['pdu', 'rack pdu', 'power distribution unit', 'rack power strip', 'power strip', 'c13', 'c19', 'zero u', '0u', '1u', 'metered pdu', 'rack', 'server rack'],
  doc: {
    price: 70,
    description:
      'A power distribution unit for a 19-inch control or server rack, either a 1U strip across the front or a zero-U bar up the back, with C13 sockets (and C19s on the vertical one) for short IEC leads. Its input limits everything on it: 10 A on a C14 plug, 16 A on a C20.',
  },
  params: [
    REGION_PARAM,
    { key: 'form', label: 'Form', type: 'enum', default: '1u', group: 'PDU', options: [{ value: '1u', label: '1U horizontal' }, { value: '0u', label: 'Zero-U vertical' }] },
    { key: 'outlets', label: 'C13 sockets', type: 'enum', default: '8', group: 'PDU', options: ['8', '12', '16', '24'].map((v) => ({ value: v, label: `${v}` })), help: 'A 1U strip stops at 12.' },
    { key: 'input', label: 'Input', type: 'enum', default: 'c14', group: 'PDU', options: Object.entries(PDU_INPUT).map(([value, i]) => ({ value, label: i.label })) },
    { key: 'metered', label: 'Current meter', type: 'bool', default: false, group: 'PDU' },
  ],
  solids: (p) => {
    const d = pduDims(p)
    const out: Solid[] = []
    if (!d.vertical) {
      out.push({ kind: 'box', mat: STEEL_BLACK, size: [432, d.H, d.D], at: [0, d.H / 2, 0], bevel: 1 })
      for (const sx of [-1, 1] as const) out.push({ kind: 'box', mat: STEEL_BLACK, size: [RACK_EAR, d.H, 3], at: [sx * (216 + RACK_EAR / 2), d.H / 2, d.D / 2 - 1.5] })
      if (bool(p, 'metered', false)) out.push({ kind: 'box', mat: lamp('#FF3B30'), size: [24, 12, 0.8], at: [-185, 22, d.D / 2 + 0.2], noCollide: true })
    } else {
      out.push({ kind: 'box', mat: STEEL_BLACK, size: [d.W, d.H, d.D], at: [0, d.H / 2, 0], bevel: 1 })
      if (bool(p, 'metered', false)) out.push({ kind: 'box', mat: lamp('#FF3B30'), size: [24, 12, 0.8], at: [0, d.H - 20, d.D / 2 + 0.2], noCollide: true })
    }
    for (const o of d.outlets) out.push(...socketFace(o.standard, o.at, o.dir))
    const start: Vec3 = d.vertical ? [0, 20, -d.D / 2] : [150, 22, -d.D / 2]
    out.push({
      kind: 'tube', mat: { color: '#111318', rough: 0.85, density: 1.3 }, r: 4, seg: 10, noCollide: true,
      path: [start, [start[0], start[1] - 6, start[2] - 80], [d.plug[0], d.plug[1], d.plug[2] + 30]],
    })
    return out
  },
  ports: (p) => {
    const d = pduDims(p)
    const out: Port[] = mainsPorts(d.plug, BACK, '', [7, 0, 0], pduInput(p).std(p), 'plug')
    for (const o of d.outlets) out.push(...mainsPorts(tip(o.at, o.dir), o.dir, o.prefix, [6, 0, 0], o.standard, 'socket'))
    out.push(d.vertical
      ? { id: 'rail', label: 'Zero-U mounting', kind: 'mechanical', pos: [0, d.H / 2, -d.D / 2], dir: BACK, mate: { type: 'face' } }
      : { id: 'rail', label: 'Rack rail', kind: 'mechanical', pos: [0, d.H / 2, d.D / 2 - 3], dir: BACK, mate: { type: 'rail', size: 482.6 } })
    return out
  },
  electrical: {
    devices: (p) => {
      const d = pduDims(p)
      return [...feed('#bus', pduInput(p).std(p), 0.01), ...d.outlets.flatMap((o) => tie('#bus', o.prefix, o.standard))]
    },
    limits: { imax: 16, vmax: 400 },
  },
  mass: (p) => {
    const d = pduDims(p)
    return d.vertical ? 1200 + d.n * 90 : 1300 + d.n * 40
  },
  price: (p) => {
    const d = pduDims(p)
    return (d.vertical ? 180 : 45) + d.n * 3 + (bool(p, 'metered', false) ? 120 : 0)
  },
  readouts: (p) => {
    const d = pduDims(p)
    return [
      { label: 'Sockets', value: `${d.n} × C13${d.c19 ? `, ${d.c19} × C19` : ''}` },
      { label: 'Capacity', value: `${pduInput(p).amps}, shared by every socket` },
      { label: 'Size', value: d.vertical ? `${d.H} mm tall, ${d.W} × ${d.D} mm` : `1U, ${d.D} mm deep` },
    ]
  },
}

/* ================================================================== */
/* Rack shelf                                                          */
/* ================================================================== */

const RACK_U = 44.45

const rackShelf: PartDef = {
  id: 'rack-shelf',
  name: 'Rack shelf',
  category: 'network',
  blurb: 'A cantilever tray for things that were never made to rack',
  tags: ['rack shelf', 'shelf', 'rack', 'cantilever shelf', 'rack tray', 'vented shelf', '19 inch', '1u', '2u', 'server rack', 'network rack'],
  doc: {
    price: 45,
    description:
      'A 19-inch shelf hung from the front rails, for a Mac mini, a mini PC, a modem or a NAS in a control or network rack. It is cantilevered, so it carries less the deeper it is and heavy things go near the rails.',
  },
  params: [
    { key: 'units', label: 'Height', type: 'enum', default: '1', group: 'Shelf', options: [{ value: '1', label: '1U' }, { value: '2', label: '2U' }] },
    { key: 'depth', label: 'Depth', type: 'number', unit: 'mm', default: 254, min: 150, max: 600, step: 10, group: 'Shelf' },
    { key: 'vented', label: 'Vented', type: 'bool', default: true, group: 'Shelf' },
  ],
  solids: (p) => {
    const h = int(p, 'units', '1') * RACK_U - 0.8
    const d = num(p, 'depth', 254)
    const out: Solid[] = [
      { kind: 'box', mat: STEEL_BLACK, size: [482.6, h, 2], at: [0, h / 2, d / 2 - 1] },
      { kind: 'box', mat: STEEL_BLACK, size: [440, 2, d], at: [0, 1, 0] },
      { kind: 'box', mat: STEEL_BLACK, size: [440, 20, 1.5], at: [0, 10, -d / 2 + 0.75] },
    ]
    for (const sx of [-1, 1] as const) out.push({ kind: 'box', mat: STEEL_BLACK, size: [1.5, 20, d], at: [sx * 219.25, 10, 0] })
    if (bool(p, 'vented', true)) {
      for (let i = 0; i < 8; i++) {
        out.push({ kind: 'box', mat: HOLE, size: [30, 0.6, d * 0.7], at: [-175 + i * 50, 2.1, 0], noCollide: true })
      }
    }
    return out
  },
  ports: (p) => {
    const h = int(p, 'units', '1') * RACK_U - 0.8
    const d = num(p, 'depth', 254)
    return [
      { id: 'rail', label: 'Rack rail', kind: 'mechanical', pos: [0, h / 2, d / 2 - 2], dir: BACK, mate: { type: 'rail', size: 482.6 } },
      face('top', 'Tray', [0, 2, 0], UP),
    ]
  },
  mass: (p) => {
    const h = int(p, 'units', '1') * RACK_U
    const d = num(p, 'depth', 254)
    return ((440 * d * 1.5 + 482.6 * h * 2 + 2 * d * 20 * 1.5) / 1000) * 7.85
  },
  price: (p) => 25 + num(p, 'depth', 254) * 0.08,
  readouts: (p) => {
    const d = num(p, 'depth', 254)
    return [
      { label: 'Tray', value: `440 × ${d} mm inside the lips` },
      { label: 'Carries', value: `about ${Math.round(Math.max(5, 25 - (d - 250) / 25))} kg spread evenly` },
      { label: 'Takes', value: d >= 200 ? 'A Mac mini, a mini PC or a modem' : 'Small boxes only' },
    ]
  },
}

/* ================================================================== */
/* eGPU                                                                */
/* ================================================================== */

/* A Razer Core X-sized box: 374 long, 168 wide, 230 tall, 6.48 kg. */
function egpuJacks(): Jack[] {
  const z = -187
  return [
    jack('inlet', 'Power inlet', 'c14', [-45, 40, z], BACK, false),
    jack('tb', 'Thunderbolt to the computer', 'usbc', [45, 40, z], BACK),
    jack('dp1', 'Graphics card, DisplayPort 1', 'dp', [20, 170, z], BACK),
    jack('dp2', 'Graphics card, DisplayPort 2', 'dp', [20, 156, z], BACK),
    jack('dp3', 'Graphics card, DisplayPort 3', 'dp', [20, 142, z], BACK),
    jack('hdmi', 'Graphics card, HDMI', 'hdmi', [20, 127, z], BACK),
  ]
}

const egpuEnclosure: PartDef = {
  id: 'egpu-enclosure',
  name: 'eGPU enclosure',
  category: 'computer',
  blurb: 'A desktop graphics card in a box, on one Thunderbolt cable',
  tags: ['egpu', 'external gpu', 'egpu enclosure', 'graphics enclosure', 'thunderbolt gpu', 'razer core', 'gpu dock', 'gpu', 'graphics card', 'thunderbolt'],
  doc: {
    price: 300,
    description:
      'An enclosure for a full-size graphics card with its own supply, joined to a laptop by one Thunderbolt cable that also charges it, for vision, simulation or CAD on a computer with no card. Thunderbolt gives the card about four PCIe lanes, so it runs slower than the same card in a tower.',
  },
  params: [
    REGION_PARAM,
    { key: 'psu', label: 'Supply', type: 'enum', default: '650', group: 'Enclosure', options: ['650', '750'].map((v) => ({ value: v, label: `${v} W` })) },
    { key: 'gpu', label: 'Card power', type: 'number', unit: 'W', default: 250, min: 75, max: 450, step: 25, group: 'Enclosure' },
    { key: 'host', label: 'Charging the laptop', type: 'number', unit: 'W', default: 60, min: 0, max: 100, step: 5, group: 'Control' },
    LOAD(50, 'How hard the card is working.'),
  ],
  solids: () => [
    { kind: 'box', mat: GRAPHITE, size: [168, 230, 374], at: [0, 115, 0], bevel: 4 },
    { kind: 'box', mat: { color: '#141518', rough: 0.9, density: 1 }, size: [0.8, 190, 320], at: [84.1, 120, 0], noCollide: true },
    { kind: 'box', mat: { color: '#5A5F66', metal: 0.8, rough: 0.4, density: 7.8 }, size: [40, 90, 1], at: [20, 150, -187.2], noCollide: true },
    ...jackSolids(egpuJacks()),
  ],
  ports: () => [
    ...jackPorts(egpuJacks()),
    { id: 'hostvbus', label: 'Thunderbolt, charge +', kind: 'electrical', pos: [41, 40, -189], dir: BACK, role: 'power', imax: 5, solderable: false },
    { id: 'hostgnd', label: 'Thunderbolt, GND', kind: 'electrical', pos: [49, 40, -189], dir: BACK, role: 'gnd', imax: 5, solderable: false },
    ...mainsPorts([-45, 40, -189], BACK, '', [8, 0, 0]),
    face('desk', 'Desk', [0, 0, 0], DOWN),
  ],
  electrical: load(
    (p) => (num(p, 'gpu', 250) * (0.08 + 0.92 * (num(p, 'load', 50) / 100)) + 15 + num(p, 'host', 60)) / 0.88,
    () => [{ type: 'vsource', v: 20, a: 'hostvbus', b: 'hostgnd', rint: 0.05 }],
  ),
  mass: () => 6480,
  readouts: (p) => {
    const psu = int(p, 'psu', '650')
    const gpu = num(p, 'gpu', 250)
    const spare = psu - gpu - 100 - 15
    const w = (gpu * (0.08 + 0.92 * (num(p, 'load', 50) / 100)) + 15 + num(p, 'host', 60)) / 0.88
    return [
      { label: 'Drawing now', value: `${w.toFixed(0)} W, ${amps(p, w)}` },
      { label: 'Supply', value: `${psu} W: ${spare >= 0 ? `${spare} W spare` : `${-spare} W short`} with a ${gpu} W card and 100 W to the laptop` },
      { label: 'Link', value: 'About 22 Gb/s of PCIe over Thunderbolt 3 or 4' },
      { label: 'Card', value: 'Not included: the price is the enclosure' },
    ]
  },
}

/* ================================================================== */
/* Cables                                                              */
/* ================================================================== */

const RHO_CU = 1.68e-8
const ohms = (mm: number, mm2: number): number => (RHO_CU * mm * 1e3) / Math.max(mm2, 1e-4)

/** A gentle sag from end to end, so a cable does not read as a rod. */
function drape(len: number, y: number, sag: number, steps = 16): Vec3[] {
  const out: Vec3[] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    out.push([-len / 2 + t * len, y + sag * Math.min(len, 400) * 4 * t * (1 - t), 0])
  }
  return out
}

const JACKET = { color: '#1B1D21', rough: 0.6, density: 1.3, name: 'Cable jacket' }

interface PlugShape { mold: Vec3; shell: Vec3; label: string }
const plugLen = (s: PlugShape): number => s.mold[0] + s.shell[0]

function plugSolids(s: PlugShape, x: number, sign: 1 | -1, y: number): Solid[] {
  return [
    { kind: 'box', mat: JACKET, size: s.mold, at: [x + (sign * s.mold[0]) / 2, y, 0], bevel: Math.min(2.5, s.mold[1] / 3) },
    { kind: 'box', mat: METAL, size: s.shell, at: [x + sign * (s.mold[0] + s.shell[0] / 2), y, 0], bevel: 0.5 },
  ]
}

const VIDEO_PLUGS: Record<string, PlugShape> = {
  dp: { mold: [30, 10, 21], shell: [12, 4.8, 16], label: 'DisplayPort' },
  mdp: { mold: [22, 8, 13], shell: [7, 4.6, 7.6], label: 'Mini DisplayPort' },
  usbc: { mold: [22, 6.5, 12], shell: [6.5, 2.6, 8.4], label: 'USB-C' },
}
const DP_ENDS: Record<string, [string, string]> = { 'dp-dp': ['dp', 'dp'], 'mdp-dp': ['mdp', 'dp'], 'usbc-dp': ['usbc', 'dp'] }
const dpEnds = (p: Params): [PlugShape, PlugShape] => {
  const [a, b] = DP_ENDS[str(p, 'ends', 'dp-dp')] ?? DP_ENDS['dp-dp']
  return [VIDEO_PLUGS[a], VIDEO_PLUGS[b]]
}

const cableDisplayport: PartDef = {
  id: 'cable-displayport',
  name: 'DisplayPort cable',
  category: 'wire',
  blurb: 'Full-size, Mini or USB-C to DisplayPort, to a monitor or HMI screen',
  tags: ['displayport cable', 'displayport', 'dp cable', 'dp', 'mini displayport', 'usb-c to displayport', 'monitor cable', 'video cable', 'display cable', 'dp 1.4', 'dp 2.1', 'dp80'],
  doc: {
    price: 12,
    description:
      'A DisplayPort lead from a computer to a monitor or an HMI screen, whose rated speed depends on its length. A passive DP80 cable is certified to about 1 m, DP40 to 2 m and DisplayPort 1.4 at full rate to about 3 m; longer runs need an active or fibre cable.',
  },
  params: [
    { key: 'ends', label: 'Ends', type: 'enum', default: 'dp-dp', group: 'Cable', options: Object.entries(DP_ENDS).map(([value, [a, b]]) => ({ value, label: `${VIDEO_PLUGS[a].label} to ${VIDEO_PLUGS[b].label}` })) },
    { key: 'rate', label: 'Rating', type: 'enum', default: 'dp14', group: 'Cable', options: [{ value: 'dp14', label: 'DisplayPort 1.4, HBR3' }, { value: 'dp40', label: 'DP40, UHBR10' }, { value: 'dp80', label: 'DP80, UHBR20' }] },
    { key: 'length', label: 'Length', type: 'number', unit: 'mm', default: 1800, min: 300, max: 15000, step: 100, group: 'Cable' },
  ],
  solids: (p) => {
    const [a, b] = dpEnds(p)
    const len = num(p, 'length', 1800)
    const body = Math.max(len - plugLen(a) - plugLen(b), 40)
    const y = 7
    return [
      { kind: 'tube', mat: JACKET, r: 3, seg: 12, path: drape(body, y, 0.04).map(([x, yy, z]): Vec3 => [x + (plugLen(a) - plugLen(b)) / 2, yy, z]) },
      ...plugSolids(a, -body / 2 + (plugLen(a) - plugLen(b)) / 2, -1, y),
      ...plugSolids(b, body / 2 + (plugLen(a) - plugLen(b)) / 2, 1, y),
    ]
  },
  ports: (p) => {
    const [a, b] = dpEnds(p)
    const len = num(p, 'length', 1800)
    const total = Math.max(len, plugLen(a) + plugLen(b) + 40)
    return [
      { id: 'a', label: `${a.label} plug A`, kind: 'electrical', pos: [-total / 2 - 0.5, 7, 0], dir: LEFT, role: 'io', imax: 0.05 },
      { id: 'b', label: `${b.label} plug B`, kind: 'electrical', pos: [total / 2 + 0.5, 7, 0], dir: RIGHT, role: 'io', imax: 0.05 },
    ]
  },
  price: (p) => (str(p, 'rate', 'dp14') === 'dp14' ? 8 : 18) + num(p, 'length', 1800) * 0.004,
  readouts: (p) => {
    const m = num(p, 'length', 1800) / 1000
    const rate = str(p, 'rate', 'dp14')
    const limit = rate === 'dp80' ? 1 : rate === 'dp40' ? 2 : 3
    const carries = rate === 'dp80' ? '80 Gb/s: 4K at 240 Hz, 8K at 60 Hz' : rate === 'dp40' ? '40 Gb/s: 4K at 240 Hz with DSC' : '32.4 Gb/s: 4K at 144 Hz, 8K at 60 Hz with DSC'
    return [
      { label: 'Length', value: `${m.toFixed(1)} m` },
      { label: 'Carries', value: m <= limit ? carries : `Not at full rate past about ${limit} m: use an active or fibre cable` },
    ]
  },
}

/* ------------------------------------------------------------------ */

const TB_PLUG = VIDEO_PLUGS.usbc

const cableThunderbolt: PartDef = {
  id: 'cable-thunderbolt',
  name: 'Thunderbolt cable',
  category: 'wire',
  blurb: 'USB-C both ends, certified for 40 or 80 Gb/s and up to 240 W',
  tags: ['thunderbolt cable', 'thunderbolt', 'usb4 cable', 'usb-c cable', 'usb4', 'tb4', 'tb5', 'usb c to c', 'active cable', '40gbps', '80gbps', '240w'],
  doc: {
    price: 30,
    description:
      'A certified Thunderbolt and USB4 cable with an e-marker, which lets it carry 5 A, for a dock, a fast drive or an eGPU. Thunderbolt 4 cables run full speed to 2 m; Thunderbolt 5 cables are passive to 1 m and active beyond.',
  },
  params: [
    { key: 'gen', label: 'Generation', type: 'enum', default: 'tb4', group: 'Cable', options: [{ value: 'tb4', label: 'Thunderbolt 4, 40 Gb/s, 100 W' }, { value: 'tb5', label: 'Thunderbolt 5, 80 Gb/s, 240 W' }] },
    { key: 'length', label: 'Length', type: 'enum', default: '800', group: 'Cable', options: ['300', '500', '800', '1000', '2000', '3000'].map((v) => ({ value: v, label: `${parseInt(v, 10) / 1000} m` })) },
  ],
  solids: (p) => {
    const len = int(p, 'length', '800')
    const body = Math.max(len - 2 * plugLen(TB_PLUG), 40)
    const y = 5
    return [
      { kind: 'tube', mat: JACKET, r: 2.4, seg: 10, path: drape(body, y, 0.04) },
      ...plugSolids(TB_PLUG, -body / 2, -1, y),
      ...plugSolids(TB_PLUG, body / 2, 1, y),
    ]
  },
  ports: (p) => {
    const len = int(p, 'length', '800')
    const end = Math.max(len, 2 * plugLen(TB_PLUG) + 40) / 2 + 0.5
    const out: Port[] = []
    for (const [id, sign] of [['a', -1], ['b', 1]] as const) {
      const dir: Vec3 = [sign, 0, 0]
      out.push({ id, label: `USB-C plug ${id.toUpperCase()}, data`, kind: 'electrical', pos: [sign * end, 5, 0], dir, role: 'io', imax: 0.05 })
      out.push({ id: `${id}_vbus`, label: `USB-C plug ${id.toUpperCase()}, VBUS`, kind: 'electrical', pos: [sign * end, 5, -2], dir, role: 'power', imax: 5 })
      out.push({ id: `${id}_gnd`, label: `USB-C plug ${id.toUpperCase()}, GND`, kind: 'electrical', pos: [sign * end, 5, 2], dir, role: 'gnd', imax: 5 })
    }
    return out
  },
  electrical: {
    /* 5 A cables carry power on about 20 AWG, there and back. */
    devices: (p) => {
      const r = ohms(int(p, 'length', '800'), 0.52)
      return [
        { type: 'resistor', a: 'a_vbus', b: 'b_vbus', r },
        { type: 'resistor', a: 'a_gnd', b: 'b_gnd', r },
      ]
    },
  },
  price: (p) => {
    const m = int(p, 'length', '800') / 1000
    return (str(p, 'gen', 'tb4') === 'tb5' ? 45 : 25) + m * (m > 1 ? 30 : 15)
  },
  readouts: (p) => {
    const m = int(p, 'length', '800') / 1000
    const tb5 = str(p, 'gen', 'tb4') === 'tb5'
    return [
      { label: 'Length', value: `${m} m` },
      { label: 'Data', value: tb5 ? (m <= 1 ? '80 Gb/s, 120 Gb/s to displays, passive' : '80 Gb/s, active') : m <= 0.8 ? '40 Gb/s, passive' : '40 Gb/s, active' },
      { label: 'Power', value: tb5 ? '240 W, 48 V at 5 A' : '100 W, 20 V at 5 A' },
      { label: 'Drop at 5 A', value: `${(ohms(int(p, 'length', '800'), 0.52) * 2 * 5).toFixed(2)} V` },
    ]
  },
}

/* ------------------------------------------------------------------ */

const SDI: Record<string, { label: string; reach: number; carries: string }> = {
  '3g': { label: '3G-SDI', reach: 100, carries: '1080p at 60 fps' },
  '12g': { label: '12G-SDI', reach: 70, carries: '4K at 60 fps' },
}
const sdi = (p: Params) => SDI[str(p, 'grade', '3g')] ?? SDI['3g']

const cableSdi: PartDef = {
  id: 'cable-sdi',
  name: 'SDI cable',
  category: 'wire',
  blurb: '75 ohm coax with locking BNC plugs, for long video runs',
  tags: ['sdi cable', 'sdi', 'bnc cable', 'bnc', 'coax', '12g-sdi', '3g-sdi', 'video cable', 'broadcast', '75 ohm', 'rg6', 'rg59'],
  doc: {
    price: 20,
    description:
      'A 75 ohm coax lead with locking BNC plugs for cameras watching a rig or a room, since SDI runs much further than HDMI and carries embedded audio. Reach depends on the cable as well as the grade; the figures here are for RG6-size cable.',
  },
  params: [
    { key: 'grade', label: 'Grade', type: 'enum', default: '3g', group: 'Cable', options: Object.entries(SDI).map(([value, s]) => ({ value, label: s.label })) },
    { key: 'length', label: 'Length', type: 'number', unit: 'mm', default: 5000, min: 500, max: 100000, step: 500, group: 'Cable' },
  ],
  solids: (p) => {
    const len = num(p, 'length', 5000)
    const body = Math.max(len - 2 * 40, 40)
    const y = 8
    const out: Solid[] = [{ kind: 'tube', mat: { ...JACKET, color: '#1F3F7A' }, r: 3.4, seg: 12, path: drape(body, y, 0.04) }]
    for (const s of [-1, 1] as const) {
      out.push({ kind: 'cyl', mat: JACKET, r: 5, h: 22, seg: 16, rot: [0, 0, 90], at: [s * (body / 2 + 11), y, 0] })
      out.push({ kind: 'cyl', mat: METAL, r: 7.2, h: 14, seg: 20, rot: [0, 0, 90], at: [s * (body / 2 + 29), y, 0] })
      out.push({ kind: 'cyl', mat: METAL, r: 4.5, h: 4, seg: 16, rot: [0, 0, 90], at: [s * (body / 2 + 38), y, 0] })
    }
    return out
  },
  ports: (p) => {
    const end = Math.max(num(p, 'length', 5000), 120) / 2 + 0.5
    return [
      { id: 'a', label: 'BNC plug A', kind: 'electrical', pos: [-end, 8, 0], dir: LEFT, role: 'io', imax: 0.05 },
      { id: 'b', label: 'BNC plug B', kind: 'electrical', pos: [end, 8, 0], dir: RIGHT, role: 'io', imax: 0.05 },
    ]
  },
  price: (p) => 10 + num(p, 'length', 5000) * (str(p, 'grade', '3g') === '12g' ? 0.004 : 0.002),
  readouts: (p) => {
    const m = num(p, 'length', 5000) / 1000
    const s = sdi(p)
    return [
      { label: 'Length', value: `${m.toFixed(1)} m` },
      { label: 'Carries', value: m <= s.reach ? `${s.carries}, with audio` : `Past the ${s.reach} m it is good for: add a repeater` },
    ]
  },
}

registerParts([
  macMini, macStudio, macbook, imac, miniPc, pcSff,
  dockThunderbolt, kvmSwitch, adapterUsbcVideo, captureCard,
  hdmiSwitch, hdmiSplitter, extenderHdbaset, switcherVideo, cameraPtz, videoBar,
  surgeProtector, upsDesktop, upsRack, pduRack, rackShelf,
  egpuEnclosure, cableDisplayport, cableThunderbolt, cableSdi,
])
