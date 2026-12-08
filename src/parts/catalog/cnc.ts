import type { MatRef, PartDef, Params, Port, Solid, Vec3 } from '../kernel/types'
import { registerParts } from '../kernel/registry'
import { bool, circle, num, str } from './_helpers'

/**
 * Machines that cut.
 *
 * A ball-screw axis, a spindle, the inverter that runs it and the chain its
 * cables travel in. Heavier than the belt-and-rod parts in `hardware.ts`,
 * because what decides whether a router can cut aluminium is how stiff the
 * axes are and how much the spindle can push.
 */

const BLACK: MatRef = { color: '#15171A', rough: 0.55, density: 1.3, name: 'Moulded black' }
const CAST: MatRef = { color: '#3A3F46', metal: 0.7, rough: 0.5, density: 2.7, name: 'Cast aluminium' }
const GROUND: MatRef = { color: '#C9CED5', metal: 1, rough: 0.22, density: 7.85, name: 'Ground steel' }
const BLOCK: MatRef = { color: '#5B6470', metal: 0.85, rough: 0.35, density: 7.85, name: 'Rail carriage' }
const BODY: MatRef = { color: '#B9C0C8', metal: 0.9, rough: 0.28, density: 7.0, name: 'Spindle body' }
const CARBIDE: MatRef = { color: '#6C7078', metal: 1, rough: 0.2, density: 14.5, name: 'Carbide' }
const HOSE: MatRef = { color: '#3D7FD6', rough: 0.35, density: 1.1, name: 'Coolant hose' }
const TERMINAL: MatRef = { color: '#2F9E5B', rough: 0.5, density: 1.4, name: 'Terminal block' }

/* ================================================================== */
/* Ball-screw axis                                                     */
/* ================================================================== */

/** Underside to the top of the carriage, mm. */
export const AXIS_HEIGHT = 84
export const AXIS_WIDTH = 150
const CARRIAGE = 190

const AXIS_MOTORS: Record<string, { torque: number; len: number; price: number }> = {
  '400': { torque: 1.27, len: 120, price: 120 },
  '750': { torque: 2.39, len: 146, price: 150 },
  '1000': { torque: 3.18, len: 165, price: 190 },
}
const motorOf = (p: Params) => AXIS_MOTORS[str(p, 'motor', '750')] ?? AXIS_MOTORS['750']

/** Where along the axis the carriage is, mm from the middle. */
export function axisAt(length: number, carriage: number): number {
  const travel = Math.max(0, length - CARRIAGE - 70)
  return -travel / 2 + travel * Math.min(1, Math.max(0, carriage / 100))
}

const axis: PartDef = {
  id: 'axis-ballscrew',
  name: 'Ball-screw axis',
  category: 'motion',
  blurb: 'Two rails, a ball screw and a servo: one straight line, held stiff',
  tags: ['linear axis', 'linear stage', 'ball screw', 'sfu1610', 'hgr20', 'cnc', 'gantry', 'servo', 'linear module', 'motion'],
  doc: {
    price: 420,
    description:
      'A carriage on two profile rails, driven by a ball screw with a servo on the end. Two of them side by side carry a gantry, one across the gantry carries the Z, and a short one standing up is the Z. A long screw has a speed limit of its own: past about 1200 mm it starts to whip before the motor runs out of speed.',
  },
  params: [
    { key: 'length', label: 'Length', type: 'number', unit: 'mm', default: 1000, min: 300, max: 2500, step: 10, group: 'Size' },
    { key: 'carriage', label: 'Carriage', type: 'number', unit: '%', default: 50, min: 0, max: 100, step: 1, group: 'Control' },
    { key: 'motor', label: 'Motor', type: 'enum', default: '750', group: 'Drive', options: Object.keys(AXIS_MOTORS).map((w) => ({ value: w, label: `${w} W servo` })) },
  ],
  solids: (p) => {
    const L = num(p, 'length', 1000)
    const x = axisAt(L, num(p, 'carriage', 50))
    const m = motorOf(p)
    const end = L / 2
    const out: Solid[] = [
      { kind: 'box', mat: 'alu-anod-black', size: [L, 30, AXIS_WIDTH], at: [0, 15, 0], bevel: 2 },
      // Bearing blocks, and the bell housing the motor bolts to.
      { kind: 'box', mat: CAST, size: [24, 46, 60], at: [-end + 14, 53, 0], bevel: 2 },
      { kind: 'box', mat: CAST, size: [26, 46, 60], at: [end - 14, 53, 0], bevel: 2 },
      { kind: 'cyl', mat: GROUND, r: 8, h: L - 30, at: [0, 54, 0], rot: [0, 0, 90], seg: 20 },
      { kind: 'box', mat: CAST, size: [58, 84, 84], at: [end + 29, 54, 0], bevel: 3 },
      { kind: 'box', mat: BLACK, size: [m.len - 40, 78, 78], at: [end + 58 + (m.len - 40) / 2, 54, 0], bevel: 5 },
      { kind: 'box', mat: CAST, size: [34, 74, 74], at: [end + 58 + m.len - 40 + 17, 54, 0], bevel: 5 },
      { kind: 'box', mat: BLACK, size: [30, 16, 34], at: [end + 92, 100, 0], bevel: 2 },
      // The nut, under the carriage.
      { kind: 'cyl', mat: GROUND, r: 18, h: 44, at: [x, 54, 0], rot: [0, 0, 90], seg: 24 },
      { kind: 'box', mat: CAST, size: [CARRIAGE, 14, AXIS_WIDTH + 6], at: [x, AXIS_HEIGHT - 7, 0], bevel: 2 },
    ]
    for (const z of [-54, 54]) {
      out.push({ kind: 'box', mat: GROUND, size: [L - 6, 18, 20], at: [0, 39, z], bevel: 1.5 })
      for (const dx of [-58, 58]) out.push({ kind: 'box', mat: BLOCK, size: [62, 30, 38], at: [x + dx, 55, z], bevel: 2 })
      for (const dx of [-72, -44, 44, 72]) out.push({ kind: 'cyl', mat: BLACK, r: 5, h: 2, at: [x + dx, AXIS_HEIGHT, z], seg: 12, noCollide: true })
    }
    return out
  },
  ports: (p) => {
    const L = num(p, 'length', 1000)
    const x = axisAt(L, num(p, 'carriage', 50))
    const pin = (id: string, label: string, i: number, role: 'power' | 'gnd' | 'io', imax: number): Port => ({
      id, label, kind: 'electrical', pos: [L / 2 + 82 + i * 5, 109, 0], dir: [0, 1, 0], role, imax,
    })
    return [
      pin('u', 'Phase U', 0, 'power', 10), pin('v', 'Phase V', 1, 'power', 10), pin('w', 'Phase W', 2, 'power', 10),
      pin('pe', 'Earth', 3, 'gnd', 10), pin('enc', 'Encoder', 4, 'io', 0.2),
      { id: 'base', label: 'Underside', kind: 'mechanical', pos: [0, 0, 0], dir: [0, -1, 0], mate: { type: 'face' } },
      { id: 'carriage', label: 'Carriage', kind: 'mechanical', pos: [x, AXIS_HEIGHT, 0], dir: [0, 1, 0], mate: { type: 'face' } },
    ]
  },
  electrical: {
    devices: () => [
      { type: 'resistor', r: 0.9, a: 'u', b: '#star' },
      { type: 'resistor', r: 0.9, a: 'v', b: '#star' },
      { type: 'resistor', r: 0.9, a: 'w', b: '#star' },
      { type: 'resistor', r: 2e6, a: 'pe', b: '#star' },
      { type: 'resistor', r: 1e5, a: 'enc', b: 'pe' },
    ],
    limits: { imax: 14 },
  },
  mass: (p) => 4200 + num(p, 'length', 1000) * 13,
  price: (p) => 110 + num(p, 'length', 1000) * 0.21 + motorOf(p).price,
  readouts: (p) => {
    const L = num(p, 'length', 1000)
    const force = (2 * Math.PI * 0.9 * motorOf(p).torque) / 0.01
    return [
      { label: 'Travel', value: `${Math.max(0, L - CARRIAGE - 70)} mm` },
      { label: 'Pushes, all day', value: `${Math.round(force / 10) * 10} N` },
      // Four fifths of the speed a 16 mm screw starts to whip at, with a 10 mm lead.
      { label: 'Top speed', value: `${Math.round(Math.min(500, (0.8 * 15.1e7 * 13 * 10) / (L * L * 60)))} mm/s` },
    ]
  },
}

/* ================================================================== */
/* Spindle                                                             */
/* ================================================================== */

/** Axis of the spindle to the face its clamp bolts on, mm. */
export const SPINDLE_BACK = 58
/** Nose to the middle of its clamps. */
export const GRIP = 136
/** Nose to the tip of the cutter. */
export const CUTTER = 38

const spindle: PartDef = {
  id: 'spindle-cnc',
  name: 'Router spindle',
  category: 'motion',
  blurb: 'A water-cooled motor with a collet, 24,000 rpm',
  tags: ['spindle', 'cnc', 'router', 'er20', 'collet', 'water cooled', '2.2kw', 'milling', 'endmill'],
  doc: {
    price: 190,
    description:
      'Three-phase, water-cooled, with a collet for the cutter. It needs an inverter: it takes 400 Hz to reach 24,000 rpm, and the mains is 50. It also needs its coolant running before it spins, because the bearings go first.',
  },
  params: [
    { key: 'power', label: 'Power', type: 'enum', default: '2200', group: 'Spindle', options: [{ value: '1500', label: '1.5 kW' }, { value: '2200', label: '2.2 kW' }] },
    { key: 'clamp', label: 'Clamp', type: 'bool', default: true, group: 'Spindle' },
  ],
  solids: (p) => {
    const h = str(p, 'power', '2200') === '1500' ? 190 : 215
    const out: Solid[] = [
      { kind: 'cyl', mat: BODY, r: 40, h, at: [0, 18 + h / 2, 0], seg: 48, chamfer: 2 },
      { kind: 'cyl', mat: CAST, r: 41, h: 14, at: [0, h + 14, 0], seg: 48, chamfer: 2 },
      { kind: 'cyl', mat: GROUND, r: 24, h: 10, at: [0, 14, 0], seg: 36 },
      { kind: 'cyl', mat: GROUND, r: 17, h: 22, at: [0, 4, 0], seg: 6 },
      { kind: 'cyl', mat: CARBIDE, r: 4, h: CUTTER + 4, at: [0, -CUTTER / 2, 0], seg: 12 },
      // Coolant in and out, and the plug.
      { kind: 'cyl', mat: HOSE, r: 5, h: 34, at: [-20, h + 36, 0], seg: 14 },
      { kind: 'cyl', mat: HOSE, r: 5, h: 34, at: [20, h + 36, 0], seg: 14 },
      { kind: 'cyl', mat: BLACK, r: 10, h: 26, at: [0, h + 32, 14], seg: 20 },
    ]
    if (bool(p, 'clamp', true)) {
      for (const y of [GRIP - 40, GRIP + 40]) {
        out.push(
          { kind: 'box', mat: CAST, size: [108, 44, SPINDLE_BACK - 36], at: [0, y, -36 - (SPINDLE_BACK - 36) / 2], bevel: 3 },
          { kind: 'extrude', mat: CAST, profile: { outline: circle(52, 0, 0, 44), holes: [circle(40.5, 0, 0, 44)] }, depth: 44, rot: [-90, 0, 0], at: [0, y, 0] },
        )
      }
    }
    return out
  },
  ports: (p) => {
    const h = str(p, 'power', '2200') === '1500' ? 190 : 215
    const pin = (id: string, label: string, i: number, role: 'power' | 'gnd'): Port => ({
      id, label, kind: 'electrical', pos: [-6 + i * 4, h + 46, 14], dir: [0, 1, 0], role, imax: 12,
    })
    return [
      pin('u', 'Phase U', 0, 'power'), pin('v', 'Phase V', 1, 'power'), pin('w', 'Phase W', 2, 'power'), pin('pe', 'Earth', 3, 'gnd'),
      { id: 'mount', label: 'Clamp face', kind: 'mechanical', pos: [0, GRIP, -SPINDLE_BACK], dir: [0, 0, -1], mate: { type: 'face' } },
    ]
  },
  electrical: {
    devices: () => [
      { type: 'resistor', r: 1.4, a: 'u', b: '#star' },
      { type: 'resistor', r: 1.4, a: 'v', b: '#star' },
      { type: 'resistor', r: 1.4, a: 'w', b: '#star' },
      { type: 'resistor', r: 2e6, a: 'pe', b: '#star' },
    ],
    limits: { imax: 12 },
  },
  mass: () => 5200,
  price: (p) => (str(p, 'power', '2200') === '1500' ? 150 : 190),
  readouts: () => [{ label: 'Speed', value: '8,000 to 24,000 rpm' }, { label: 'Collet', value: 'ER20, up to 13 mm' }],
}

/* ================================================================== */
/* Inverter                                                            */
/* ================================================================== */

const inverterWatts = (p: Params): number => (2200 * num(p, 'load', 35)) / 100 / 0.9 + 20

const inverter: PartDef = {
  id: 'inverter-spindle',
  name: 'Spindle inverter',
  category: 'motion',
  blurb: 'Makes the 400 Hz a spindle runs on',
  tags: ['vfd', 'inverter', 'frequency drive', 'spindle drive', '2.2kw', 'cnc'],
  doc: { price: 130, description: 'Takes single-phase mains and gives a spindle three phases at any frequency up to 400 Hz, which is what sets its speed. Give it its own circuit, and keep its motor cable away from the signal wires.' },
  params: [{ key: 'load', label: 'Cutting at', type: 'number', unit: '%', default: 35, min: 0, max: 100, step: 5, group: 'Control' }],
  solids: () => [
    { kind: 'box', mat: BLACK, size: [125, 190, 120], at: [0, 95, 60], bevel: 5 },
    { kind: 'box', mat: { color: '#2A0A0A', emissive: '#FF4A3A', emissiveIntensity: 0.55, rough: 0.3 }, size: [46, 18, 1], at: [0, 158, 120.4], noCollide: true },
    { kind: 'box', mat: CAST, size: [78, 46, 2], at: [0, 116, 120.6], bevel: 0.6, noCollide: true },
    { kind: 'silk', mat: 'silkscreen', size: [70, 16], at: [0, 84, 120.4], noCollide: true, items: [{ t: 'text', at: [0, 0], text: '2.2 kW  0-400 Hz', size: 6, bold: true }] },
    { kind: 'box', mat: TERMINAL, size: [104, 18, 12], at: [0, 22, 122], bevel: 1 },
  ],
  ports: () => {
    const pins: [string, string, 'power' | 'gnd' | 'io' | 'passive'][] = [
      ['l', 'Live in', 'passive'], ['n', 'Neutral in', 'passive'], ['e', 'Earth in', 'gnd'],
      ['u', 'Phase U', 'power'], ['v', 'Phase V', 'power'], ['w', 'Phase W', 'power'], ['pe', 'Motor earth', 'gnd'], ['run', 'Run', 'io'],
    ]
    return pins.map(([id, label, role], i): Port => ({
      id, label, kind: 'electrical', pos: [-45.5 + i * 13, 22, 128] as Vec3, dir: [0, 0, 1] as Vec3, role, imax: role === 'io' ? 0.1 : 16,
    }))
  },
  electrical: {
    devices: (p) => [
      { type: 'resistor', a: 'l', b: 'n', r: (230 * 230) / inverterWatts(p) },
      { type: 'resistor', a: 'e', b: 'n', r: 2e6 },
      { type: 'short', a: 'pe', b: 'e' },
      ...['u', 'v', 'w'].map((id) => ({ type: 'resistor' as const, a: id, b: 'e', r: 1e6 })),
      { type: 'resistor', a: 'run', b: 'e', r: 1e5 },
    ],
    limits: { vmax: 400 },
  },
  mass: () => 2100,
  price: () => 130,
  readouts: (p) => [{ label: 'Draws now', value: `${Math.round(inverterWatts(p))} W, ${(inverterWatts(p) / 230).toFixed(1)} A` }],
}

/* ================================================================== */
/* Cable chain                                                         */
/* ================================================================== */

const chain: PartDef = {
  id: 'chain-cable',
  name: 'Cable chain',
  category: 'motion',
  blurb: 'Carries cables to something that moves',
  tags: ['drag chain', 'energy chain', 'cable carrier', 'cable chain', 'cnc', 'gantry'],
  doc: { price: 24, description: 'One end is fixed, the other moves with the machine, and the cables inside never bend tighter than the loop. Fill it no more than about 60 %, and tie the cables at both ends.' },
  params: [
    { key: 'length', label: 'Run', type: 'number', unit: 'mm', default: 900, min: 200, max: 2500, step: 10, group: 'Size' },
    { key: 'at', label: 'Moving end', type: 'number', unit: '%', default: 50, min: 5, max: 95, step: 1, group: 'Layout' },
    { key: 'width', label: 'Width', type: 'number', unit: 'mm', default: 38, min: 18, max: 100, step: 1, group: 'Size' },
  ],
  solids: (p) => {
    const L = num(p, 'length', 900)
    const w = num(p, 'width', 38)
    const top = (L * num(p, 'at', 50)) / 100
    const R = 42
    /* The fixed run along the floor, round the loop, and back to the moving end. */
    const bend = (top + L) / 2
    const flat = bend
    const arc = Math.PI * R
    const back = bend - top
    const total = flat + arc + back
    const n = Math.round(total / 26)
    const out: Solid[] = []
    for (let i = 0; i < n; i++) {
      const s = ((i + 0.5) / n) * total
      let x: number
      let y: number
      let a = 0
      if (s < flat) [x, y] = [s, 12]
      else if (s < flat + arc) {
        const t = (s - flat) / R
        x = flat + Math.sin(t) * R
        y = 12 + R - Math.cos(t) * R
        a = (t * 180) / Math.PI
      } else [x, y] = [flat - (s - flat - arc), 12 + 2 * R]
      out.push({ kind: 'box', mat: BLACK, size: [24, 22, w], at: [x - L / 2, y, 0], rot: [0, 0, a], bevel: 2 })
    }
    return out
  },
  ports: () => [],
  mass: (p) => num(p, 'length', 900) * 0.7,
  price: (p) => 8 + num(p, 'length', 900) * 0.018,
}

registerParts([axis, spindle, inverter, chain])
