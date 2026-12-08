import type { MatRef, PartDef, Params, Port, Solid, Vec2, Vec3 } from '../kernel/types'
import { registerParts } from '../kernel/registry'
import { bool, num, str } from './_helpers'

/**
 * Machines that move a person.
 *
 * Servo actuators, the drives behind them and the cockpit on top: what a
 * motion simulator is made of, and what is missing from a catalogue that
 * stops at hobby servos. The figures are worked out from the motor and the
 * screw, because the choice between a 5 mm and a 10 mm lead is the whole
 * design: one lifts twice as much, the other moves twice as fast.
 */

const BLACK: MatRef = { color: '#15171A', rough: 0.55, density: 1.3, name: 'Moulded black' }
const GLOSS: MatRef = { color: '#17191C', rough: 0.46, clearcoat: 0.15, density: 1.8, name: 'Glass-fibre shell' }
const POWDER: MatRef = { color: '#23262B', metal: 0.35, rough: 0.6, density: 7.85, name: 'Powder-coated steel' }
const CHROME: MatRef = { color: '#D5D9DE', metal: 1, rough: 0.12, density: 7.85, name: 'Hard chrome' }
const CAST: MatRef = { color: '#3A3F46', metal: 0.7, rough: 0.5, density: 2.7, name: 'Cast aluminium' }
const TERMINAL: MatRef = { color: '#2F9E5B', rough: 0.5, density: 1.4, name: 'Terminal block' }

/** Corners rounded off a polygon, twice over. */
function soft(pts: Vec2[], passes = 2): Vec2[] {
  let p = pts
  for (let k = 0; k < passes; k++) {
    p = p.flatMap(([x, y], i): Vec2[] => {
      const [u, v] = p[(i + 1) % p.length]
      return [[x * 0.75 + u * 0.25, y * 0.75 + v * 0.25], [x * 0.25 + u * 0.75, y * 0.25 + v * 0.75]]
    })
  }
  return p
}

/* ================================================================== */
/* Electric actuator                                                   */
/* ================================================================== */

interface Servo { torque: number; len: number; flange: number; mass: number; price: number }

/** AC servo motors, 3000 rpm. */
const SERVOS: Record<string, Servo> = {
  '400': { torque: 1.27, len: 124, flange: 60, mass: 1600, price: 120 },
  '750': { torque: 2.39, len: 151, flange: 80, mass: 2900, price: 150 },
  '1000': { torque: 3.18, len: 170, flange: 80, mass: 3700, price: 190 },
}
const SERVO_OPTIONS = Object.keys(SERVOS).map((w) => ({ value: w, label: `${w} W servo` }))
const servoOf = (p: Params): Servo => SERVOS[str(p, 'motor', '750')] ?? SERVOS['750']

const SCREWS: Record<string, { lead: number; label: string }> = {
  '1605': { lead: 5, label: '16 × 5 mm, strong' },
  '1610': { lead: 10, label: '16 × 10 mm, fast' },
  '2010': { lead: 10, label: '20 × 10 mm, stiff' },
}

/** Pin to pin with the rod right in. */
export const actuatorShut = (stroke: number): number => stroke + 205

/** Newtons the rod can push all day, and millimetres a second at 3000 rpm. */
export function actuatorRating(p: Params): { force: number; speed: number } {
  const lead = (SCREWS[str(p, 'screw', '1610')] ?? SCREWS['1610']).lead
  return { force: (2 * Math.PI * 0.85 * servoOf(p).torque) / (lead / 1000), speed: (3000 / 60) * lead }
}

const actuator: PartDef = {
  id: 'actuator-servo',
  name: 'Servo actuator',
  category: 'motion',
  blurb: 'A ball screw in a tube, driven by an AC servo beside it',
  tags: ['linear actuator', 'electric cylinder', 'servo actuator', 'motion simulator', 'stewart platform', 'hexapod', 'ball screw', 'sfu1610', 'motion rig'],
  doc: {
    price: 260,
    description:
      'An electric cylinder: an AC servo turns a ball screw through a toothed belt and the rod comes out. A screw with a 5 mm lead pushes twice as hard as one with 10 mm and moves half as fast. Motion rigs want speed, so 10 mm is the usual choice. It holds its position with power on. Switched off, the load can push a ball screw back down, so a rig needs a brake or a landing pose.',
  },
  params: [
    { key: 'stroke', label: 'Stroke', type: 'number', unit: 'mm', default: 200, min: 50, max: 500, step: 10, group: 'Actuator' },
    { key: 'extension', label: 'Rod out', type: 'number', unit: 'mm', default: 100, min: 0, max: 500, step: 1, group: 'Control' },
    { key: 'screw', label: 'Ball screw', type: 'enum', default: '1610', group: 'Actuator', options: Object.entries(SCREWS).map(([value, s]) => ({ value, label: s.label })) },
    { key: 'motor', label: 'Motor', type: 'enum', default: '750', group: 'Actuator', options: SERVO_OPTIONS },
  ],
  solids: (p) => {
    const stroke = num(p, 'stroke', 200)
    const ext = Math.min(num(p, 'extension', 100), stroke)
    const m = servoOf(p)
    const tube = stroke + 95
    const top = 75 + tube
    const len = actuatorShut(stroke) + ext
    const mz = 34 + m.flange / 2
    const out: Solid[] = [
      // The eye at the foot, and the belt housing over it.
      { kind: 'cyl', mat: 'steel-zinc', r: 13, h: 22, rot: [0, 0, 90], seg: 28, chamfer: 1.5 },
      { kind: 'box', mat: 'steel-zinc', size: [18, 22, 18], at: [0, 17, 0] },
      { kind: 'box', mat: CAST, size: [m.flange + 4, 47, mz + m.flange / 2 + 34], at: [0, 51, (mz + m.flange / 2 - 34) / 2], bevel: 4 },
      // Barrel and end cap.
      { kind: 'box', mat: 'alu-6063', size: [54, tube - 24, 54], at: [0, 75 + (tube - 24) / 2, 0], bevel: 6 },
      { kind: 'box', mat: CAST, size: [62, 26, 62], at: [0, top - 13, 0], bevel: 4 },
      { kind: 'cyl', mat: 'brass', r: 17, h: 6, at: [0, top + 2, 0], seg: 28 },
      // The rod and its eye. There is a stroke of it inside the barrel, to come out.
      { kind: 'cyl', mat: CHROME, r: 11, h: stroke + 32, at: [0, len - 8 - (stroke + 32) / 2, 0], seg: 28, tag: 'slide' },
      { kind: 'cyl', mat: 'steel-zinc', r: 13, h: 20, at: [0, len - 18, 0], seg: 6, tag: 'slide' },
      { kind: 'cyl', mat: 'steel-zinc', r: 13, h: 22, at: [0, len, 0], rot: [0, 0, 90], seg: 28, chamfer: 1.5, tag: 'slide' },
      // The motor, standing beside the barrel.
      { kind: 'box', mat: 'alu-6063', size: [m.flange, 10, m.flange], at: [0, 80, mz], bevel: 2 },
      { kind: 'box', mat: BLACK, size: [m.flange - 4, m.len - 46, m.flange - 4], at: [0, 85 + (m.len - 46) / 2, mz], bevel: 5 },
      { kind: 'box', mat: CAST, size: [m.flange - 8, 34, m.flange - 8], at: [0, 85 + m.len - 46 + 17, mz], bevel: 5 },
      { kind: 'box', mat: BLACK, size: [32, 28, 16], at: [0, 112, mz + m.flange / 2 + 5], bevel: 2 },
    ]
    for (const x of [-21, 21]) for (const z of [-21, 21]) out.push({ kind: 'cyl', mat: 'steel-zinc', r: 4.5, h: 5, at: [x, top + 1, z], seg: 6 })
    return out
  },
  ports: (p) => {
    const z = 34 + servoOf(p).flange + 13
    const pin = (id: string, label: string, i: number, role: 'power' | 'gnd' | 'io', imax: number): Port => ({
      id, label, kind: 'electrical', pos: [-12 + i * 6, 112, z], dir: [0, 0, 1], role, imax,
    })
    const stroke = num(p, 'stroke', 200)
    return [
      pin('u', 'Phase U', 0, 'power', 10), pin('v', 'Phase V', 1, 'power', 10), pin('w', 'Phase W', 2, 'power', 10),
      pin('pe', 'Earth', 3, 'gnd', 10), pin('enc', 'Encoder', 4, 'io', 0.2),
      { id: 'foot', label: 'Foot eye', kind: 'mechanical', pos: [0, 0, 0], dir: [0, -1, 0], mate: { type: 'hole', size: 12 } },
      { id: 'rod', label: 'Rod eye', kind: 'mechanical', pos: [0, actuatorShut(stroke) + Math.min(num(p, 'extension', 100), stroke), 0], dir: [0, 1, 0], mate: { type: 'hole', size: 12 } },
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
  mass: (p) => servoOf(p).mass + 2600 + num(p, 'stroke', 200) * 6,
  price: (p) => 90 + num(p, 'stroke', 200) * 0.12 + servoOf(p).price,
  readouts: (p) => {
    const r = actuatorRating(p)
    const stroke = num(p, 'stroke', 200)
    return [
      { label: 'Pushes, all day', value: `${Math.round(r.force)} N, ${Math.round(r.force / 9.81)} kg` },
      { label: 'Top speed', value: `${Math.round(r.speed)} mm/s` },
      { label: 'Eye to eye', value: `${actuatorShut(stroke)} to ${actuatorShut(stroke) + stroke} mm` },
    ]
  },
}

/* ================================================================== */
/* Servo drive                                                         */
/* ================================================================== */

/** What a drive takes from the wall, watts. */
const driveWatts = (p: Params): number => ((parseInt(str(p, 'watts', '750'), 10) || 750) * num(p, 'load', 20)) / 100 / 0.85 + 15

const drive: PartDef = {
  id: 'drive-servo',
  name: 'Servo drive',
  category: 'motion',
  blurb: 'Mains in, three phases out, step and direction to steer it',
  tags: ['servo drive', 'ac servo', 'step direction', 'motor controller', 'motion simulator', 'driver'],
  doc: {
    price: 95,
    description:
      'Turns single-phase 230 V into the three phases an AC servo runs on, and reads the encoder to keep it where it was told to be. Steered with step and direction pulses. The capacitors inside make every drive pull a surge when it is switched on, so six of them want a C-curve breaker.',
  },
  params: [
    { key: 'watts', label: 'Motor', type: 'enum', default: '750', group: 'Drive', options: SERVO_OPTIONS },
    { key: 'load', label: 'Working at', type: 'number', unit: '%', default: 20, min: 0, max: 100, step: 5, group: 'Control', help: 'Share of the rated motor power. Hard motion peaks near the top and averages about a fifth.' },
  ],
  solids: (p) => {
    const out: Solid[] = [
      { kind: 'box', mat: CAST, size: [50, 168, 30], at: [0, 84, 15], bevel: 1 },
      { kind: 'box', mat: BLACK, size: [55, 170, 105], at: [0, 85, 82], bevel: 3 },
      { kind: 'box', mat: { color: '#0A2A1E', emissive: '#35E08A', emissiveIntensity: 0.5, rough: 0.3 }, size: [30, 13, 1], at: [0, 148, 135], noCollide: true },
      { kind: 'silk', mat: 'silkscreen', size: [50, 24], at: [0, 118, 134.8], noCollide: true, items: [{ t: 'text', at: [0, 5], text: 'AC SERVO', size: 5, bold: true }, { t: 'text', at: [0, -4], text: `${str(p, 'watts', '750')} W  230 V`, size: 4 }] },
      { kind: 'box', mat: TERMINAL, size: [44, 14, 12], at: [0, 14, 138], bevel: 1 },
      { kind: 'box', mat: TERMINAL, size: [36, 12, 12], at: [0, 92, 138], bevel: 1 },
      { kind: 'box', mat: 'steel', size: [30, 14, 8], at: [0, 54, 137], bevel: 1 },
    ]
    return out
  },
  ports: () => {
    const row = (pins: [string, string, 'power' | 'gnd' | 'io' | 'passive', number][], y: number, pitch: number): Port[] =>
      pins.map(([id, label, role, imax], i) => ({
        id, label, kind: 'electrical' as const, pos: [(i - (pins.length - 1) / 2) * pitch, y, 144] as Vec3, dir: [0, 0, 1] as Vec3, role, imax,
      }))
    return [
      ...row([['l', 'Live in', 'passive', 16], ['n', 'Neutral in', 'passive', 16], ['e', 'Earth in', 'gnd', 16]], 92, 10),
      ...row([['step', 'Step', 'io', 0.1], ['dir', 'Direction', 'io', 0.1], ['enc', 'Encoder', 'io', 0.2]], 54, 8),
      ...row([['u', 'Phase U', 'power', 10], ['v', 'Phase V', 'power', 10], ['w', 'Phase W', 'power', 10], ['pe', 'Motor earth', 'gnd', 10]], 14, 9),
    ]
  },
  electrical: {
    devices: (p) => [
      { type: 'resistor', a: 'l', b: 'n', r: (230 * 230) / driveWatts(p) },
      { type: 'resistor', a: 'e', b: 'n', r: 2e6 },
      { type: 'short', a: 'pe', b: 'e' },
      ...['u', 'v', 'w'].map((id) => ({ type: 'resistor' as const, a: id, b: 'e', r: 1e6 })),
      ...['step', 'dir', 'enc'].map((id) => ({ type: 'resistor' as const, a: id, b: 'e', r: 1e5 })),
    ],
    limits: { vmax: 400 },
  },
  mass: () => 1100,
  price: (p) => 60 + (parseInt(str(p, 'watts', '750'), 10) || 750) * 0.05,
  readouts: (p) => [
    { label: 'Draws now', value: `${Math.round(driveWatts(p))} W, ${(driveWatts(p) / 230).toFixed(1)} A` },
    { label: 'Flat out', value: `${Math.round((parseInt(str(p, 'watts', '750'), 10) || 750) / 0.85)} W` },
  ],
}

/* ================================================================== */
/* Universal joint                                                     */
/* ================================================================== */

/** Mounting face to pivot, mm. */
export const JOINT_HEIGHT = 45

const joint: PartDef = {
  id: 'joint-universal',
  name: 'Universal joint',
  category: 'motion',
  blurb: 'A cross between two forks, so an actuator can lean any way',
  tags: ['universal joint', 'cardan', 'u-joint', 'hexapod', 'stewart platform', 'pivot', 'clevis', 'actuator mount'],
  doc: { price: 22, description: 'One end of a hexapod leg. It tilts both ways and does not twist, which is what stops the rod spinning inside the actuator instead of moving.' },
  params: [],
  solids: () => [
    { kind: 'box', mat: POWDER, size: [84, 10, 84], at: [0, 5, 0], bevel: 2 },
    { kind: 'box', mat: 'steel-zinc', size: [9, 50, 40], at: [-24, 34, 0], bevel: 2 },
    { kind: 'box', mat: 'steel-zinc', size: [9, 50, 40], at: [24, 34, 0], bevel: 2 },
    { kind: 'cyl', mat: 'steel', r: 6, h: 66, at: [0, JOINT_HEIGHT, 0], rot: [0, 0, 90], seg: 20, chamfer: 1 },
    ...[-31, 31].flatMap((x) => [-31, 31].map((z): Solid => ({ kind: 'cyl', mat: 'steel-zinc', r: 6.5, h: 6, at: [x, 13, z], seg: 6 }))),
  ],
  ports: () => [
    { id: 'face', label: 'Mounting face', kind: 'mechanical', pos: [0, 0, 0], dir: [0, -1, 0], mate: { type: 'face' } },
    { id: 'pin', label: 'Pivot', kind: 'mechanical', pos: [0, JOINT_HEIGHT, 0], dir: [0, 1, 0], mate: { type: 'stud', size: 12 } },
  ],
  mass: () => 950,
}

/* ================================================================== */
/* Hexapod frame                                                       */
/* ================================================================== */

/** Where a hexapod frame's six joints go: three pairs, `spread` degrees either side of each corner. */
export function hexJoints(radius: number, spread: number): Vec2[] {
  return [90, 210, 330].flatMap((c) => [c - spread, c + spread].map((a): Vec2 => [radius * Math.cos((a * Math.PI) / 180), radius * Math.sin((a * Math.PI) / 180)]))
}

/** Floor to the top of a joint pad, mm. */
export const hexTop = (section: number, feet: boolean): number => (feet ? 30 : 0) + section + 6

const hexFrame: PartDef = {
  id: 'frame-hexapod',
  name: 'Hexapod frame',
  category: 'structural',
  blurb: 'A welded six-sided ring with a pad at each joint',
  tags: ['hexapod', 'stewart platform', 'motion platform', '6dof', 'frame', 'welded', 'steel', 'motion simulator', 'base'],
  doc: { price: 180, description: 'The base or the moving top of a six-legged platform, in welded box section. The joints sit in three pairs. Turn the top half a pair round from the base and the six legs make triangles, which is what makes it stiff.' },
  params: [
    { key: 'radius', label: 'Joint circle', type: 'number', unit: 'mm', default: 680, min: 200, max: 1200, step: 10, group: 'Frame', help: 'From the middle to each joint.' },
    { key: 'spread', label: 'Pair half-angle', type: 'number', unit: '°', default: 22, min: 6, max: 28, step: 1, group: 'Frame' },
    { key: 'section', label: 'Box section', type: 'number', unit: 'mm', default: 50, min: 30, max: 100, step: 10, group: 'Frame' },
    { key: 'feet', label: 'Levelling feet', type: 'bool', default: true, group: 'Frame' },
    { key: 'color', label: 'Colour', type: 'color', default: '#23262B', group: 'Frame' },
  ],
  solids: (p) => {
    const s = num(p, 'section', 50)
    const feet = bool(p, 'feet', true)
    const y = (feet ? 30 : 0) + s / 2
    const pts = hexJoints(num(p, 'radius', 680), num(p, 'spread', 22))
    // Hollow section, so the solid ring drawn here is a fifth of the weight.
    const steel: MatRef = { color: str(p, 'color', '#23262B'), metal: 0.35, rough: 0.6, density: 1.6, name: 'Welded box section' }
    // A ring cut from one outline, so the six corners are mitred like a weld.
    const ring = (d: number): Vec2[] => pts.map(([x, z]): Vec2 => {
      const l = Math.hypot(x, z)
      return [(x * (l + d)) / l, (z * (l + d)) / l]
    })
    const out: Solid[] = [
      { kind: 'extrude', mat: steel, profile: { outline: ring(s * 0.62), holes: [ring(-s * 0.62)] }, depth: s - 3, rot: [90, 0, 0], at: [0, y, 0], bevel: 1.5 },
    ]
    for (const [x, z] of pts) {
      out.push({ kind: 'box', mat: steel, size: [96, 8, 96], at: [x, y + s / 2 + 2, z], bevel: 1 })
      if (feet) {
        out.push({ kind: 'cyl', mat: 'steel-zinc', r: 7, h: 26, at: [x, 17, z], seg: 16 })
        out.push({ kind: 'cyl', mat: 'rubber', r: 28, h: 10, at: [x, 5, z], seg: 28, chamfer: 2 })
      }
    }
    return out
  },
  ports: (p) =>
    hexJoints(num(p, 'radius', 680), num(p, 'spread', 22)).map(([x, z], i) => ({
      id: `j${i + 1}`, label: `Joint pad ${i + 1}`, kind: 'mechanical' as const,
      pos: [x, hexTop(num(p, 'section', 50), bool(p, 'feet', true)), z] as Vec3, dir: [0, 1, 0] as Vec3, mate: { type: 'face' as const },
    })),
  price: (p) => 60 + num(p, 'radius', 680) * 0.18,
}

const foot: PartDef = {
  id: 'foot-levelling',
  name: 'Levelling foot',
  category: 'structural',
  blurb: 'A rubber pad on a threaded stud',
  tags: ['foot', 'feet', 'levelling', 'leveling', 'machine foot', 'frame', 'extrusion', 'm8', 'rubber'],
  doc: { price: 2.5, description: 'Screws into the end or the slot of a frame. Turning it lifts that corner, which is how a frame stops rocking on a floor that is not flat. The gap it leaves is where the cables go.' },
  params: [{ key: 'height', label: 'Height', type: 'number', unit: 'mm', default: 36, min: 20, max: 100, step: 1, group: 'Foot' }],
  solids: (p) => {
    const h = num(p, 'height', 36)
    return [
      { kind: 'cyl', mat: 'rubber', r: 20, h: 9, at: [0, 4.5, 0], seg: 28, chamfer: 2 },
      { kind: 'cyl', mat: 'steel-zinc', r: 4, h: h - 8, at: [0, 8 + (h - 8) / 2, 0], seg: 16 },
      { kind: 'cyl', mat: 'steel-zinc', r: 7.5, h: 6, at: [0, 12, 0], seg: 6 },
    ]
  },
  ports: (p) => [{ id: 'stud', label: 'Stud', kind: 'mechanical', pos: [0, num(p, 'height', 36), 0], dir: [0, 1, 0], mate: { type: 'stud', size: 8 } }],
}

/* ================================================================== */
/* Racing seat                                                         */
/* ================================================================== */

const seat: PartDef = {
  id: 'seat-racing',
  name: 'Racing seat',
  category: 'peripheral',
  blurb: 'A fixed-back bucket with a harness',
  tags: ['racing seat', 'bucket seat', 'sim racing', 'cockpit', 'simulator', 'harness', 'seat', 'motion simulator'],
  doc: { price: 240, description: 'A one-piece bucket seat. On a motion rig the sides do the work: they push you, instead of you bracing against the wheel. The harness adds the braking feel and keeps you in when the platform tips.' },
  params: [
    { key: 'color', label: 'Cushions', type: 'color', default: '#B3202A', group: 'Seat' },
    { key: 'harness', label: 'Harness', type: 'bool', default: true, group: 'Seat' },
  ],
  solids: (p) => {
    const pad: MatRef = { color: str(p, 'color', '#B3202A'), rough: 0.95, density: 0.1, name: 'Seat fabric' }
    const trim: MatRef = { color: '#1D1F23', rough: 0.95, density: 0.1, name: 'Seat trim' }
    const web: MatRef = { color: '#C9CDD3', rough: 0.85, density: 0.3, name: 'Webbing' }
    // The side of the shell, seen from the side: thigh, hip, then up the back.
    const wing = soft([[265, 40], [285, 150], [200, 185], [40, 170], [-40, 250], [-80, 420], [-70, 540], [-130, 630], [-230, 655], [-280, 640], [-262, 560], [-215, 300], [-170, 60], [-135, 20]])
    const back = soft([[-205, 0], [-215, 260], [-262, 420], [-258, 560], [-165, 620], [-150, 830], [-100, 875], [100, 875], [150, 830], [165, 620], [258, 560], [262, 420], [215, 260], [205, 0]])
    const inset = back.map(([x, y]): Vec2 => [x * 0.76, 60 + y * 0.84])
    const slot = (x: number): Vec2[] => [[x - 34, 640], [x + 34, 640], [x + 30, 672], [x - 30, 672]]
    const lean: Vec3 = [-15, 0, 0]
    const hinge: Vec3 = [0, 30, -175]
    const out: Solid[] = [
      { kind: 'extrude', mat: GLOSS, profile: { outline: back, holes: [slot(-72), slot(72)] }, depth: 16, rot: lean, at: hinge, bevel: 5 },
      // The raised panel down the back, with a stripe of the cushion colour.
      {
        kind: 'group', mat: GLOSS, at: hinge, rot: lean, children: [
          { kind: 'extrude', mat: { color: '#2B2F35', rough: 0.7, density: 1.8, name: 'Carbon panel' }, profile: { outline: inset.filter(([, y]) => y < 600) }, depth: 6, at: [0, 0, -10], bevel: 3 },
          { kind: 'box', mat: pad, size: [44, 430, 4], at: [0, 320, -15], bevel: 1.5 },
        ],
      },
      { kind: 'box', mat: GLOSS, size: [400, 18, 430], at: [0, 62, 40], rot: [-9, 0, 0], bevel: 6 },
      { kind: 'extrude', mat: GLOSS, profile: { outline: wing }, depth: 14, rot: [0, -90, 0], at: [-212, 0, 0], bevel: 8 },
      { kind: 'extrude', mat: GLOSS, profile: { outline: wing }, depth: 14, rot: [0, -90, 0], at: [212, 0, 0], bevel: 8 },
      { kind: 'box', mat: trim, size: [372, 60, 380], at: [0, 100, 50], rot: [-9, 0, 0], bevel: 26 },
      { kind: 'box', mat: pad, size: [220, 62, 330], at: [0, 106, 56], rot: [-9, 0, 0], bevel: 26 },
      {
        kind: 'group', mat: pad, at: hinge, rot: lean, children: [
          { kind: 'box', mat: trim, size: [356, 250, 54], at: [0, 215, 34], bevel: 24 },
          { kind: 'box', mat: pad, size: [210, 235, 62], at: [0, 215, 34], bevel: 26 },
          { kind: 'box', mat: trim, size: [400, 220, 54], at: [0, 470, 32], bevel: 24 },
          { kind: 'box', mat: pad, size: [220, 205, 62], at: [0, 470, 32], bevel: 26 },
          { kind: 'box', mat: trim, size: [230, 120, 50], at: [0, 770, 30], bevel: 22 },
        ],
      },
      ...[-190, 190].map((x): Solid => ({ kind: 'box', mat: POWDER, size: [8, 70, 330], at: [x, 35, 20], bevel: 1 })),
    ]
    if (bool(p, 'harness', true)) {
      for (const s of [-1, 1]) {
        out.push({
          kind: 'group', mat: web, at: hinge, rot: lean, noCollide: true, children: [
            { kind: 'box', mat: web, size: [50, 440, 4], at: [s * 66, 440, 69], rot: [0, 0, s * 4], bevel: 1 },
            { kind: 'box', mat: 'steel-zinc', size: [58, 34, 8], at: [s * 56, 330, 72], bevel: 2 },
          ],
        })
        out.push({ kind: 'box', mat: web, size: [170, 48, 4], at: [s * 95, 178, -32], rot: [-40, s * 12, s * 10], noCollide: true, bevel: 1 })
      }
      out.push({ kind: 'cyl', mat: 'steel-zinc', r: 30, h: 16, at: [0, 186, -24], rot: [50, 0, 0], seg: 32, chamfer: 3, noCollide: true })
    }
    return out
  },
  ports: () =>
    [-1, 1].flatMap((s) => [-1, 1].map((t): Port => ({
      id: `m${s < 0 ? 'l' : 'r'}${t < 0 ? 'b' : 'f'}`, label: 'M8 mount', kind: 'mechanical', pos: [s * 190, 0, 20 + t * 140], dir: [0, -1, 0], mate: { type: 'thread', size: 8 }, groupId: 'mounts',
    }))),
  mass: () => 8500,
}

/* ================================================================== */
/* Wheel and pedals                                                    */
/* ================================================================== */

const torqueOf = (p: Params): number => parseInt(str(p, 'torque', '12'), 10) || 12

const rim: PartDef = {
  id: 'wheel-rim',
  name: 'Racing wheel rim',
  category: 'peripheral',
  blurb: 'A 330 mm rim with its quick release',
  tags: ['steering wheel', 'racing wheel', 'rim', 'sim racing', 'cockpit', 'motion simulator'],
  model: {
    url: 'models/racing-wheel.glb',
    fit: 'bbox',
    axes: {},
    credit: { title: '[Free] Racing Steering Wheel', author: 'Robert Prispilović', license: 'CC-BY-4.0', source: 'https://sketchfab.com/3d-models/free-racing-steering-wheel-aac10d1d350c455ea234c151837a92c8' },
  },
  doc: { price: 110, description: 'The part you hold. It clips to the shaft of a wheel base, so one base can take a round rim for rallying and a flat one for single seaters.' },
  params: [],
  solids: () => [
    { kind: 'torus', mat: 'rubber', r: 149, tube: 16, seg: 48, at: [0, 0, -16] },
    { kind: 'box', mat: 'alu-anod-black', size: [286, 40, 6], at: [0, 0, -20] },
    { kind: 'cyl', mat: 'alu-anod-black', r: 34, h: 108, at: [0, 0, -84], rot: [90, 0, 0], seg: 32 },
  ],
  ports: () => [{ id: 'hub', label: 'Quick release', kind: 'mechanical', pos: [0, 0, -138], dir: [0, 0, -1], mate: { type: 'face' } }],
  mass: () => 1500,
}

const wheelbase: PartDef = {
  id: 'wheelbase-direct',
  name: 'Direct-drive wheel base',
  category: 'peripheral',
  blurb: 'A servo motor with the steering wheel on its shaft',
  tags: ['direct drive', 'sim racing', 'wheelbase', 'force feedback', 'ffb', 'cockpit', 'motion simulator', 'steering'],
  doc: { price: 510, description: 'No belt and no gears: the rim is on the motor shaft, so what the tyres do arrives in your hands unfiltered. At these torques the mount matters as much as the motor. A desk clamp will not hold one.' },
  params: [{ key: 'torque', label: 'Peak torque', type: 'enum', default: '12', group: 'Base', options: ['8', '12', '20'].map((v) => ({ value: v, label: `${v} N·m` })) }],
  solids: (p) => {
    const L = 90 + torqueOf(p) * 4
    const out: Solid[] = [
      { kind: 'cyl', mat: 'steel', r: 22, h: 18, at: [0, 69, 9], rot: [90, 0, 0], seg: 32 },
      { kind: 'box', mat: 'alu-anod-black', size: [138, 138, 12], at: [0, 69, -6], bevel: 3 },
      { kind: 'box', mat: BLACK, size: [130, 130, L], at: [0, 69, -10 - L / 2], bevel: 8 },
    ]
    for (let i = 0; i < 7; i++) out.push({ kind: 'box', mat: 'alu-anod-black', size: [136, 136, 4], at: [0, 69, -30 - i * ((L - 40) / 6)], bevel: 1.5 })
    return out
  },
  ports: (p) => [
    { id: 'usb', label: 'USB', kind: 'electrical', pos: [-20, 69, -12 - 90 - torqueOf(p) * 4], dir: [0, 0, -1], role: 'io', imax: 0.5 },
    { id: 'pedals', label: 'Pedals', kind: 'electrical', pos: [20, 69, -12 - 90 - torqueOf(p) * 4], dir: [0, 0, -1], role: 'io', imax: 0.5 },
    { id: 'shaft', label: 'Shaft', kind: 'mechanical', pos: [0, 69, 18], dir: [0, 0, 1], mate: { type: 'face' } },
    { id: 'mount', label: 'Base mount', kind: 'mechanical', pos: [0, 0, -40], dir: [0, -1, 0], mate: { type: 'face' } },
  ],
  mass: (p) => 4200 + torqueOf(p) * 180,
  price: (p) => 170 + torqueOf(p) * 28,
}

const pedals: PartDef = {
  id: 'pedals-sim',
  name: 'Load-cell pedals',
  category: 'peripheral',
  blurb: 'Throttle, clutch and a brake that reads force',
  tags: ['pedals', 'sim racing', 'load cell pedals', 'brake', 'throttle', 'clutch', 'cockpit', 'motion simulator'],
  doc: { price: 290, description: 'Three pedals on a steel plate. The brake measures how hard it is pushed, as a real one does. A firm push is 60 kg or more, so the plate has to be bolted to the frame.' },
  params: [{ key: 'clutch', label: 'Clutch', type: 'bool', default: true, group: 'Pedals' }],
  solids: (p) => {
    const out: Solid[] = [{ kind: 'box', mat: POWDER, size: [380, 8, 300], at: [0, 4, 0], bevel: 1 }]
    for (const x of bool(p, 'clutch', true) ? [125, 15, -110] : [125, 15]) {
      out.push(
        { kind: 'box', mat: POWDER, size: [44, 46, 120], at: [x, 31, 30], bevel: 3 },
        { kind: 'box', mat: 'alu-anod-black', size: [22, 190, 12], at: [x, 135, 22], rot: [14, 0, 0], bevel: 2 },
        { kind: 'box', mat: 'alu-5052', size: [66, 96, 7], at: [x, 205, 31], rot: [14, 0, 0], bevel: 2 },
        { kind: 'cyl', mat: { color: '#C4262C', metal: 0.4, rough: 0.4, density: 7.85 }, r: 13, h: 90, at: [x, 92, 66], rot: [60, 0, 0], seg: 24, chamfer: 2 },
      )
    }
    return out
  },
  ports: () => [
    { id: 'usb', label: 'USB', kind: 'electrical', pos: [60, 20, 90], dir: [0, 0, 1], role: 'io', imax: 0.5 },
    { id: 'plate', label: 'Plate', kind: 'mechanical', pos: [0, 0, 0], dir: [0, -1, 0], mate: { type: 'face' } },
  ],
  mass: () => 6200,
}

/* ================================================================== */
/* Control                                                             */
/* ================================================================== */

const AXES = [1, 2, 3, 4, 5, 6]

const controller: PartDef = {
  id: 'controller-motion',
  name: 'Motion controller, six axes',
  category: 'module',
  blurb: 'Takes the pose from the game and steps six drives to it',
  tags: ['motion controller', 'step direction', '6dof', 'hexapod', 'stewart platform', 'motion simulator', 'inverse kinematics', 'cnc controller'],
  doc: { price: 85, description: 'Reads the motion of the car or aircraft over USB, works out how long each leg has to be and sends pulses to all six drives at once. The stop input is normally closed, so a broken wire stops the rig.' },
  params: [],
  solids: () => [
    { kind: 'box', mat: BLACK, size: [170, 100, 28], at: [0, 50, 14], bevel: 3 },
    { kind: 'box', mat: TERMINAL, size: [156, 12, 12], at: [0, 12, 30], bevel: 1 },
    { kind: 'box', mat: TERMINAL, size: [60, 12, 12], at: [-40, 88, 30], bevel: 1 },
    { kind: 'silk', mat: 'silkscreen', size: [150, 36], at: [0, 52, 28.2], noCollide: true, items: [{ t: 'text', at: [0, 6], text: '6-AXIS MOTION', size: 9, bold: true }, { t: 'text', at: [0, -8], text: 'STEP / DIR   24 V   USB', size: 5 }] },
  ],
  ports: () => [
    ...AXES.flatMap((i): Port[] => [
      { id: `s${i}`, label: `Axis ${i} step`, kind: 'electrical', pos: [-85 + i * 23, 12, 37], dir: [0, 0, 1], role: 'io', imax: 0.1 },
      { id: `d${i}`, label: `Axis ${i} direction`, kind: 'electrical', pos: [-76 + i * 23, 12, 37], dir: [0, 0, 1], role: 'io', imax: 0.1 },
    ]),
    { id: 'v24', label: '24 V in', kind: 'electrical', pos: [-62, 88, 37], dir: [0, 0, 1], role: 'power', imax: 2 },
    { id: 'gnd', label: '0 V', kind: 'electrical', pos: [-48, 88, 37], dir: [0, 0, 1], role: 'gnd', imax: 2 },
    { id: 'stop', label: 'Stop loop', kind: 'electrical', pos: [-34, 88, 37], dir: [0, 0, 1], role: 'io', imax: 0.1 },
    { id: 'usb', label: 'USB', kind: 'electrical', pos: [60, 100, 14], dir: [0, 1, 0], role: 'io', imax: 0.5 },
  ],
  electrical: {
    devices: () => [
      { type: 'resistor', a: 'v24', b: 'gnd', r: 115 },
      { type: 'resistor', a: 'stop', b: 'gnd', r: 4700 },
      { type: 'resistor', a: 'usb', b: 'gnd', r: 1e6 },
      ...AXES.flatMap((i) => ['s', 'd'].map((k) => ({ type: 'resistor' as const, a: `${k}${i}`, b: 'gnd', r: 1e5 }))),
    ],
    limits: { vmax: 30 },
  },
  mass: () => 320,
}

const psu: PartDef = {
  id: 'psu-din-24v',
  name: '24 V supply, DIN rail',
  category: 'power',
  blurb: 'Mains in, 24 V out, clips to the rail',
  tags: ['24v', 'power supply', 'psu', 'din rail', 'control panel', 'industrial'],
  doc: { price: 24, description: 'The supply for the control side of a machine: controllers, relays, sensors and the stop loop. The motors do not run from it.' },
  params: [{ key: 'watts', label: 'Output', type: 'enum', default: '60', group: 'Supply', options: ['30', '60', '120'].map((v) => ({ value: v, label: `${v} W` })) }],
  solids: () => [
    { kind: 'box', mat: { color: '#D9DCE0', rough: 0.5, density: 1.6 }, size: [54, 90, 56], at: [0, 0, 28], bevel: 2 },
    { kind: 'silk', mat: 'silkscreen', size: [46, 30], ink: '#23262B', at: [0, 0, 56.2], noCollide: true, items: [{ t: 'text', at: [0, 4], text: 'DC 24 V', size: 7, bold: true }] },
    { kind: 'box', mat: BLACK, size: [50, 12, 10], at: [0, 37, 54], bevel: 1 },
    { kind: 'box', mat: BLACK, size: [50, 12, 10], at: [0, -37, 54], bevel: 1 },
  ],
  ports: () => [
    { id: 'l', label: 'Live in', kind: 'electrical', pos: [-15, 37, 59], dir: [0, 0, 1], role: 'passive', imax: 6 },
    { id: 'n', label: 'Neutral in', kind: 'electrical', pos: [0, 37, 59], dir: [0, 0, 1], role: 'passive', imax: 6 },
    { id: 'e', label: 'Earth in', kind: 'electrical', pos: [15, 37, 59], dir: [0, 0, 1], role: 'gnd', imax: 6 },
    { id: 'p', label: '+24 V', kind: 'electrical', pos: [-9, -37, 59], dir: [0, 0, 1], role: 'power', imax: 5 },
    { id: 'm', label: '0 V', kind: 'electrical', pos: [9, -37, 59], dir: [0, 0, 1], role: 'gnd', imax: 5 },
    { id: 'rail', label: 'DIN clip', kind: 'mechanical', pos: [0, 0, 0], dir: [0, 0, -1], mate: { type: 'face' } },
  ],
  electrical: {
    devices: () => [
      { type: 'resistor', a: 'l', b: 'n', r: 8800 },
      { type: 'resistor', a: 'e', b: 'n', r: 2e6 },
      { type: 'vsource', a: 'p', b: 'm', v: 24, rint: 0.05 },
      { type: 'resistor', a: 'm', b: 'e', r: 10 },
    ],
    supplies: ['p'],
  },
  mass: () => 210,
  price: (p) => 14 + (parseInt(str(p, 'watts', '60'), 10) || 60) * 0.2,
}

const estop: PartDef = {
  id: 'button-estop',
  name: 'Emergency stop',
  category: 'electromech',
  blurb: 'A red mushroom that latches off until you twist it',
  tags: ['emergency stop', 'e-stop', 'estop', 'kill switch', 'mushroom', 'safety', 'stop button'],
  doc: { price: 14, description: 'Press it and the circuit opens and stays open until it is twisted back. It belongs where the person on the machine can reach it without looking.' },
  params: [{ key: 'pressed', label: 'Pressed', type: 'bool', default: false, group: 'Control' }],
  solids: (p) => [
    { kind: 'box', mat: { color: '#E9B81E', rough: 0.5, density: 1.3 }, size: [72, 52, 72], at: [0, 26, 0], bevel: 5 },
    { kind: 'cyl', mat: BLACK, r: 15, h: 14, at: [0, 57, 0], seg: 28 },
    { kind: 'cyl', mat: { color: '#D01F24', rough: 0.35, clearcoat: 0.4, density: 1.3 }, r: 20, h: 14, at: [0, bool(p, 'pressed', false) ? 65 : 71, 0], seg: 36, chamfer: 4 },
  ],
  ports: () => [
    { id: 'a', label: 'Contact in', kind: 'electrical', pos: [-8, 20, -36], dir: [0, 0, -1], role: 'passive', imax: 6 },
    { id: 'b', label: 'Contact out', kind: 'electrical', pos: [8, 20, -36], dir: [0, 0, -1], role: 'passive', imax: 6 },
  ],
  electrical: { devices: (p) => [{ type: 'switch', a: 'a', b: 'b', closed: !bool(p, 'pressed', false), ron: 0.02, roff: 1e9 }] },
  mass: () => 160,
}

registerParts([actuator, drive, joint, hexFrame, foot, seat, rim, wheelbase, pedals, controller, psu, estop])
