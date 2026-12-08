import type { DeviceModel, MatRef, Params, PartDef, Port, Solid, Vec3 } from '../kernel/types'
import { registerParts } from '../kernel/registry'
import { bool, num, str } from './_helpers'
import { REGION_PARAM, load, mainsPorts, regionStandard, screen, volts } from './setup'

/**
 * Industrial automation: the control panel, the machine it runs, and what
 * keeps people out of it.
 *
 * PLCs and their I/O, an HMI, contactors and motor protection, relays, the
 * 22 mm buttons and lights on the door, the terminals and duct inside and
 * the enclosure round it all; then motors, gearboxes, couplings, pneumatics
 * and the sensors that tell a machine where things are. Sizes and ratings
 * are those of the common class of product (an S7-1200 class PLC, a 45 mm
 * contactor, an ISO 15552 cylinder), drawn plainly with no maker's marks.
 *
 * Orientation follows what the catalogue already does:
 *
 *   Panel parts (anything on a DIN rail, and wiring duct) stand as the
 *   breaker and the 24 V supply do: back on z = 0, front toward +z, centred
 *   in x and y, so a whole back panel is laid out at one rotation. The clip
 *   mates with the rail as type 'rail', key 'din35'. A din-rail lies flat,
 *   so it has to be turned [90, 0, 0] to stand on the same panel.
 *
 *   Wall-hung boxes (the VFD, the isolator) sit on y = 0 with their back on
 *   z = 0, as the servo drive and the spindle inverter do.
 *
 *   Door parts (the HMI, 22 mm buttons, cable glands) are drawn as the
 *   arcade button is: the panel's outer face is y = 0, the front faces +y,
 *   and what is behind the panel hangs below it.
 *
 *   Everything else sits on y = 0, centred in x and z.
 *
 * There is no air in the simulation. Pneumatic ports are threads keyed by
 * their size (m5, g1/8, g1/4 ...), and the figures that matter, force at
 * 6 bar, air per stroke and flow, are readouts.
 */

/* ================================================================== */
/* Shared                                                              */
/* ================================================================== */

type Role = NonNullable<Port['role']>

const UP: Vec3 = [0, 1, 0]
const DOWN: Vec3 = [0, -1, 0]
const FRONT: Vec3 = [0, 0, 1]
const BACK: Vec3 = [0, 0, -1]
const LEFT: Vec3 = [-1, 0, 0]
const RIGHT: Vec3 = [1, 0, 0]

const GREY: MatRef = { color: '#D7D9DB', rough: 0.55, density: 1.4, name: 'Switchgear grey' }
const PALE: MatRef = { color: '#B8BCC1', rough: 0.5, density: 1.4, name: 'Light grey moulding' }
const ANTHRACITE: MatRef = { color: '#2C3036', rough: 0.6, density: 1.3, name: 'Anthracite moulding' }
const BLACK: MatRef = { color: '#16181B', rough: 0.55, density: 1.3, name: 'Moulded black' }
const HOLE: MatRef = { color: '#08090B', rough: 0.95, density: 0.01, name: 'Recess' }
const LABEL: MatRef = { color: '#F2F2EE', rough: 0.7, density: 0.01, name: 'Label' }
const TERM_GREY: MatRef = { color: '#A3A7AB', rough: 0.55, density: 1.2, name: 'Polyamide terminal, grey' }
const TERM_PE: MatRef = { color: '#3FA34D', rough: 0.55, density: 1.2, name: 'Earth terminal, green-yellow' }
const PE_STRIPE: MatRef = { color: '#E8CF1E', rough: 0.55, density: 0.01 }
const YELLOW: MatRef = { color: '#E8B517', rough: 0.5, density: 1.3, name: 'Safety yellow' }
const CAST: MatRef = { color: '#AEB4BB', metal: 0.8, rough: 0.45, density: 2.7, name: 'Cast aluminium' }
const ANODISED: MatRef = { color: '#C5CAD0', metal: 0.9, rough: 0.32, density: 2.7, name: 'Clear anodised aluminium' }
const CHROME: MatRef = { color: '#D5D9DE', metal: 1, rough: 0.12, density: 7.85, name: 'Hard chrome' }
const PAINTED: MatRef = { color: '#D3D4CE', metal: 0.15, rough: 0.5, density: 7.85, name: 'Powder-coated steel, RAL 7035' }
const MOTOR: MatRef = { color: '#56626E', metal: 0.35, rough: 0.5, density: 2.7, name: 'Painted aluminium frame' }
const GEAR_BLUE: MatRef = { color: '#2F4F7F', metal: 0.35, rough: 0.5, density: 2.7, name: 'Painted aluminium, RAL 5010' }
const IRON: MatRef = { color: '#5E636B', metal: 0.85, rough: 0.45, density: 7.3, name: 'Sintered iron' }
const SPIDER: MatRef = { color: '#D8A814', rough: 0.75, density: 1.2, name: 'Elastomer spider' }
const PBT: MatRef = { color: '#4A5A78', rough: 0.5, density: 1.3, name: 'PBT sensing face' }
const TANK_RED: MatRef = { color: '#B3261E', metal: 0.3, rough: 0.45, density: 7.85, name: 'Painted steel receiver' }

function term(id: string, label: string, pos: Vec3, dir: Vec3, role: Role = 'passive', imax = 10): Port {
  return { id, label, kind: 'electrical', pos, dir, role, imax }
}

function face(id: string, label: string, pos: Vec3, dir: Vec3, key?: string): Port {
  return { id, label, kind: 'mechanical', pos, dir, mate: key ? { type: 'face', key } : { type: 'face' } }
}

function mech(type: 'hole' | 'thread' | 'stud', id: string, label: string, pos: Vec3, dir: Vec3, size: number, groupId?: string): Port {
  const out: Port = { id, label, kind: 'mechanical', pos, dir, mate: { type, size } }
  if (groupId) out.groupId = groupId
  return out
}

/** The clip on the back of anything that goes on 35 mm top-hat rail. */
const DIN_CLIP: Port = {
  id: 'rail', label: 'DIN clip', kind: 'mechanical', pos: [0, 0, 0], dir: BACK,
  mate: { type: 'rail', size: 35, key: 'din35' },
}

const res = (a: string, b: string, r: number): DeviceModel => ({ type: 'resistor', a, b, r })
const sw = (a: string, b: string, closed: boolean, ron = 0.005): DeviceModel => ({ type: 'switch', a, b, closed, ron, roff: 1e9 })
const short = (a: string, b: string): DeviceModel => ({ type: 'short', a, b })

/** `n` positions spread evenly across `width`, centred on zero. */
function across(n: number, width: number): number[] {
  if (n <= 1) return [0]
  return Array.from({ length: n }, (_, i) => -width / 2 + (i * width) / (n - 1))
}

function pick<T>(table: Record<string, T>, p: Params, key: string, fallback: string): T {
  return table[str(p, key, fallback)] ?? table[fallback]
}

const opts = (values: string[], label: (v: string) => string) => values.map((value) => ({ value, label: label(value) }))

/** A screw head seen from the front of a panel part. */
const screw = (x: number, y: number, z: number, r = 2.4): Solid => ({
  kind: 'cyl', mat: 'steel-zinc', r, h: 1.2, at: [x, y, z], rot: [90, 0, 0], seg: 12, noCollide: true,
})

/** A status LED on a front face. */
const led = (at: Vec3, on: boolean, color = '#35E08A'): Solid => ({
  kind: 'box', mat: { color: '#1A1D21', emissive: color, emissiveIntensity: on ? 1.3 : 0.04, rough: 0.3, density: 0.01 },
  size: [2.4, 1.6, 0.8], at, noCollide: true,
})

/** Corner-to-corner radius of a hex across `af` flats. */
const hexR = (af: number): number => af / Math.sqrt(3)

/* Coils ------------------------------------------------------------- */

const COILS = [
  { value: '24dc', label: '24 V DC' },
  { value: '24ac', label: '24 V AC' },
  { value: '110ac', label: '110 V AC' },
  { value: '230ac', label: '230 V AC' },
]
const coilV = (p: Params): number => parseInt(str(p, 'coil', '24dc'), 10) || 24
const coilDc = (p: Params): boolean => str(p, 'coil', '24dc').endsWith('dc')
const coilText = (p: Params): string => `${coilV(p)} V ${coilDc(p) ? 'DC' : 'AC'}`
/** A coil as the resistance that draws its holding power at its rated voltage. */
const coilOhms = (p: Params, watts: number): number => (coilV(p) * coilV(p)) / watts

/* Air --------------------------------------------------------------- */

const AIR: Record<string, { label: string; d: number }> = {
  m5: { label: 'M5', d: 5 },
  'g1/8': { label: 'G1/8', d: 9.73 },
  'g1/4': { label: 'G1/4', d: 13.16 },
  'g3/8': { label: 'G3/8', d: 16.66 },
  'g1/2': { label: 'G1/2', d: 20.96 },
}

function airPort(id: string, label: string, pos: Vec3, dir: Vec3, thread: string): Port {
  const t = AIR[thread] ?? AIR['g1/4']
  return { id, label: `${label}, ${t.label}`, kind: 'mechanical', pos, dir, mate: { type: 'thread', size: t.d, key: thread } }
}

/** Theoretical force at 6 bar gauge, newtons. */
const force6 = (bore: number, rod = 0): number => 0.6 * (Math.PI / 4) * (bore * bore - rod * rod)

/** Free air one out-and-back stroke uses at 6 bar, litres. */
const airPerCycle = (bore: number, rod: number, stroke: number): number =>
  ((Math.PI / 4) * (2 * bore * bore - rod * rod) * stroke * ((6 + 1.013) / 1.013)) / 1e6

/* ================================================================== */
/* PLC                                                                 */
/* ================================================================== */

interface Cpu { label: string; w: number; di: number; dq: number; ai: number; aq: number; watts: number; mem: number; sm: number; pn: number; price: number; mass: number }

/** S7-1200 class CPUs, DC/DC/DC: 24 V supply, 24 V inputs, transistor outputs. */
const CPUS: Record<string, Cpu> = {
  '1211': { label: '6 DI / 4 DQ / 2 AI, 1211C class', w: 90, di: 6, dq: 4, ai: 2, aq: 0, watts: 8, mem: 50, sm: 0, pn: 1, price: 300, mass: 370 },
  '1212': { label: '8 DI / 6 DQ / 2 AI, 1212C class', w: 90, di: 8, dq: 6, ai: 2, aq: 0, watts: 9, mem: 75, sm: 2, pn: 1, price: 390, mass: 385 },
  '1214': { label: '14 DI / 10 DQ / 2 AI, 1214C class', w: 110, di: 14, dq: 10, ai: 2, aq: 0, watts: 12, mem: 100, sm: 8, pn: 1, price: 520, mass: 415 },
  '1215': { label: '14 DI / 10 DQ / 2 AI / 2 AQ, 1215C class', w: 130, di: 14, dq: 10, ai: 2, aq: 2, watts: 12, mem: 125, sm: 8, pn: 2, price: 690, mass: 550 },
}
const PLC_H = 100
const PLC_D = 75

/** Byte.bit addresses: I0.0 to I0.7, then I1.0. */
const addr = (prefix: string, start: number, i: number): string => `${prefix}${start + Math.floor(i / 8)}.${i % 8}`

/** Outputs switched on from a force table, typed as "Q0.0 Q0.3". */
function forcedOn(p: Params): Set<string> {
  return new Set(str(p, 'forced', '').toUpperCase().match(/Q\d+\.[0-7]/g) ?? [])
}

const FORCE_PARAM = {
  key: 'forced', label: 'Outputs forced on', type: 'text' as const, default: '', group: 'Control',
  help: 'As in a force table, e.g. Q0.0 Q0.3. There is no program here, so this is what drives the outputs.',
}

function plcTop(c: Cpu): [string, string, Role][] {
  const out: [string, string, Role][] = [['L+', 'L+, 24 V supply', 'power'], ['M', 'M, supply 0 V', 'gnd'], ['1M', '1M, input common', 'passive']]
  for (let i = 0; i < c.di; i++) out.push([addr('I', 0, i), `Input ${addr('I', 0, i)}`, 'io'])
  if (c.ai) {
    out.push(['2M', '2M, analog reference', 'passive'])
    for (let i = 0; i < c.ai; i++) out.push([`AI${i}`, `Analog input ${i}, 0 to 10 V`, 'analog'])
  }
  return out
}

function plcBottom(c: Cpu): [string, string, Role][] {
  const out: [string, string, Role][] = [['3L+', '3L+, output supply', 'power'], ['3M', '3M, output 0 V', 'gnd']]
  for (let i = 0; i < c.dq; i++) out.push([addr('Q', 0, i), `Output ${addr('Q', 0, i)}, 0.5 A`, 'io'])
  for (let i = 0; i < c.aq; i++) out.push([`AQ${i}`, `Analog output ${i}, 0 to 20 mA`, 'analog'])
  return out
}

const plc: PartDef = {
  id: 'plc-compact',
  name: 'Compact PLC',
  category: 'module',
  blurb: '24 V DC CPU with on-board I/O and Ethernet, S7-1200 class',
  tags: [
    'plc', 'programmable logic controller', 'compact plc', 'controller', 'micro plc', 's7-1200', 'siemens', 'cpu 1214c', '1214c',
    'tia portal', 'ladder logic', 'allen-bradley', 'micro800', 'mitsubishi', 'fx5u', 'omron', 'automation', 'industrial controller', 'profinet',
  ],
  doc: {
    price: 520,
    description:
      'A compact PLC on 35 mm rail: 24 V DC supply, 24 V inputs, 0.5 A transistor outputs and an Ethernet port for programming and the HMI. There is no program here, so the outputs follow the force table.',
  },
  params: [
    { key: 'model', label: 'CPU', type: 'enum', default: '1214', group: 'PLC', options: Object.entries(CPUS).map(([value, c]) => ({ value, label: c.label })) },
    FORCE_PARAM,
  ],
  solids: (p) => {
    const c = pick(CPUS, p, 'model', '1214')
    const q = forcedOn(p)
    const w = c.w
    const out: Solid[] = [
      { kind: 'box', mat: ANTHRACITE, size: [w, PLC_H, 68], at: [0, 0, 34], bevel: 1.5 },
      // Hinged covers over the terminals, and the status panel between them.
      { kind: 'box', mat: PALE, size: [w - 4, 24, 7], at: [0, 36, PLC_D - 3.5], bevel: 1 },
      { kind: 'box', mat: PALE, size: [w - 4, 24, 7], at: [0, -36, PLC_D - 3.5], bevel: 1 },
      { kind: 'box', mat: ANTHRACITE, size: [w - 4, 44, 5], at: [0, 0, 70.5], bevel: 1 },
      // Ethernet socket, under the bottom edge.
      { kind: 'box', mat: HOLE, size: [16, 1.2, 14], at: [w / 2 - 18, -PLC_H / 2 + 0.4, 40], noCollide: true },
    ]
    ;[8, 2, -4].forEach((y, i) => out.push(led([-w / 2 + 9, y, 73.4], i === 0, i === 2 ? '#FF5A3A' : '#35E08A')))
    for (let i = 0; i < c.di; i++) out.push(led([-w / 2 + 20 + (i % 8) * 5, 14 - Math.floor(i / 8) * 4, 73.4], false))
    for (let i = 0; i < c.dq; i++) out.push(led([-w / 2 + 20 + (i % 8) * 5, -10 - Math.floor(i / 8) * 4, 73.4], q.has(addr('Q', 0, i))))
    for (const x of across(plcTop(c).length, w - 10)) out.push(screw(x, 40, PLC_D + 0.3, 1.6))
    for (const x of across(plcBottom(c).length, w - 10)) out.push(screw(x, -40, PLC_D + 0.3, 1.6))
    return out
  },
  ports: (p) => {
    const c = pick(CPUS, p, 'model', '1214')
    const top = plcTop(c)
    const bottom = plcBottom(c)
    const xt = across(top.length, c.w - 10)
    const xb = across(bottom.length, c.w - 10)
    const out: Port[] = [
      ...top.map(([id, label, role], i) => term(id, label, [xt[i], PLC_H / 2, 66], UP, role, role === 'power' || role === 'gnd' ? 3 : 0.1)),
      ...bottom.map(([id, label, role], i) => term(id, label, [xb[i], -PLC_H / 2, 66], DOWN, role, role === 'io' ? 0.5 : role === 'analog' ? 0.1 : 5)),
      term('x1', 'PROFINET port X1', [c.w / 2 - 18, -PLC_H / 2, 40], DOWN, 'io', 0.5),
      DIN_CLIP,
    ]
    if (c.pn > 1) out.push(term('x2', 'PROFINET port X2', [c.w / 2 - 36, -PLC_H / 2, 40], DOWN, 'io', 0.5))
    if (c.sm) out.push(face('bus', 'Expansion bus, right side', [c.w / 2, 0, 40], RIGHT, 's7-bus'))
    return out
  },
  electrical: {
    devices: (p) => {
      const c = pick(CPUS, p, 'model', '1214')
      const q = forcedOn(p)
      const d: DeviceModel[] = [res('L+', 'M', 576 / c.watts), res('3L+', '3M', 1e4), res('x1', 'M', 1e6)]
      if (c.pn > 1) d.push(res('x2', 'M', 1e6))
      // A 24 V input draws about 4 mA.
      for (let i = 0; i < c.di; i++) d.push(res(addr('I', 0, i), '1M', 6000))
      for (let i = 0; i < c.ai; i++) d.push(res(`AI${i}`, '2M', 1e5))
      for (let i = 0; i < c.dq; i++) d.push(sw('3L+', addr('Q', 0, i), q.has(addr('Q', 0, i)), 0.6))
      for (let i = 0; i < c.aq; i++) d.push(res(`AQ${i}`, '2M', 1e5))
      return d
    },
    limits: { vmax: 28.8, imax: 4 },
  },
  mass: (p) => pick(CPUS, p, 'model', '1214').mass,
  price: (p) => pick(CPUS, p, 'model', '1214').price,
  readouts: (p) => {
    const c = pick(CPUS, p, 'model', '1214')
    const q = [...forcedOn(p)]
    return [
      { label: 'I/O', value: `${c.di} DI 24 V, ${c.dq} DQ 0.5 A, ${c.ai} AI 0-10 V${c.aq ? `, ${c.aq} AQ 0-20 mA` : ''}` },
      { label: 'Supply', value: `24 V DC, about ${c.watts} W` },
      { label: 'Work memory', value: `${c.mem} KB` },
      { label: 'Expansion', value: c.sm ? `Up to ${c.sm} signal modules on the right` : 'A signal board only, no modules' },
      { label: 'Network', value: c.pn > 1 ? 'PROFINET, two ports' : 'PROFINET, one port' },
      { label: 'Width on the rail', value: `${c.w} mm` },
      { label: 'Forced on', value: q.length ? q.join(', ') : 'Nothing' },
    ]
  },
}

/* ------------------------------------------------------------------ */

interface Sm { label: string; w: number; di: number; dq: number; relay: boolean; ai: number; watts: number; price: number; mass: number }

const SMS: Record<string, Sm> = {
  di16: { label: '16 DI, 24 V DC', w: 45, di: 16, dq: 0, relay: false, ai: 0, watts: 1, price: 230, mass: 210 },
  dq16: { label: '16 DQ, 24 V DC transistor', w: 45, di: 0, dq: 16, relay: false, ai: 0, watts: 1.5, price: 270, mass: 220 },
  dq8r: { label: '8 DQ, relay', w: 45, di: 0, dq: 8, relay: true, ai: 0, watts: 4.5, price: 240, mass: 190 },
  di16dq16: { label: '16 DI / 16 DQ, 24 V DC', w: 70, di: 16, dq: 16, relay: false, ai: 0, watts: 2.5, price: 420, mass: 310 },
  ai4: { label: '4 AI, ±10 V or 0-20 mA', w: 45, di: 0, dq: 0, relay: false, ai: 4, watts: 1.5, price: 380, mass: 180 },
}

/** Terminals, top row then bottom row. The first module after the CPU is addressed from byte 8. */
function smRows(m: Sm): { top: [string, string, Role][]; bottom: [string, string, Role][] } {
  const top: [string, string, Role][] = []
  const bottom: [string, string, Role][] = []
  const supply: [string, string, Role][] = [['L+', 'L+, 24 V supply', 'power'], ['M', 'M, supply 0 V', 'gnd']]
  if (m.di && !m.dq) {
    top.push(['1M', '1M, common for I8', 'passive'])
    bottom.push(['2M', '2M, common for I9', 'passive'])
    for (let i = 0; i < m.di; i++) (i < 8 ? top : bottom).push([addr('I', 8, i), `Input ${addr('I', 8, i)}`, 'io'])
  } else if (m.di && m.dq) {
    top.push(['1M', '1M, input common', 'passive'])
    for (let i = 0; i < m.di; i++) top.push([addr('I', 8, i), `Input ${addr('I', 8, i)}`, 'io'])
    bottom.push(...supply)
    for (let i = 0; i < m.dq; i++) bottom.push([addr('Q', 8, i), `Output ${addr('Q', 8, i)}, 0.5 A`, 'io'])
  } else if (m.relay) {
    top.push(...supply, ['1L', '1L, common for Q8.0 to Q8.3', 'passive'])
    bottom.push(['2L', '2L, common for Q8.4 to Q8.7', 'passive'])
    for (let i = 0; i < m.dq; i++) (i < 4 ? top : bottom).push([addr('Q', 8, i), `Relay output ${addr('Q', 8, i)}, 2 A`, 'io'])
  } else if (m.dq) {
    top.push(...supply)
    for (let i = 0; i < m.dq; i++) (i < 8 ? top : bottom).push([addr('Q', 8, i), `Output ${addr('Q', 8, i)}, 0.5 A`, 'io'])
  } else {
    top.push(...supply, ['AM', 'Analog reference', 'passive'])
    for (let i = 0; i < m.ai; i++) (i < 2 ? top : bottom).push([`AI${i}`, `Analog input ${i}`, 'analog'])
  }
  return { top, bottom }
}

const ioModule: PartDef = {
  id: 'plc-io-module',
  name: 'PLC I/O module',
  category: 'module',
  blurb: 'Signal module that clips on the right of the CPU',
  tags: [
    'io module', 'plc io module', 'signal module', 'expansion module', 'plc', 'plc expansion', 'i/o', 'digital input', 'digital output',
    'analog input', 'sm 1221', 'sm 1222', 'sm 1223', 'sm 1231', 's7-1200', 'remote io', 'input module', 'output module',
  ],
  doc: {
    price: 270,
    description:
      'More inputs or outputs for the compact PLC. It plugs into the bus on the right of the CPU, or of the module before it, and its addresses start at byte 8.',
  },
  params: [
    { key: 'type', label: 'Module', type: 'enum', default: 'di16', group: 'Module', options: Object.entries(SMS).map(([value, m]) => ({ value, label: m.label })) },
    FORCE_PARAM,
  ],
  solids: (p) => {
    const m = pick(SMS, p, 'type', 'di16')
    const q = forcedOn(p)
    const { top, bottom } = smRows(m)
    const out: Solid[] = [
      { kind: 'box', mat: ANTHRACITE, size: [m.w, PLC_H, 68], at: [0, 0, 34], bevel: 1.5 },
      { kind: 'box', mat: PALE, size: [m.w - 4, 24, 7], at: [0, 36, PLC_D - 3.5], bevel: 1 },
      { kind: 'box', mat: PALE, size: [m.w - 4, 24, 7], at: [0, -36, PLC_D - 3.5], bevel: 1 },
      { kind: 'box', mat: ANTHRACITE, size: [m.w - 4, 44, 5], at: [0, 0, 70.5], bevel: 1 },
      led([-m.w / 2 + 6, 16, 73.4], true),
    ]
    const n = Math.max(m.di, m.dq, m.ai)
    for (let i = 0; i < n; i++) {
      const lit = m.dq ? q.has(addr('Q', 8, i)) : false
      out.push(led([-m.w / 2 + 12 + (i % 8) * 4.2, 8 - Math.floor(i / 8) * 4 - (i >= 16 ? 4 : 0), 73.4], lit))
    }
    for (const x of across(top.length, m.w - 8)) out.push(screw(x, 40, PLC_D + 0.3, 1.5))
    for (const x of across(bottom.length, m.w - 8)) out.push(screw(x, -40, PLC_D + 0.3, 1.5))
    return out
  },
  ports: (p) => {
    const m = pick(SMS, p, 'type', 'di16')
    const { top, bottom } = smRows(m)
    const xt = across(top.length, m.w - 8)
    const xb = across(bottom.length, m.w - 8)
    return [
      ...top.map(([id, label, role], i) => term(id, label, [xt[i], PLC_H / 2, 66], UP, role, role === 'io' ? (m.relay ? 2 : 0.5) : 3)),
      ...bottom.map(([id, label, role], i) => term(id, label, [xb[i], -PLC_H / 2, 66], DOWN, role, role === 'io' ? (m.relay ? 2 : 0.5) : 3)),
      face('bus-in', 'Bus, left side', [-m.w / 2, 0, 40], LEFT, 's7-bus'),
      face('bus', 'Bus, right side', [m.w / 2, 0, 40], RIGHT, 's7-bus'),
      DIN_CLIP,
    ]
  },
  electrical: {
    devices: (p) => {
      const m = pick(SMS, p, 'type', 'di16')
      const q = forcedOn(p)
      const d: DeviceModel[] = []
      const hasSupply = m.dq > 0 || m.ai > 0
      if (hasSupply) d.push(res('L+', 'M', 576 / m.watts))
      for (let i = 0; i < m.di; i++) d.push(res(addr('I', 8, i), m.dq || i < 8 ? '1M' : '2M', 6000))
      for (let i = 0; i < m.dq; i++) {
        const id = addr('Q', 8, i)
        if (m.relay) d.push(sw(i < 4 ? '1L' : '2L', id, q.has(id), 0.05))
        else d.push(sw('L+', id, q.has(id), 0.6))
      }
      for (let i = 0; i < m.ai; i++) d.push(res(`AI${i}`, 'AM', 1e6))
      return d
    },
    limits: { vmax: 250 },
  },
  mass: (p) => pick(SMS, p, 'type', 'di16').mass,
  price: (p) => pick(SMS, p, 'type', 'di16').price,
  readouts: (p) => {
    const m = pick(SMS, p, 'type', 'di16')
    const range = m.di ? `I8.0 to ${addr('I', 8, m.di - 1)}` : ''
    const qrange = m.dq ? `Q8.0 to ${addr('Q', 8, m.dq - 1)}` : ''
    return [
      { label: 'Channels', value: m.label },
      { label: 'Addresses', value: [range, qrange].filter(Boolean).join(', ') || 'IW96 to IW102' },
      { label: 'Outputs', value: m.relay ? '2 A relays, 30 V DC or 250 V AC' : m.dq ? '0.5 A transistor, sourcing' : 'None' },
      { label: 'Width on the rail', value: `${m.w} mm` },
    ]
  },
}

/* ================================================================== */
/* HMI                                                                 */
/* ================================================================== */

interface Hmi { inch: string; fw: number; fh: number; cw: number; ch: number; sw: number; sh: number; res: string; watts: number; price: number; mass: number }

const HMIS: Record<string, Hmi> = {
  '4': { inch: '4.3', fw: 140, fh: 116, cw: 123, ch: 99, sw: 95, sh: 54, res: '480 × 272', watts: 3, price: 380, mass: 360 },
  '7': { inch: '7', fw: 214, fh: 158, cw: 197, ch: 141, sw: 154, sh: 86, res: '800 × 480', watts: 5.5, price: 560, mass: 1050 },
  '9': { inch: '9', fw: 267, fh: 182, cw: 251, ch: 166, sw: 196, sh: 118, res: '800 × 480', watts: 5.5, price: 780, mass: 1300 },
  '12': { inch: '12', fw: 330, fh: 245, cw: 310, ch: 221, sw: 261, sh: 163, res: '1280 × 800', watts: 12, price: 1100, mass: 2000 },
}
const HMI_BEZEL = 6
const HMI_DEPTH = 33

const hmi: PartDef = {
  id: 'hmi-panel',
  name: 'HMI touch panel',
  category: 'display',
  blurb: 'Touchscreen operator panel for a cabinet door',
  tags: [
    'hmi', 'touch panel', 'human machine interface', 'operator panel', 'touchscreen', 'operator terminal', 'ktp700', 'simatic hmi',
    'weintek', 'panelview', 'scada', 'display', 'panel pc', 'screen',
  ],
  doc: {
    price: 560,
    description:
      'An operator panel that mounts through a rectangular cut-out in a door and is held by clamps from behind. It runs on 24 V DC and talks to the PLC over Ethernet. Sealed to IP65 at the front only.',
  },
  params: [
    { key: 'size', label: 'Screen', type: 'enum', default: '7', group: 'Panel', options: Object.entries(HMIS).map(([value, h]) => ({ value, label: `${h.inch} inch` })) },
    { key: 'on', label: 'Screen on', type: 'bool', default: true, group: 'Control' },
  ],
  solids: (p) => {
    const h = pick(HMIS, p, 'size', '7')
    const out: Solid[] = [
      // The bezel sits on the door; the face is up.
      { kind: 'box', mat: ANTHRACITE, size: [h.fw, HMI_BEZEL, h.fh], at: [0, HMI_BEZEL / 2, 0], bevel: 2 },
      { kind: 'box', mat: screen(bool(p, 'on', true)), size: [h.sw, 0.4, h.sh], at: [0, HMI_BEZEL + 0.1, -(h.fh - h.sh) * 0.08], noCollide: true },
      // The body behind the door, a millimetre inside the cut-out.
      { kind: 'box', mat: BLACK, size: [h.cw - 2, HMI_DEPTH, h.ch - 2], at: [0, -HMI_DEPTH / 2, 0], bevel: 1.5 },
      { kind: 'box', mat: HOLE, size: [16, 1, 14], at: [-h.cw / 2 + 25, -HMI_DEPTH - 0.2, -h.ch / 4], noCollide: true },
      { kind: 'box', mat: { color: '#2F9E5B', rough: 0.5, density: 0.01 }, size: [14, 1, 8], at: [h.cw / 2 - 16, -HMI_DEPTH - 0.2, -h.ch / 4], noCollide: true },
    ]
    // Clamps that pull the bezel against the door.
    for (const s of [-1, 1]) {
      out.push({ kind: 'box', mat: 'steel-zinc', size: [10, 6, 4], at: [s * (h.cw / 2 - 6), -4, h.ch / 2 - 6], noCollide: true })
      out.push({ kind: 'box', mat: 'steel-zinc', size: [10, 6, 4], at: [s * (h.cw / 2 - 6), -4, -h.ch / 2 + 6], noCollide: true })
    }
    return out
  },
  ports: (p) => {
    const h = pick(HMIS, p, 'size', '7')
    return [
      term('L+', 'L+, 24 V supply', [h.cw / 2 - 20, -HMI_DEPTH, -h.ch / 4], DOWN, 'power', 1),
      term('M', 'M, supply 0 V', [h.cw / 2 - 12, -HMI_DEPTH, -h.ch / 4], DOWN, 'gnd', 1),
      term('x1', 'Ethernet / PROFINET', [-h.cw / 2 + 25, -HMI_DEPTH, -h.ch / 4], DOWN, 'io', 0.5),
      face('panel', `Back of the bezel, cut-out ${h.cw} × ${h.ch} mm`, [0, 0, 0], DOWN),
    ]
  },
  electrical: {
    devices: (p) => {
      const h = pick(HMIS, p, 'size', '7')
      return [res('L+', 'M', 576 / (bool(p, 'on', true) ? h.watts : h.watts * 0.4)), res('x1', 'M', 1e6)]
    },
    limits: { vmax: 28.8 },
  },
  mass: (p) => pick(HMIS, p, 'size', '7').mass,
  price: (p) => pick(HMIS, p, 'size', '7').price,
  readouts: (p) => {
    const h = pick(HMIS, p, 'size', '7')
    return [
      { label: 'Display', value: `${h.inch} inch widescreen, ${h.res}` },
      { label: 'Panel cut-out', value: `${h.cw} × ${h.ch} mm` },
      { label: 'Depth behind the door', value: `${HMI_DEPTH} mm` },
      { label: 'Supply', value: `24 V DC, about ${h.watts} W` },
      { label: 'Protection', value: 'IP65 front, IP20 rear' },
    ]
  },
}

/* ================================================================== */
/* Contactor, overload, motor protection                               */
/* ================================================================== */

interface Contactor { h: number; d: number; kw: number; ac1: number; price: number; mass: number }

/** 45 mm, three-pole, with one NO and one NC auxiliary built in. Rated at AC-3. */
const CONTACTORS: Record<string, Contactor> = {
  '9': { h: 77, d: 86, kw: 4, ac1: 25, price: 42, mass: 330 },
  '12': { h: 77, d: 86, kw: 5.5, ac1: 25, price: 50, mass: 330 },
  '18': { h: 77, d: 86, kw: 7.5, ac1: 32, price: 62, mass: 340 },
  '25': { h: 85, d: 92, kw: 11, ac1: 40, price: 88, mass: 380 },
  '32': { h: 85, d: 92, kw: 15, ac1: 50, price: 112, mass: 380 },
  '38': { h: 85, d: 92, kw: 18.5, ac1: 50, price: 135, mass: 380 },
}
const POLE_X = [-15, 0, 15]

const contactor: PartDef = {
  id: 'contactor',
  name: 'Contactor',
  category: 'electromech',
  blurb: 'Three-pole motor contactor, 45 mm, coil on A1-A2',
  tags: [
    'contactor', 'motor contactor', 'power contactor', 'magnetic contactor', '3 pole contactor', 'motor starter', 'dol starter', 'relay',
    'coil', 'lc1d', 'tesys', 'schneider', '3rt2', 'siemens', 'af09', 'abb', 'ac-3', 'din rail', 'control panel',
  ],
  doc: {
    price: 42,
    description:
      'Switches the three phases to a motor when 24 V or mains is put across its coil, A1 to A2. Rated by the motor current it can make and break all day (AC-3); the auxiliary contacts 13-14 and 21-22 follow the main poles.',
  },
  params: [
    { key: 'rating', label: 'Rating, AC-3', type: 'enum', default: '9', group: 'Contactor', options: Object.entries(CONTACTORS).map(([v, c]) => ({ value: v, label: `${v} A, ${c.kw} kW` })) },
    { key: 'coil', label: 'Coil', type: 'enum', default: '24dc', group: 'Contactor', options: COILS },
    { key: 'energised', label: 'Energised', type: 'bool', default: false, group: 'Control', help: 'Pulls the contacts in. The coil draws its current either way it is drawn.' },
  ],
  solids: (p) => {
    const c = pick(CONTACTORS, p, 'rating', '9')
    const on = bool(p, 'energised', false)
    const base = c.d * 0.6
    const tier = c.h * 0.58
    const out: Solid[] = [
      { kind: 'box', mat: GREY, size: [45, c.h, base], at: [0, 0, base / 2], bevel: 1 },
      { kind: 'box', mat: GREY, size: [45, tier, c.d - base], at: [0, 0, base + (c.d - base) / 2], bevel: 1.5 },
      // The window that shows whether the contacts have pulled in.
      { kind: 'box', mat: on ? { color: '#2FB35A', rough: 0.4, density: 0.01 } : { color: '#30343A', rough: 0.5, density: 0.01 }, size: [12, 5, 0.6], at: [0, -6, c.d + 0.2], noCollide: true },
      { kind: 'box', mat: LABEL, size: [30, 9, 0.4], at: [0, 6, c.d + 0.15], noCollide: true },
    ]
    for (const x of POLE_X) {
      for (const s of [1, -1]) {
        out.push(screw(x, s * (c.h / 2 - 7), base + 0.5, 3))
        out.push({ kind: 'box', mat: HOLE, size: [9, 0.6, 8], at: [x, s * (c.h / 2 - 0.2), base - 7], noCollide: true })
      }
    }
    for (const x of [-15, -5, 5, 15]) for (const s of [1, -1]) out.push(screw(x, s * (tier / 2 - 5), c.d + 0.5))
    return out
  },
  ports: (p) => {
    const c = pick(CONTACTORS, p, 'rating', '9')
    const base = c.d * 0.6
    const y = (c.h * 0.58) / 2
    const pole = (top: string, bottom: string, x: number): Port[] => [
      term(top, `${top}, line in`, [x, c.h / 2, base - 6], UP, 'passive', c.ac1),
      term(bottom, `${bottom}, out to the motor`, [x, -c.h / 2, base - 6], DOWN, 'passive', c.ac1),
    ]
    return [
      ...pole('1L1', '2T1', POLE_X[0]), ...pole('3L2', '4T2', POLE_X[1]), ...pole('5L3', '6T3', POLE_X[2]),
      term('A1', 'A1, coil +', [-15, y, c.d - 4], UP, 'passive', 1),
      term('13', '13, auxiliary NO', [-5, y, c.d - 4], UP, 'passive', 10),
      term('21', '21, auxiliary NC', [5, y, c.d - 4], UP, 'passive', 10),
      term('14', '14, auxiliary NO', [-5, -y, c.d - 4], DOWN, 'passive', 10),
      term('22', '22, auxiliary NC', [5, -y, c.d - 4], DOWN, 'passive', 10),
      term('A2', 'A2, coil −', [15, -y, c.d - 4], DOWN, 'passive', 1),
      DIN_CLIP,
    ]
  },
  electrical: {
    devices: (p) => {
      const on = bool(p, 'energised', false)
      return [
        res('A1', 'A2', coilOhms(p, coilDc(p) ? 5.4 : 7)),
        sw('1L1', '2T1', on, 0.002), sw('3L2', '4T2', on, 0.002), sw('5L3', '6T3', on, 0.002),
        sw('13', '14', on, 0.01), sw('21', '22', !on, 0.01),
      ]
    },
    limits: { vmax: 690, imax: 50 },
  },
  mass: (p) => pick(CONTACTORS, p, 'rating', '9').mass + (coilDc(p) ? 90 : 0),
  price: (p) => pick(CONTACTORS, p, 'rating', '9').price + (coilDc(p) ? 15 : 0),
  readouts: (p) => {
    const a = str(p, 'rating', '9')
    const c = pick(CONTACTORS, p, 'rating', '9')
    const w = coilDc(p) ? 5.4 : 7
    return [
      { label: 'Motors, AC-3', value: `${a} A, ${c.kw} kW at 400 V` },
      { label: 'Resistive, AC-1', value: `${c.ac1} A` },
      { label: 'Coil', value: coilDc(p) ? `${coilText(p)}, ${w} W` : `${coilText(p)}, 70 VA to pull in, ${w} VA held` },
      { label: 'Coil current', value: `${Math.round((w / coilV(p)) * 1000)} mA held` },
      { label: 'Auxiliary', value: '1 NO (13-14) and 1 NC (21-22)' },
      { label: 'State', value: bool(p, 'energised', false) ? 'Pulled in' : 'Open' },
    ]
  },
}

/* ------------------------------------------------------------------ */

const OVERLOAD_RANGES = ['0.63-1', '1-1.6', '1.6-2.5', '2.5-4', '4-6', '5.5-8', '7-10', '9-13', '12-18', '16-24', '23-32', '30-38']

function rangeOf(p: Params, key: string, fallback: string): [number, number] {
  const [lo, hi] = str(p, key, fallback).split('-').map(parseFloat)
  return [lo || 1, hi || 1.6]
}

const overload: PartDef = {
  id: 'overload-relay',
  name: 'Thermal overload relay',
  category: 'electromech',
  blurb: 'Plugs under a contactor and trips on a motor that runs hot',
  tags: [
    'overload relay', 'thermal overload', 'overload', 'thermal relay', 'olr', 'motor protection', 'bimetal', 'motor starter', 'lrd',
    'tesys', '3ru2', 'siemens', 'schneider', 'heater', 'trip class 10',
  ],
  doc: {
    price: 48,
    description:
      'Three bimetal heaters in the motor circuit. Set the dial to the motor nameplate current; a sustained overload bends them far enough to open 95-96, which is wired in series with the contactor coil.',
  },
  params: [
    { key: 'range', label: 'Setting range', type: 'enum', default: '4-6', group: 'Overload', options: opts(OVERLOAD_RANGES, (v) => `${v.replace('-', ' to ')} A`) },
    { key: 'tripped', label: 'Tripped', type: 'bool', default: false, group: 'Control' },
  ],
  solids: (p) => {
    const tripped = bool(p, 'tripped', false)
    const out: Solid[] = [
      { kind: 'box', mat: GREY, size: [45, 62, 60], at: [0, -4, 30], bevel: 1 },
      { kind: 'box', mat: GREY, size: [45, 50, 15], at: [0, -6, 67.5], bevel: 1.5 },
      // Current dial, test and reset buttons, trip flag.
      { kind: 'cyl', mat: { color: '#2E5FA8', rough: 0.45, density: 0.01 }, r: 7, h: 1.5, at: [-10, 4, 75.2], rot: [90, 0, 0], seg: 20, noCollide: true },
      { kind: 'box', mat: { color: '#C8241C', rough: 0.45, density: 0.01 }, size: [6, 5, 1.5], at: [8, 8, 75.2], noCollide: true },
      { kind: 'box', mat: { color: '#2E5FA8', rough: 0.45, density: 0.01 }, size: [8, 8, 1.5], at: [8, -2, 75.2], noCollide: true },
      { kind: 'box', mat: tripped ? { color: '#F09A12', rough: 0.4, density: 0.01 } : { color: '#30343A', rough: 0.5, density: 0.01 }, size: [6, 4, 0.6], at: [-10, -12, 75.2], noCollide: true },
    ]
    // The pins that go up into the contactor's lower terminals.
    for (const x of POLE_X) out.push({ kind: 'cyl', mat: 'copper', r: 2.5, h: 8, at: [x, 31, 46], seg: 10 })
    for (const x of POLE_X) out.push(screw(x, -29, 60.5, 3))
    for (const x of [-15, -5, 5, 15]) out.push(screw(x, -26, 75.5))
    return out
  },
  ports: (p) => {
    const [, hi] = rangeOf(p, 'range', '4-6')
    return [
      ...(['1L1', '3L2', '5L3'] as const).map((id, i) => term(id, `${id}, pin into the contactor`, [POLE_X[i], 35, 46], UP, 'passive', hi * 1.2)),
      ...(['2T1', '4T2', '6T3'] as const).map((id, i) => term(id, `${id}, out to the motor`, [POLE_X[i], -35, 46], DOWN, 'passive', hi * 1.2)),
      term('95', '95, trip contact NC', [-15, 19, 71], UP, 'passive', 3),
      term('97', '97, signal contact NO', [5, 19, 71], UP, 'passive', 3),
      term('96', '96, trip contact NC', [-15, -31, 71], DOWN, 'passive', 3),
      term('98', '98, signal contact NO', [5, -31, 71], DOWN, 'passive', 3),
    ]
  },
  electrical: {
    devices: (p) => {
      const [, hi] = rangeOf(p, 'range', '4-6')
      const tripped = bool(p, 'tripped', false)
      // About 2 W in each heater at the top of its range.
      const r = 2 / (hi * hi)
      return [res('1L1', '2T1', r), res('3L2', '4T2', r), res('5L3', '6T3', r), sw('95', '96', !tripped, 0.02), sw('97', '98', tripped, 0.02)]
    },
    limits: { vmax: 690 },
  },
  mass: () => 150,
  price: (p) => (rangeOf(p, 'range', '4-6')[1] <= 18 ? 48 : 58),
  readouts: (p) => {
    const [lo, hi] = rangeOf(p, 'range', '4-6')
    return [
      { label: 'Setting', value: `${lo} to ${hi} A: the motor nameplate current` },
      { label: 'Trip class', value: '10A: at 7.2 times the setting it trips in 2 to 10 s' },
      { label: 'Contacts', value: '95-96 NC opens the coil circuit, 97-98 NO signals' },
      { label: 'Mounting', value: 'Plugs straight under a 45 mm contactor' },
      { label: 'State', value: bool(p, 'tripped', false) ? 'Tripped, reset to run' : 'Healthy' },
    ]
  },
}

/* ------------------------------------------------------------------ */

const MPCB_RANGES: Record<string, { kw: string; icu: number }> = {
  '0.63-1': { kw: '0.25', icu: 100 },
  '1-1.6': { kw: '0.37 to 0.55', icu: 100 },
  '1.6-2.5': { kw: '0.75', icu: 100 },
  '2.5-4': { kw: '1.1 to 1.5', icu: 100 },
  '4-6.3': { kw: '2.2', icu: 100 },
  '6-10': { kw: '3 to 4', icu: 100 },
  '9-14': { kw: '5.5', icu: 15 },
  '13-18': { kw: '7.5', icu: 15 },
  '17-23': { kw: '9 to 11', icu: 15 },
  '20-25': { kw: '11', icu: 15 },
  '24-32': { kw: '15', icu: 10 },
}

const mpcb: PartDef = {
  id: 'mpcb',
  name: 'Motor protection circuit breaker',
  category: 'electromech',
  blurb: 'Isolates, protects and starts a small motor, 45 mm',
  tags: [
    'mpcb', 'motor protection circuit breaker', 'motor circuit breaker', 'motor starter', 'manual motor starter', 'motor protector', 'msp',
    'circuit breaker', 'breaker', 'gv2', 'gv2me', 'tesys', '3rv2', 'pkzm0', 'ms116', 'overload', 'din rail',
  ],
  doc: {
    price: 85,
    description:
      'A three-pole breaker with an adjustable thermal trip set to the motor current and a magnetic trip at about 13 times the top of its range. On its own it is a manual motor starter; with a contactor under it, it is the protection for a DOL starter.',
  },
  params: [
    { key: 'range', label: 'Setting range', type: 'enum', default: '4-6.3', group: 'Breaker', options: opts(Object.keys(MPCB_RANGES), (v) => `${v.replace('-', ' to ')} A`) },
    { key: 'on', label: 'On', type: 'bool', default: true, group: 'Control' },
  ],
  solids: (p) => {
    const on = bool(p, 'on', true)
    const out: Solid[] = [
      { kind: 'box', mat: GREY, size: [45, 90, 50], at: [0, 0, 25], bevel: 1 },
      { kind: 'box', mat: GREY, size: [45, 56, 22], at: [0, 0, 61], bevel: 1.5 },
      // Rotary handle: I is up, O is across.
      { kind: 'cyl', mat: BLACK, r: 12, h: 8, at: [0, 4, 76], rot: [90, 0, 0], seg: 28, chamfer: 1 },
      { kind: 'box', mat: LABEL, size: [3, 16, 0.8], at: [0, 4, 80.3], rot: [0, 0, on ? 0 : 90], noCollide: true },
      { kind: 'cyl', mat: { color: '#2E5FA8', rough: 0.45, density: 0.01 }, r: 5, h: 1, at: [12, -20, 72.4], rot: [90, 0, 0], seg: 16, noCollide: true },
    ]
    for (const x of POLE_X) for (const s of [1, -1]) out.push(screw(x, s * 39, 50.5, 3))
    return out
  },
  ports: (p) => {
    const [, hi] = rangeOf(p, 'range', '4-6.3')
    return [
      ...(['1L1', '3L2', '5L3'] as const).map((id, i) => term(id, `${id}, line in`, [POLE_X[i], 45, 38], UP, 'passive', hi * 1.2)),
      ...(['2T1', '4T2', '6T3'] as const).map((id, i) => term(id, `${id}, out to the motor`, [POLE_X[i], -45, 38], DOWN, 'passive', hi * 1.2)),
      DIN_CLIP,
    ]
  },
  electrical: {
    devices: (p) => {
      const [, hi] = rangeOf(p, 'range', '4-6.3')
      const on = bool(p, 'on', true)
      const ron = 1.5 / (hi * hi) + 0.002
      return [sw('1L1', '2T1', on, ron), sw('3L2', '4T2', on, ron), sw('5L3', '6T3', on, ron)]
    },
    limits: { vmax: 690 },
  },
  mass: () => 280,
  price: (p) => {
    const hi = rangeOf(p, 'range', '4-6.3')[1]
    return hi <= 6.3 ? 72 : hi <= 25 ? 88 : 115
  },
  readouts: (p) => {
    const [lo, hi] = rangeOf(p, 'range', '4-6.3')
    const r = pick(MPCB_RANGES, p, 'range', '4-6.3')
    return [
      { label: 'Thermal setting', value: `${lo} to ${hi} A` },
      { label: 'Magnetic trip', value: `About ${Math.round(hi * 13)} A, instant` },
      { label: 'Motor at 400 V', value: `${r.kw} kW` },
      { label: 'Breaking capacity', value: `${r.icu} kA at 400 V` },
      { label: 'State', value: bool(p, 'on', true) ? 'On' : 'Off' },
    ]
  },
}

/* ================================================================== */
/* Relays                                                              */
/* ================================================================== */

interface Relay { label: string; w: number; h: number; d: number; poles: number; amps: number; dcW: number; acVA: number; price: number; mass: number }

const RELAYS: Record<string, Relay> = {
  slim: { label: 'Slim, 1 changeover, 6 A', w: 6.2, h: 90, d: 80, poles: 1, amps: 6, dcW: 0.2, acVA: 0.8, price: 12, mass: 30 },
  cube2: { label: 'On a socket, 2 changeover, 10 A', w: 27, h: 80, d: 75, poles: 2, amps: 10, dcW: 0.9, acVA: 1.2, price: 17, mass: 75 },
  cube4: { label: 'On a socket, 4 changeover, 6 A', w: 27, h: 80, d: 75, poles: 4, amps: 6, dcW: 0.9, acVA: 1.2, price: 20, mass: 85 },
}

const interfaceRelay: PartDef = {
  id: 'relay-interface',
  name: 'Interface relay',
  category: 'electromech',
  blurb: 'Plug-in relay on a DIN socket, between a PLC output and a load',
  tags: [
    'interface relay', 'relay', 'plug-in relay', 'din relay', 'relay socket', 'control relay', 'ice cube relay', 'slim relay', 'coupling relay',
    'finder', 'omron my4', 'rxm', 'plc-rsc', 'phoenix', 'socket', 'din rail',
  ],
  doc: {
    price: 17,
    description:
      'A relay plugged into a DIN-rail socket, so it can be swapped without unwiring. It lets a 0.5 A PLC output switch a mains load or a bigger coil. The socket carries the LED and the suppression diode.',
  },
  params: [
    { key: 'style', label: 'Style', type: 'enum', default: 'cube2', group: 'Relay', options: Object.entries(RELAYS).map(([value, r]) => ({ value, label: r.label })) },
    { key: 'coil', label: 'Coil', type: 'enum', default: '24dc', group: 'Relay', options: COILS.filter((c) => c.value !== '110ac') },
    { key: 'energised', label: 'Energised', type: 'bool', default: false, group: 'Control' },
  ],
  solids: (p) => {
    const r = pick(RELAYS, p, 'style', 'cube2')
    const on = bool(p, 'energised', false)
    if (str(p, 'style', 'cube2') === 'slim') {
      return [
        { kind: 'box', mat: GREY, size: [r.w, r.h, 45], at: [0, 0, 22.5], bevel: 0.5 },
        { kind: 'box', mat: BLACK, size: [r.w - 0.2, 32, 35], at: [0, 4, 62.5], bevel: 0.5 },
        { kind: 'box', mat: { color: '#C8241C', rough: 0.5, density: 1.2 }, size: [r.w - 1, 6, 4], at: [0, 23, 78], bevel: 0.3 },
        led([0, -18, 45.4], on, '#FFB020'),
        screw(0, 41, 30, 1.6), screw(0, -41, 30, 1.6),
      ]
    }
    return [
      { kind: 'box', mat: BLACK, size: [r.w, r.h, 30], at: [0, 0, 15], bevel: 1 },
      { kind: 'box', mat: { color: '#CFE0EA', rough: 0.15, opacity: 0.55, density: 1.2, name: 'Clear relay cover' }, size: [21.5, 30, 45], at: [0, 3, 52.5], bevel: 1 },
      { kind: 'cyl', mat: 'copper', r: 7, h: 18, at: [0, -2, 50], rot: [0, 0, 90], seg: 16, noCollide: true },
      { kind: 'box', mat: 'steel-zinc', size: [4, 40, 3], at: [0, 0, 32], noCollide: true },
      led([9, 30, 30.4], on, '#FFB020'),
      ...[-9, -3, 3, 9].flatMap((x) => [screw(x, 34, 30.5, 1.8), screw(x, -34, 30.5, 1.8)]),
    ]
  },
  ports: (p) => {
    const r = pick(RELAYS, p, 'style', 'cube2')
    if (str(p, 'style', 'cube2') === 'slim') {
      return [
        term('A1', 'A1, coil +', [0, r.h / 2, 20], UP, 'passive', 0.1),
        term('A2', 'A2, coil −', [0, r.h / 2, 36], UP, 'passive', 0.1),
        term('11', '11, common', [0, -r.h / 2, 14], DOWN, 'passive', r.amps),
        term('12', '12, normally closed', [0, -r.h / 2, 26], DOWN, 'passive', r.amps),
        term('14', '14, normally open', [0, -r.h / 2, 38], DOWN, 'passive', r.amps),
        DIN_CLIP,
      ]
    }
    const xs = across(r.poles, r.poles === 2 ? 12 : 18)
    const out: Port[] = [
      term('A1', 'A1, coil +', [-8, -r.h / 2, 24], DOWN, 'passive', 0.1),
      term('A2', 'A2, coil −', [8, -r.h / 2, 24], DOWN, 'passive', 0.1),
    ]
    xs.forEach((x, k) => {
      const n = k + 1
      out.push(term(`${n}1`, `${n}1, common`, [x, -r.h / 2, 12], DOWN, 'passive', r.amps))
      out.push(term(`${n}4`, `${n}4, normally open`, [x, r.h / 2, 24], UP, 'passive', r.amps))
      out.push(term(`${n}2`, `${n}2, normally closed`, [x, r.h / 2, 12], UP, 'passive', r.amps))
    })
    out.push(DIN_CLIP)
    return out
  },
  electrical: {
    devices: (p) => {
      const r = pick(RELAYS, p, 'style', 'cube2')
      const on = bool(p, 'energised', false)
      const d: DeviceModel[] = [res('A1', 'A2', coilOhms(p, coilDc(p) ? r.dcW : r.acVA))]
      for (let k = 1; k <= r.poles; k++) d.push(sw(`${k}1`, `${k}4`, on, 0.03), sw(`${k}1`, `${k}2`, !on, 0.03))
      return d
    },
    limits: { vmax: 250 },
  },
  mass: (p) => pick(RELAYS, p, 'style', 'cube2').mass,
  price: (p) => pick(RELAYS, p, 'style', 'cube2').price + (coilDc(p) ? 0 : 1),
  readouts: (p) => {
    const r = pick(RELAYS, p, 'style', 'cube2')
    const w = coilDc(p) ? r.dcW : r.acVA
    return [
      { label: 'Contacts', value: `${r.poles} changeover, ${r.amps} A at 250 V AC` },
      { label: 'Coil', value: `${coilText(p)}, ${Math.round((w / coilV(p)) * 1000)} mA` },
      { label: 'Width on the rail', value: `${r.w} mm` },
      { label: 'State', value: bool(p, 'energised', false) ? 'Energised, NO closed' : 'Released, NC closed' },
    ]
  },
}

/* ------------------------------------------------------------------ */

const safetyRelay: PartDef = {
  id: 'relay-safety',
  name: 'Safety relay',
  category: 'electromech',
  blurb: 'Dual-channel e-stop and guard monitoring, three safe outputs',
  tags: [
    'safety relay', 'safety module', 'e-stop relay', 'emergency stop relay', 'safety', 'relay', 'pnoz', 'pilz', '3sk1', 'xps', 'monitoring relay',
    'dual channel', 'machine safety', 'category 4', 'pl e', 'din rail',
  ],
  doc: {
    price: 190,
    description:
      'Watches two channels of an emergency stop or guard switch and holds three force-guided safety contacts closed only while both are made and reset has been pressed. A single broken wire or welded contact stops it re-arming.',
  },
  params: [{ key: 'armed', label: 'Armed', type: 'bool', default: true, group: 'Control', help: 'Both channels closed and reset pressed. Off means a stop has been hit.' }],
  solids: (p) => {
    const armed = bool(p, 'armed', true)
    const out: Solid[] = [
      { kind: 'box', mat: GREY, size: [22.5, 100, 100], at: [0, 0, 50], bevel: 1 },
      { kind: 'box', mat: YELLOW, size: [22.5, 70, 20], at: [0, 0, 110], bevel: 1.2 },
      led([0, 22, 120.4], true),
      led([-4, 14, 120.4], armed),
      led([4, 14, 120.4], armed),
      { kind: 'box', mat: LABEL, size: [16, 26, 0.4], at: [0, -12, 120.2], noCollide: true },
    ]
    for (const x of [-7.5, -2.5, 2.5, 7.5]) for (const z of [88, 96]) for (const s of [1, -1]) out.push({ kind: 'cyl', mat: 'steel-zinc', r: 1.6, h: 1, at: [x, s * 49.7, z], seg: 10, noCollide: true })
    return out
  },
  ports: () => {
    const row = (ids: [string, string][], y: number, z: number, dir: Vec3): Port[] =>
      ids.map(([id, label], i) => term(id, label, [[-7.5, -2.5, 2.5, 7.5][i], y, z], dir, 'passive', 6))
    return [
      ...row([['A1', 'A1, 24 V supply'], ['S11', 'S11, channel 1 out'], ['S12', 'S12, channel 1 in'], ['S21', 'S21, channel 2 out']], 50, 96, UP),
      ...row([['S22', 'S22, channel 2 in'], ['S33', 'S33, reset out'], ['S34', 'S34, reset in'], ['13', '13, safety output 1']], 50, 88, UP),
      ...row([['14', '14, safety output 1'], ['23', '23, safety output 2'], ['24', '24, safety output 2'], ['33', '33, safety output 3']], -50, 96, DOWN),
      ...row([['34', '34, safety output 3'], ['41', '41, auxiliary NC'], ['42', '42, auxiliary NC'], ['A2', 'A2, supply 0 V']], -50, 88, DOWN),
      DIN_CLIP,
    ]
  },
  electrical: {
    devices: (p) => {
      const armed = bool(p, 'armed', true)
      return [
        res('A1', 'A2', 230),
        // Each channel and the reset loop source 24 V and read it back.
        res('S11', 'A1', 47), res('S12', 'A2', 4700),
        res('S21', 'A1', 47), res('S22', 'A2', 4700),
        res('S33', 'A1', 47), res('S34', 'A2', 4700),
        sw('13', '14', armed, 0.05), sw('23', '24', armed, 0.05), sw('33', '34', armed, 0.05), sw('41', '42', !armed, 0.05),
      ]
    },
    limits: { vmax: 250 },
  },
  mass: () => 190,
  price: () => 190,
  readouts: (p) => [
    { label: 'Safety rating', value: 'Category 4, PL e (ISO 13849-1), SIL CL 3' },
    { label: 'Outputs', value: '3 safety NO (13-14, 23-24, 33-34), 1 auxiliary NC (41-42)' },
    { label: 'Contact rating', value: '6 A at 230 V AC (AC-1)' },
    { label: 'Supply', value: '24 V AC/DC, about 2.5 W' },
    { label: 'State', value: bool(p, 'armed', true) ? 'Armed, outputs closed' : 'Stopped, outputs open' },
  ],
}

/* ================================================================== */
/* Isolator                                                            */
/* ================================================================== */

interface Isolator { w: number; h: number; d: number; handle: number; kw: number; price: number; mass: number }

const ISOLATORS: Record<string, Isolator> = {
  '20': { w: 85, h: 130, d: 68, handle: 28, kw: 5.5, price: 38, mass: 420 },
  '25': { w: 85, h: 130, d: 68, handle: 28, kw: 7.5, price: 42, mass: 430 },
  '32': { w: 85, h: 130, d: 68, handle: 28, kw: 11, price: 55, mass: 450 },
  '40': { w: 125, h: 175, d: 85, handle: 34, kw: 15, price: 78, mass: 850 },
  '63': { w: 125, h: 175, d: 85, handle: 34, kw: 22, price: 115, mass: 950 },
}

const isolator: PartDef = {
  id: 'isolator-rotary',
  name: 'Rotary isolator',
  category: 'electromech',
  blurb: 'Three-pole disconnect switch in an IP65 box, padlockable off',
  tags: [
    'isolator', 'rotary isolator', 'disconnect switch', 'isolator switch', 'main switch', 'disconnector', 'load break switch', 'safety switch',
    'rotary switch', 'lockout', 'loto', 'mains switch', 'switch disconnector', 'local isolator',
  ],
  doc: {
    price: 42,
    description:
      'A three-pole switch-disconnector in its own sealed box, for isolating a machine or a motor where it stands. The handle locks in the off position with a padlock, which is how a machine is made safe to work on.',
  },
  params: [
    { key: 'rating', label: 'Rating', type: 'enum', default: '25', group: 'Isolator', options: opts(Object.keys(ISOLATORS), (v) => `${v} A, 3-pole`) },
    { key: 'on', label: 'On', type: 'bool', default: true, group: 'Control' },
  ],
  solids: (p) => {
    const s = pick(ISOLATORS, p, 'rating', '25')
    const on = bool(p, 'on', true)
    const hy = s.h * 0.58
    return [
      { kind: 'box', mat: { color: '#C9CCCF', rough: 0.55, density: 1.4, name: 'Grey polycarbonate' }, size: [s.w, s.h, s.d], at: [0, s.h / 2, s.d / 2], bevel: 4 },
      { kind: 'box', mat: YELLOW, size: [s.w * 0.72, s.w * 0.72, 1.5], at: [0, hy, s.d + 0.75], bevel: 1 },
      { kind: 'cyl', mat: { color: '#C8241C', rough: 0.4, density: 1.3 }, r: s.w * 0.17, h: s.handle * 0.45, at: [0, hy, s.d + 1.5 + s.handle * 0.225], rot: [90, 0, 0], seg: 28 },
      { kind: 'box', mat: { color: '#C8241C', rough: 0.4, density: 1.3 }, size: [s.w * 0.15, s.w * 0.62, s.handle * 0.55], at: [0, hy, s.d + 1.5 + s.handle * 0.45 + s.handle * 0.275 - 0.5], rot: [0, 0, on ? 0 : 90], bevel: 2 },
      { kind: 'box', mat: { color: '#9EA3A8', rough: 0.5, density: 0.01 }, size: [10, 3, 8], at: [s.w * 0.3, hy - s.w * 0.3, s.d + 3], noCollide: true },
      ...[-1, 1].map((k): Solid => ({ kind: 'cyl', mat: HOLE, r: 9, h: 0.6, at: [k * s.w * 0.22, 0.2, s.d / 2], seg: 16, noCollide: true })),
    ]
  },
  ports: (p) => {
    const s = pick(ISOLATORS, p, 'rating', '25')
    const a = parseInt(str(p, 'rating', '25'), 10) || 25
    const xs = [-s.w * 0.2, 0, s.w * 0.2]
    return [
      ...(['1', '3', '5'] as const).map((id, i) => term(id, `${id}, line in`, [xs[i], s.h, s.d / 2], UP, 'passive', a)),
      ...(['2', '4', '6'] as const).map((id, i) => term(id, `${id}, out to the load`, [xs[i], 0, s.d / 2], DOWN, 'passive', a)),
      face('wall', 'Back, wall fixing', [0, s.h / 2, 0], BACK),
    ]
  },
  electrical: {
    devices: (p) => {
      const on = bool(p, 'on', true)
      return [sw('1', '2', on, 0.002), sw('3', '4', on, 0.002), sw('5', '6', on, 0.002)]
    },
    limits: { vmax: 690 },
  },
  mass: (p) => pick(ISOLATORS, p, 'rating', '25').mass,
  price: (p) => pick(ISOLATORS, p, 'rating', '25').price,
  readouts: (p) => {
    const s = pick(ISOLATORS, p, 'rating', '25')
    return [
      { label: 'Rating', value: `${str(p, 'rating', '25')} A AC-21A, ${s.kw} kW motor at 400 V (AC-23A)` },
      { label: 'Poles', value: '3, line 1-3-5, load 2-4-6' },
      { label: 'Enclosure', value: 'IP65, two M20/M25 knockouts' },
      { label: 'Lock-off', value: 'Padlockable in off' },
      { label: 'State', value: bool(p, 'on', true) ? 'On' : 'Off' },
    ]
  },
}

/* ================================================================== */
/* 22 mm pilot devices                                                 */
/* ================================================================== */

const PILOT_TYPES: Record<string, { label: string; proud: number; head: number; price: number }> = {
  button: { label: 'Pushbutton, flush', proud: 13, head: 29.8, price: 9 },
  mushroom: { label: 'Mushroom pushbutton, 40 mm', proud: 30, head: 40, price: 17 },
  light: { label: 'Pilot light, LED', proud: 18, head: 29.8, price: 13 },
  selector2: { label: 'Selector switch, 2 positions', proud: 22, head: 29.8, price: 13 },
  selector3: { label: 'Selector switch, 3 positions', proud: 22, head: 29.8, price: 17 },
  key: { label: 'Key switch, 2 positions', proud: 26, head: 29.8, price: 28 },
}
const PILOT_COLOURS: Record<string, string> = {
  green: '#1E9E48', red: '#C8241C', yellow: '#E8B517', blue: '#1F5FCC', white: '#EDEDE8', black: '#1A1C1E',
}
const PILOT_BEHIND = 43

/** Which contact blocks are fitted, left to right: [id prefix, normally open]. */
function pilotBlocks(p: Params): [string, boolean][] {
  if (str(p, 'type', 'button') === 'light') return [['X', true]]
  const c = str(p, 'contact', 'no')
  return c === 'nonc' ? [['1', true], ['2', false]] : c === 'nc' ? [['2', false]] : [['1', true]]
}

const pilot: PartDef = {
  id: 'pilot-22mm',
  name: 'Pushbutton or pilot light, 22 mm',
  category: 'electromech',
  blurb: 'Door-mounted button, lamp or selector with clip-on contact blocks',
  tags: [
    'pushbutton', 'pilot light', 'selector switch', 'selector', 'switch', 'push button', '22mm', 'indicator light', 'signal lamp', 'key switch',
    'control station', 'start button', 'stop button', 'mushroom', 'panel button', 'harmony', 'xb5', 'xb4', '3su1', 'm22', 'pilot device',
  ],
  doc: {
    price: 9,
    description:
      'The 22 mm operator every control door uses: a head through a 22.3 mm hole, a collar behind it, and clip-on contact blocks, NO numbered 13-14 and NC 21-22. A pilot light takes an LED module on X1-X2 instead.',
  },
  params: [
    { key: 'type', label: 'Type', type: 'enum', default: 'button', group: 'Device', options: Object.entries(PILOT_TYPES).map(([value, t]) => ({ value, label: t.label })) },
    { key: 'colour', label: 'Colour', type: 'enum', default: 'green', group: 'Device', options: opts(Object.keys(PILOT_COLOURS), (v) => v[0].toUpperCase() + v.slice(1)) },
    { key: 'contact', label: 'Contacts', type: 'enum', default: 'no', group: 'Device', options: [{ value: 'no', label: '1 NO' }, { value: 'nc', label: '1 NC' }, { value: 'nonc', label: '1 NO + 1 NC' }], showIf: (p) => p.type !== 'light' },
    { key: 'volts', label: 'Lamp voltage', type: 'enum', default: '24', group: 'Device', options: [{ value: '24', label: '24 V AC/DC' }, { value: '230', label: '230 V AC' }], showIf: (p) => p.type === 'light' },
    { key: 'operated', label: 'Pressed or turned', type: 'bool', default: false, group: 'Control', showIf: (p) => p.type !== 'light' },
  ],
  solids: (p) => {
    const type = str(p, 'type', 'button')
    const col = PILOT_COLOURS[str(p, 'colour', 'green')] ?? PILOT_COLOURS.green
    const op = bool(p, 'operated', false)
    const t = pick(PILOT_TYPES, p, 'type', 'button')
    const paint: MatRef = { color: col, rough: 0.35, clearcoat: 0.3, density: 1.3 }
    const out: Solid[] = [
      { kind: 'cyl', mat: BLACK, r: 14.9, h: 3, at: [0, 1.5, 0], seg: 32, chamfer: 0.6 },
      { kind: 'cyl', mat: BLACK, r: 11, h: 2, at: [0, -1, 0], seg: 24 },
      // Fixing collar behind the door, then the blocks clipped to it.
      { kind: 'box', mat: BLACK, size: [30, 8, 40], at: [0, -6, 0], bevel: 1 },
    ]
    const blocks = pilotBlocks(p)
    const bx = across(blocks.length, 12)
    blocks.forEach(([, no], i) => {
      out.push({ kind: 'box', mat: { color: '#E9E9E4', rough: 0.55, density: 1.3 }, size: [11, PILOT_BEHIND - 10, 36], at: [bx[i], -10 - (PILOT_BEHIND - 10) / 2, 0], bevel: 0.6 })
      out.push({ kind: 'box', mat: type === 'light' ? { color: '#3C4048', rough: 0.5, density: 0.01 } : { color: no ? '#2FB35A' : '#C8241C', rough: 0.5, density: 0.01 }, size: [11.2, 4, 10], at: [bx[i], -16, 0], noCollide: true })
      out.push(screw(bx[i], -30, 18.2, 2), screw(bx[i], -30, -18.2, 2))
    })
    const top = t.proud
    if (type === 'button') {
      out.push({ kind: 'cyl', mat: paint, r: 12, h: top - 3, at: [0, 3 + (top - 3) / 2 - (op ? 3 : 0), 0], seg: 32, chamfer: 1 })
    } else if (type === 'mushroom') {
      out.push({ kind: 'cyl', mat: BLACK, r: 9, h: 12, at: [0, 9 - (op ? 4 : 0), 0], seg: 24 })
      out.push({ kind: 'cyl', mat: paint, r: 20, h: 15, at: [0, top - 7.5 - (op ? 4 : 0), 0], seg: 36, chamfer: 4 })
    } else if (type === 'light') {
      out.push({ kind: 'cyl', mat: { color: col, emissive: col, emissiveIntensity: 0.05, rough: 0.2, clearcoat: 0.6, opacity: 0.9, density: 1.2 }, r: 12.5, h: top - 3, at: [0, 3 + (top - 3) / 2, 0], seg: 32, chamfer: 3, tag: 'lens' })
    } else {
      const key = type === 'key'
      const turn = type === 'selector3' ? (op ? 45 : 0) : op ? 45 : -45
      out.push({ kind: 'cyl', mat: key ? CHROME : BLACK, r: 12, h: 7, at: [0, 6.5, 0], seg: 28, chamfer: 1 })
      out.push(key
        ? { kind: 'box', mat: 'nickel', size: [2.4, top - 10, 15], at: [0, 10 + (top - 10) / 2, 0], rot: [0, turn, 0], bevel: 0.6 }
        : { kind: 'box', mat: paint, size: [7, top - 10, 24], at: [0, 10 + (top - 10) / 2, 0], rot: [0, turn, 0], bevel: 1.5 })
    }
    return out
  },
  ports: (p) => {
    const blocks = pilotBlocks(p)
    const bx = across(blocks.length, 12)
    const out: Port[] = []
    blocks.forEach(([n, no], i) => {
      if (n === 'X') {
        out.push(term('X1', 'X1, lamp +', [bx[i], -30, 18], FRONT, 'passive', 0.05))
        out.push(term('X2', 'X2, lamp −', [bx[i], -30, -18], BACK, 'passive', 0.05))
      } else {
        const a = no ? '13' : '21'
        const b = no ? '14' : '22'
        out.push(term(a, `${a}, ${no ? 'normally open' : 'normally closed'}`, [bx[i], -30, 18], FRONT, 'passive', 10))
        out.push(term(b, `${b}, ${no ? 'normally open' : 'normally closed'}`, [bx[i], -30, -18], BACK, 'passive', 10))
      }
    })
    out.push(face('panel', 'Back of the bezel, 22.3 mm hole', [0, 0, 0], DOWN))
    return out
  },
  electrical: {
    devices: (p) => {
      if (str(p, 'type', 'button') === 'light') {
        const v = parseInt(str(p, 'volts', '24'), 10) || 24
        // An LED module: its series resistor, then the LED, 18 mA at rated voltage.
        return [res('X1', '#led', (v - 2.1) / 0.018), { type: 'diode', a: '#led', c: 'X2', vf: 2.1, n: 2.2, rs: 8, luminous: true }]
      }
      const op = bool(p, 'operated', false)
      return pilotBlocks(p).map(([, no]) => (no ? sw('13', '14', op, 0.01) : sw('21', '22', !op, 0.01)))
    },
    limits: { vmax: 600 },
  },
  mass: (p) => 45 + pilotBlocks(p).length * 15,
  price: (p) => pick(PILOT_TYPES, p, 'type', 'button').price + (pilotBlocks(p).length > 1 ? 4 : 0),
  readouts: (p) => {
    const type = str(p, 'type', 'button')
    const t = pick(PILOT_TYPES, p, 'type', 'button')
    const out = [
      { label: 'Device', value: t.label },
      { label: 'Panel hole', value: '22.3 mm, door 1 to 6 mm thick' },
      { label: 'Front', value: 'IP66' },
    ]
    if (type === 'light') out.push({ label: 'Lamp', value: `${str(p, 'volts', '24')} V, LED, 18 mA` })
    else out.push({ label: 'Contacts', value: 'AC-15 3 A at 240 V, DC-13 0.27 A at 250 V' })
    return out
  },
}

/* ================================================================== */
/* Stack light                                                         */
/* ================================================================== */

const TOWER_COLOURS = ['red', 'amber', 'green', 'blue', 'white']
const TOWER_HEX: Record<string, string> = { red: '#D0281E', amber: '#F09A12', green: '#1FA84A', blue: '#2366D1', white: '#EDEDEA' }
const TOWER_R = 30
const TOWER_BASE = 45
const TOWER_TIER = 47.5
const TOWER_CAP = 12
const TOWER_BUZZER = 25
const TOWER_POLE = 108

/** Colours top to bottom for a given number of tiers. */
const towerColours = (n: number): string[] => (n === 2 ? ['red', 'green'] : TOWER_COLOURS.slice(0, Math.max(1, Math.min(5, n))))

const stackLight: PartDef = {
  id: 'stack-light',
  name: 'Stack light',
  category: 'display',
  blurb: 'Signal tower, 60 mm, one to five LED tiers',
  tags: [
    'stack light', 'signal tower', 'tower light', 'andon', 'beacon', 'light tower', 'status light', 'warning light', 'signal light',
    'indicator', 'buzzer', 'machine status', 'patlite', 'werma', 'traffic light',
  ],
  doc: {
    price: 94,
    description:
      'A 60 mm signal tower: red for a fault, amber for a warning, green for running, blue for a request. Each tier is a 24 V LED module switched by its own wire against a common 0 V.',
  },
  params: [
    { key: 'tiers', label: 'Tiers', type: 'enum', default: '3', group: 'Tower', options: opts(['1', '2', '3', '4', '5'], (v) => (v === '1' ? '1 tier' : `${v} tiers`)) },
    { key: 'mount', label: 'Mounting', type: 'enum', default: 'direct', group: 'Tower', options: [{ value: 'direct', label: 'Direct, on its base' }, { value: 'pole', label: 'On a 100 mm pole' }] },
    { key: 'buzzer', label: 'Buzzer', type: 'bool', default: false, group: 'Tower' },
    { key: 'lit', label: 'Lit', type: 'enum', default: 'green', group: 'Control', options: [{ value: 'none', label: 'None' }, ...opts(TOWER_COLOURS, (v) => v[0].toUpperCase() + v.slice(1))] },
  ],
  solids: (p) => {
    const colours = towerColours(parseInt(str(p, 'tiers', '3'), 10) || 3)
    const lit = str(p, 'lit', 'green')
    const pole = str(p, 'mount', 'direct') === 'pole'
    const out: Solid[] = []
    let y = 0
    if (pole) {
      out.push({ kind: 'cyl', mat: BLACK, r: 37.5, h: 8, at: [0, 4, 0], seg: 32, chamfer: 1.5 })
      out.push({ kind: 'cyl', mat: 'alu-6063', r: 10.85, h: TOWER_POLE - 8, at: [0, 8 + (TOWER_POLE - 8) / 2, 0], seg: 20 })
      y = TOWER_POLE
    }
    out.push({ kind: 'cyl', mat: BLACK, r: TOWER_R, h: TOWER_BASE, at: [0, y + TOWER_BASE / 2, 0], seg: 36, chamfer: 2 })
    y += TOWER_BASE
    if (bool(p, 'buzzer', false)) {
      out.push({ kind: 'cyl', mat: BLACK, r: TOWER_R, h: TOWER_BUZZER, at: [0, y + TOWER_BUZZER / 2, 0], seg: 36 })
      for (let k = 0; k < 6; k++) out.push({ kind: 'box', mat: HOLE, size: [2, 12, 0.6], at: [Math.sin((k * Math.PI) / 3) * 30.1, y + 12.5, Math.cos((k * Math.PI) / 3) * 30.1], rot: [0, k * 60, 0], noCollide: true })
      y += TOWER_BUZZER
    }
    for (const c of [...colours].reverse()) {
      const hex = TOWER_HEX[c]
      out.push({ kind: 'cyl', mat: { color: hex, emissive: hex, emissiveIntensity: lit === c ? 1.6 : 0.05, rough: 0.25, opacity: 0.88, density: 1.2 }, r: TOWER_R - 0.5, h: TOWER_TIER - 2, at: [0, y + 1 + (TOWER_TIER - 2) / 2, 0], seg: 36 })
      out.push({ kind: 'cyl', mat: BLACK, r: TOWER_R, h: 2, at: [0, y + TOWER_TIER - 1, 0], seg: 36 })
      y += TOWER_TIER
    }
    out.push({ kind: 'cyl', mat: BLACK, r: TOWER_R, h: TOWER_CAP, at: [0, y + TOWER_CAP / 2, 0], seg: 36, chamfer: 4 })
    return out
  },
  ports: (p) => {
    const colours = towerColours(parseInt(str(p, 'tiers', '3'), 10) || 3)
    const ids = ['com', ...colours, ...(bool(p, 'buzzer', false) ? ['buzzer'] : [])]
    const xs = across(ids.length, Math.min(18, ids.length * 4))
    return ids.map((id, i) =>
      term(id, id === 'com' ? 'Common 0 V' : id === 'buzzer' ? 'Buzzer, +24 V' : `${id[0].toUpperCase() + id.slice(1)} tier, +24 V`, [xs[i], 0, 0], DOWN, id === 'com' ? 'gnd' : 'passive', 0.5))
  },
  electrical: {
    devices: (p) => {
      const colours = towerColours(parseInt(str(p, 'tiers', '3'), 10) || 3)
      // About 55 mA a tier at 24 V.
      const d = colours.map((c) => res(c, 'com', 436))
      if (bool(p, 'buzzer', false)) d.push(res('buzzer', 'com', 800))
      return d
    },
    limits: { vmax: 30 },
  },
  mass: (p) => 180 + (parseInt(str(p, 'tiers', '3'), 10) || 3) * 70 + (str(p, 'mount', 'direct') === 'pole' ? 120 : 0) + (bool(p, 'buzzer', false) ? 40 : 0),
  price: (p) => 40 + (parseInt(str(p, 'tiers', '3'), 10) || 3) * 18 + (bool(p, 'buzzer', false) ? 15 : 0) + (str(p, 'mount', 'direct') === 'pole' ? 12 : 0),
  readouts: (p) => {
    const colours = towerColours(parseInt(str(p, 'tiers', '3'), 10) || 3)
    return [
      { label: 'Tiers, top down', value: colours.join(', ') },
      { label: 'Supply', value: '24 V DC, about 55 mA a tier, common 0 V' },
      { label: 'Buzzer', value: bool(p, 'buzzer', false) ? '85 dB at 1 m' : 'None' },
      { label: 'Protection', value: 'IP65' },
    ]
  },
}

/* ================================================================== */
/* Terminals, duct, glands, enclosure                                  */
/* ================================================================== */

interface DinTerm { label: string; w: number; h: number; amps: number; wire: string; price: number; mass: number }

const DIN_TERMS: Record<string, DinTerm> = {
  '2.5': { label: '2.5 mm², grey', w: 5.2, h: 42.5, amps: 24, wire: '0.14 to 4 mm²', price: 0.9, mass: 6.5 },
  '4': { label: '4 mm², grey', w: 6.2, h: 42.5, amps: 32, wire: '0.2 to 6 mm²', price: 1.1, mass: 8 },
  '6': { label: '6 mm², grey', w: 8.2, h: 46, amps: 41, wire: '0.2 to 10 mm²', price: 1.7, mass: 12 },
  '10': { label: '10 mm², grey', w: 10.2, h: 51, amps: 57, wire: '0.5 to 16 mm²', price: 2.6, mass: 18 },
  pe: { label: '2.5 mm² earth, green-yellow', w: 5.2, h: 42.5, amps: 24, wire: '0.14 to 4 mm²', price: 3.2, mass: 15 },
}
const TERM_D = 47
const END_PLATE = 2.2
const END_STOP = 9.5

/** Width of the strip along the rail, and the x of each way's centre. */
function termLayout(p: Params): { total: number; xs: number[]; t: DinTerm } {
  const t = pick(DIN_TERMS, p, 'size', '2.5')
  const n = Math.max(1, Math.round(num(p, 'ways', 10)))
  const ends = bool(p, 'ends', true)
  const total = n * t.w + (ends ? END_PLATE + 2 * END_STOP : 0)
  const x0 = -total / 2 + (ends ? END_STOP : 0) + t.w / 2
  return { total, xs: Array.from({ length: n }, (_, i) => x0 + i * t.w), t }
}

const dinTerminal: PartDef = {
  id: 'terminal-din',
  name: 'DIN rail terminal block',
  category: 'connector',
  blurb: 'A strip of feed-through terminals with end plate and end stops',
  tags: [
    'terminal block', 'din terminal', 'terminal', 'feed-through terminal', 'din rail terminal', 'terminal strip', 'terminals', 'marshalling',
    'ut 2.5', 'uk 2.5', 'phoenix', 'wago 2002', 'weidmuller', 'end plate', 'end stop', 'pe terminal', 'earth terminal', 'din rail',
  ],
  doc: {
    price: 12.4,
    description:
      'Screw feed-through terminals on 35 mm rail, one wire in the top and one in the bottom of each way. Earth terminals clamp to the rail itself. A plug-in bridge joins neighbouring ways into one potential.',
  },
  params: [
    { key: 'size', label: 'Terminal', type: 'enum', default: '2.5', group: 'Terminals', options: Object.entries(DIN_TERMS).map(([value, t]) => ({ value, label: t.label })) },
    { key: 'ways', label: 'Ways', type: 'number', default: 10, min: 1, max: 40, step: 1, group: 'Terminals' },
    { key: 'ends', label: 'End plate and end stops', type: 'bool', default: true, group: 'Terminals' },
    { key: 'bridged', label: 'Bridged together', type: 'bool', default: false, group: 'Terminals', showIf: (p) => p.size !== 'pe' },
  ],
  solids: (p) => {
    const { total, xs, t } = termLayout(p)
    const pe = str(p, 'size', '2.5') === 'pe'
    const mat = pe ? TERM_PE : TERM_GREY
    const out: Solid[] = []
    for (const x of xs) {
      out.push({ kind: 'box', mat, size: [t.w - 0.15, t.h, 30], at: [x, 0, 15] })
      out.push({ kind: 'box', mat, size: [t.w - 0.15, t.h * 0.55, TERM_D - 30], at: [x, 0, 30 + (TERM_D - 30) / 2] })
      out.push({ kind: 'box', mat: 'pom-white', size: [t.w - 1.2, 6, 0.6], at: [x, 0, TERM_D + 0.3], noCollide: true })
      for (const s of [1, -1]) {
        out.push({ kind: 'box', mat: HOLE, size: [t.w * 0.55, 0.6, 7], at: [x, s * (t.h / 2 - 0.2), 22], noCollide: true })
        out.push({ kind: 'cyl', mat: 'steel-zinc', r: Math.min(2.1, t.w * 0.38), h: 1, at: [x, s * (t.h * 0.36), 30.4], rot: [90, 0, 0], seg: 12, noCollide: true })
      }
      if (pe) out.push({ kind: 'box', mat: PE_STRIPE, size: [t.w - 0.1, 3, 0.4], at: [x, -7, TERM_D + 0.25], noCollide: true })
    }
    if (bool(p, 'ends', true)) {
      const xEnd = xs[xs.length - 1] + t.w / 2 + END_PLATE / 2
      out.push({ kind: 'box', mat, size: [END_PLATE, t.h, 30], at: [xEnd, 0, 15] })
      out.push({ kind: 'box', mat, size: [END_PLATE, t.h * 0.55, TERM_D - 30], at: [xEnd, 0, 30 + (TERM_D - 30) / 2] })
      for (const s of [-1, 1]) {
        out.push({ kind: 'box', mat: { color: '#5B6067', rough: 0.55, density: 1.2, name: 'End stop' }, size: [END_STOP - 0.2, 35, 30], at: [s * (total / 2 - END_STOP / 2), 0, 15], bevel: 0.6 })
        out.push(screw(s * (total / 2 - END_STOP / 2), 10, 30.4, 2))
      }
    }
    if (bool(p, 'bridged', false) && !pe && xs.length > 1) {
      out.push({ kind: 'box', mat: { color: '#C8241C', rough: 0.5, density: 0.01 }, size: [xs[xs.length - 1] - xs[0] + 2, 3, 3], at: [(xs[0] + xs[xs.length - 1]) / 2, 0, TERM_D + 1.5], noCollide: true })
    }
    return out
  },
  ports: (p) => {
    const { xs, t } = termLayout(p)
    const out: Port[] = []
    xs.forEach((x, i) => {
      out.push(term(`${i + 1}a`, `Way ${i + 1}, top`, [x, t.h / 2, 24], UP, 'passive', t.amps))
      out.push(term(`${i + 1}b`, `Way ${i + 1}, bottom`, [x, -t.h / 2, 24], DOWN, 'passive', t.amps))
    })
    out.push(DIN_CLIP)
    return out
  },
  electrical: {
    devices: (p) => {
      const n = Math.max(1, Math.round(num(p, 'ways', 10)))
      const common = str(p, 'size', '2.5') === 'pe' || bool(p, 'bridged', false)
      const d: DeviceModel[] = []
      for (let i = 1; i <= n; i++) {
        d.push(short(`${i}a`, `${i}b`))
        if (common && i > 1) d.push(short(`${i - 1}a`, `${i}a`))
      }
      return d
    },
    limits: { vmax: 800, imax: 57 },
  },
  mass: (p) => {
    const { xs, t } = termLayout(p)
    return xs.length * t.mass + (bool(p, 'ends', true) ? 25 : 0)
  },
  price: (p) => {
    const { xs, t } = termLayout(p)
    return xs.length * t.price + (bool(p, 'ends', true) ? 3 : 0) + (bool(p, 'bridged', false) ? xs.length * 0.25 : 0)
  },
  readouts: (p) => {
    const { total, t } = termLayout(p)
    const pe = str(p, 'size', '2.5') === 'pe'
    return [
      { label: 'Each way', value: pe ? `${t.w} mm wide, bonded to the rail` : `${t.w} mm wide, ${t.amps} A, 800 V` },
      { label: 'Wire', value: t.wire },
      { label: 'Rail used', value: `${total.toFixed(1)} mm` },
      { label: 'Ways joined', value: pe || bool(p, 'bridged', false) ? 'All, one potential' : 'None, each way is its own' },
    ]
  },
}

/* ------------------------------------------------------------------ */

const DUCT_PRICE: Record<string, number> = { '25x25': 6, '25x40': 7.5, '40x40': 8.5, '40x60': 10, '60x60': 12, '60x80': 15, '80x80': 18, '100x100': 25 }

const ductSize = (p: Params): [number, number] => {
  const [w, h] = str(p, 'size', '40x60').split('x').map((v) => parseInt(v, 10))
  return [w || 40, h || 60]
}

const wiringDuct: PartDef = {
  id: 'wiring-duct',
  name: 'Slotted wiring duct',
  category: 'wire',
  blurb: 'Open-slot PVC trunking with a clip-on cover',
  tags: [
    'wiring duct', 'cable duct', 'trunking', 'slotted duct', 'panel duct', 'wire duct', 'cable trunking', 'duct', 'raceway', 'cable management',
    'panduit', 'tehalit', 'control panel', 'wireway',
  ],
  doc: {
    price: 5,
    description:
      'The grey slotted duct that runs above and below every DIN rail. Wires leave through the fingers at the terminal they land on, and the cover clips on once the panel is wired. Fill it to about half so the cover still goes on.',
  },
  params: [
    { key: 'size', label: 'Width × depth', type: 'enum', default: '40x60', group: 'Duct', options: opts(Object.keys(DUCT_PRICE), (v) => `${v.replace('x', ' × ')} mm`) },
    { key: 'length', label: 'Length', type: 'number', unit: 'mm', default: 500, min: 100, max: 2000, step: 10, group: 'Duct' },
  ],
  solids: (p) => {
    const [w, h] = ductSize(p)
    const L = num(p, 'length', 500)
    const mat: MatRef = { color: '#A2A4A0', rough: 0.6, density: 1.4, name: 'PVC, RAL 7030' }
    const out: Solid[] = [
      { kind: 'box', mat, size: [L, w, 1.6], at: [0, 0, 0.8] },
      { kind: 'box', mat: { ...mat, color: '#ABADA9' }, size: [L, w, 2], at: [0, 0, h - 1], bevel: 0.4 },
    ]
    for (const s of [1, -1]) out.push({ kind: 'box', mat, size: [L, 1.8, h - 3.6], at: [0, s * (w / 2 - 0.9), 1.6 + (h - 3.6) / 2] })
    // The slots between the fingers.
    for (let x = -L / 2 + 9; x < L / 2 - 6; x += 12.5) {
      for (const s of [1, -1]) out.push({ kind: 'box', mat: HOLE, size: [6, 2, h * 0.72], at: [x, s * (w / 2 - 0.9), h - 2 - (h * 0.72) / 2], noCollide: true })
    }
    return out
  },
  ports: (p) => {
    const [, h] = ductSize(p)
    const L = num(p, 'length', 500)
    return [
      face('back', 'Back, on the panel', [0, 0, 0], BACK),
      face('end-a', 'End', [-L / 2, 0, h / 2], LEFT),
      face('end-b', 'End', [L / 2, 0, h / 2], RIGHT),
    ]
  },
  price: (p) => ((DUCT_PRICE[str(p, 'size', '40x60')] ?? 10) * num(p, 'length', 500)) / 1000,
  readouts: (p) => {
    const [w, h] = ductSize(p)
    return [
      { label: 'Section', value: `${w} × ${h} mm` },
      { label: 'Holds', value: `About ${Math.floor((w * h * 0.5) / 9)} wires of 1.5 mm² at half full` },
      { label: 'Length', value: `${num(p, 'length', 500)} mm` },
    ]
  },
}

/* ------------------------------------------------------------------ */

const GLANDS: Record<string, { d: number; af: number; above: number; thread: number; cable: string; nylon: number; brass: number }> = {
  M12: { d: 12, af: 15, above: 19, thread: 8, cable: '3 to 6.5 mm', nylon: 0.45, brass: 2.2 },
  M16: { d: 16, af: 20, above: 22, thread: 8, cable: '4 to 8 mm', nylon: 0.6, brass: 2.8 },
  M20: { d: 20, af: 24, above: 25, thread: 9, cable: '6 to 12 mm', nylon: 0.8, brass: 3.6 },
  M25: { d: 25, af: 30, above: 29, thread: 10, cable: '9 to 17 mm', nylon: 1.2, brass: 5.5 },
  M32: { d: 32, af: 40, above: 34, thread: 12, cable: '13 to 21 mm', nylon: 2, brass: 9 },
}

const cableGland: PartDef = {
  id: 'cable-gland',
  name: 'Cable gland',
  category: 'wire',
  blurb: 'Metric gland that seals a cable through a panel, IP68',
  tags: [
    'cable gland', 'gland', 'cord grip', 'strain relief', 'cable entry', 'm20', 'm16', 'm25', 'm32', 'm12', 'nylon gland', 'brass gland',
    'pg gland', 'skintop', 'lapp', 'ip68', 'enclosure',
  ],
  doc: {
    price: 0.8,
    description:
      'Goes through a clearance hole and is held by a locknut inside. Tightening the dome squeezes a seal round the cable, which both seals the entry and takes the pull off the terminals.',
  },
  params: [
    { key: 'size', label: 'Thread', type: 'enum', default: 'M20', group: 'Gland', options: opts(Object.keys(GLANDS), (v) => `${v} × 1.5`) },
    { key: 'material', label: 'Material', type: 'enum', default: 'nylon', group: 'Gland', options: [{ value: 'nylon', label: 'Nylon, grey' }, { value: 'black', label: 'Nylon, black' }, { value: 'brass', label: 'Nickel-plated brass' }] },
  ],
  solids: (p) => {
    const g = pick(GLANDS, p, 'size', 'M20')
    const m = str(p, 'material', 'nylon')
    const mat: MatRef = m === 'brass' ? 'nickel' : m === 'black' ? 'nylon-black' : { color: '#B9BCBA', rough: 0.6, density: 1.14, name: 'Nylon 66, RAL 7035' }
    const body = g.above * 0.35
    return [
      { kind: 'cyl', mat, r: hexR(g.af), h: body, at: [0, body / 2, 0], seg: 6 },
      { kind: 'cyl', mat, r: (g.af / 2) * 0.98, h: g.above - body, at: [0, body + (g.above - body) / 2, 0], seg: 28, chamfer: (g.af / 2) * 0.3 },
      { kind: 'cyl', mat: HOLE, r: g.d * 0.3, h: 0.4, at: [0, g.above + 0.1, 0], seg: 16, noCollide: true },
      { kind: 'cyl', mat, r: g.d / 2, h: g.thread, at: [0, -g.thread / 2, 0], seg: 24 },
      // Locknut, on the inside of a 2 mm panel.
      { kind: 'cyl', mat, r: hexR(g.af) * 0.95, h: Math.min(5, g.thread - 2), at: [0, -2 - Math.min(5, g.thread - 2) / 2, 0], seg: 6 },
    ]
  },
  ports: (p) => {
    const g = pick(GLANDS, p, 'size', 'M20')
    return [
      mech('stud', 'thread', `${str(p, 'size', 'M20')} × 1.5 thread`, [0, -g.thread, 0], DOWN, g.d),
      face('seat', 'Seat on the panel', [0, 0, 0], DOWN),
    ]
  },
  price: (p) => {
    const g = pick(GLANDS, p, 'size', 'M20')
    return str(p, 'material', 'nylon') === 'brass' ? g.brass : g.nylon
  },
  readouts: (p) => {
    const g = pick(GLANDS, p, 'size', 'M20')
    return [
      { label: 'Cable', value: g.cable },
      { label: 'Hole', value: `${g.d + 0.5} mm clearance` },
      { label: 'Seal', value: 'IP68' },
    ]
  },
}

/* ------------------------------------------------------------------ */

const ENCLOSURES = ['300x300x150', '300x400x200', '400x400x200', '400x500x200', '500x500x200', '400x600x250', '600x600x250', '600x800x300', '800x800x300', '800x1000x300', '1000x1200x300']

const encSize = (p: Params): [number, number, number] => {
  const [w, h, d] = str(p, 'size', '400x500x200').split('x').map((v) => parseInt(v, 10))
  return [w || 400, h || 500, d || 200]
}

const enclosure: PartDef = {
  id: 'enclosure-steel',
  name: 'Wall-mount steel enclosure',
  category: 'panel',
  blurb: 'IP66 control cabinet with a mounting plate and a hinged door',
  tags: [
    'enclosure', 'electrical enclosure', 'control cabinet', 'steel enclosure', 'wall mount enclosure', 'cabinet', 'panel enclosure', 'junction box',
    'electrical box', 'control panel', 'mounting plate', 'ip66', 'nema 4', 'rittal', 'ae enclosure',
  ],
  doc: {
    price: 179,
    description:
      'A powder-coated steel box with a removable galvanised mounting plate inside, which is what the DIN rails, duct and devices are fixed to. The door is hinged on the left with two quarter-turn locks.',
  },
  params: [
    { key: 'size', label: 'Width × height × depth', type: 'enum', default: '400x500x200', group: 'Enclosure', options: opts(ENCLOSURES, (v) => `${v.replace(/x/g, ' × ')} mm`) },
    { key: 'open', label: 'Door open', type: 'bool', default: false, group: 'Enclosure' },
  ],
  solids: (p) => {
    const [W, H, D] = encSize(p)
    const t = 1.5
    const open = bool(p, 'open', false)
    const plateZ = -D / 2 + t + 13.5
    const out: Solid[] = [
      { kind: 'box', mat: PAINTED, size: [W, H, t], at: [0, H / 2, -D / 2 + t / 2] },
      { kind: 'box', mat: PAINTED, size: [t, H, D - 2 - t], at: [-W / 2 + t / 2, H / 2, (t - 2) / 2] },
      { kind: 'box', mat: PAINTED, size: [t, H, D - 2 - t], at: [W / 2 - t / 2, H / 2, (t - 2) / 2] },
      { kind: 'box', mat: PAINTED, size: [W - 2 * t, t, D - 2 - t], at: [0, H - t / 2, (t - 2) / 2] },
      { kind: 'box', mat: PAINTED, size: [W - 2 * t, t, D - 2 - t], at: [0, t / 2, (t - 2) / 2] },
      { kind: 'box', mat: 'steel-zinc', size: [W - 50, H - 50, 3], at: [0, H / 2, plateZ] },
    ]
    const a = -100
    const rad = (a * Math.PI) / 180
    const doorAt: Vec3 = open ? [-W / 2 + (W / 2) * Math.cos(rad), H / 2, D / 2 - 1 - (W / 2) * Math.sin(rad)] : [0, H / 2, D / 2 - 1]
    const rot: Vec3 = [0, open ? a : 0, 0]
    out.push({ kind: 'box', mat: PAINTED, size: [W, H, 2], at: doorAt, rot, bevel: 0.8 })
    if (!open) {
      for (const y of [H * 0.25, H * 0.75]) {
        out.push({ kind: 'cyl', mat: BLACK, r: 8, h: 6, at: [W / 2 - 25, y, D / 2 + 3], rot: [90, 0, 0], seg: 18, noCollide: true })
        out.push({ kind: 'box', mat: 'steel', size: [3, 10, 1], at: [W / 2 - 25, y, D / 2 + 6.3], noCollide: true })
      }
    }
    for (const y of [H * 0.15, H * 0.85]) out.push({ kind: 'cyl', mat: 'steel', r: 4, h: 30, at: [-W / 2 - 2, y, D / 2 - 2], seg: 12, noCollide: true })
    return out
  },
  ports: (p) => {
    const [W, H, D] = encSize(p)
    void W
    return [
      face('plate', 'Mounting plate', [0, H / 2, -D / 2 + 1.5 + 15], FRONT),
      face('wall', 'Back, wall fixing', [0, H / 2, -D / 2], BACK),
      face('base', 'Underside, gland area', [0, 0, 0], DOWN),
      face('top', 'Top', [0, H, 0], UP),
    ]
  },
  price: (p) => {
    const [W, H, D] = encSize(p)
    return Math.round(45 + ((W * H) / 1e6) * 420 + D * 0.25)
  },
  readouts: (p) => {
    const [W, H, D] = encSize(p)
    return [
      { label: 'Outside', value: `${W} × ${H} × ${D} mm` },
      { label: 'Mounting plate', value: `${W - 50} × ${H - 50} mm, ${D - 40} mm of depth in front of it` },
      { label: 'Protection', value: 'IP66, NEMA 4' },
      { label: 'Steel', value: '1.5 mm body, 2 mm door, RAL 7035' },
    ]
  },
}

/* ================================================================== */
/* Motor                                                               */
/* ================================================================== */

interface Frame { H: number; D: number; E: number; A: number; B: number; C: number; L: number; AC: number; HD: number; bolt: number; mass: number }

/** IEC 60072 foot-mounted (B3) frames, aluminium. L is overall length with the shaft. */
const FRAMES: Record<string, Frame> = {
  '71': { H: 71, D: 14, E: 30, A: 112, B: 90, C: 45, L: 245, AC: 140, HD: 185, bolt: 6, mass: 6.5 },
  '80': { H: 80, D: 19, E: 40, A: 125, B: 100, C: 50, L: 285, AC: 158, HD: 210, bolt: 8, mass: 9.5 },
  '90S': { H: 90, D: 24, E: 50, A: 140, B: 100, C: 56, L: 310, AC: 178, HD: 232, bolt: 8, mass: 13 },
  '90L': { H: 90, D: 24, E: 50, A: 140, B: 125, C: 56, L: 335, AC: 178, HD: 232, bolt: 8, mass: 15.5 },
  '100L': { H: 100, D: 28, E: 60, A: 160, B: 140, C: 63, L: 380, AC: 198, HD: 255, bolt: 10, mass: 22 },
}

const MOTOR_KW: Record<string, { frame2: string; frame4: string; eff: number; pf: number; price: number }> = {
  '0.37': { frame2: '71', frame4: '71', eff: 0.73, pf: 0.72, price: 125 },
  '0.55': { frame2: '71', frame4: '80', eff: 0.775, pf: 0.74, price: 140 },
  '0.75': { frame2: '80', frame4: '80', eff: 0.8, pf: 0.76, price: 160 },
  '1.1': { frame2: '80', frame4: '90S', eff: 0.83, pf: 0.78, price: 195 },
  '1.5': { frame2: '90S', frame4: '90L', eff: 0.85, pf: 0.8, price: 225 },
  '2.2': { frame2: '90L', frame4: '100L', eff: 0.865, pf: 0.81, price: 285 },
}

function motorOf(p: Params): { kw: number; poles: number; rpm: number; frame: string; f: Frame; eff: number; pf: number; amps: number; torque: number; price: number } {
  const key = str(p, 'power', '0.75')
  const m = MOTOR_KW[key] ?? MOTOR_KW['0.75']
  const poles = str(p, 'poles', '4') === '2' ? 2 : 4
  const frame = poles === 2 ? m.frame2 : m.frame4
  const kw = parseFloat(key) || 0.75
  const rpm = poles === 2 ? 2850 : 1430
  const pf = poles === 2 ? m.pf + 0.05 : m.pf
  // Line current at 400 V in star.
  const amps = (kw * 1000) / (Math.sqrt(3) * 400 * m.eff * pf)
  return { kw, poles, rpm, frame, f: FRAMES[frame], eff: m.eff, pf, amps, torque: (9550 * kw) / rpm, price: m.price }
}

const inductionMotor: PartDef = {
  id: 'motor-induction',
  name: 'Three-phase induction motor',
  category: 'motion',
  blurb: 'IEC foot-mounted AC motor, 0.37 to 2.2 kW',
  tags: [
    'induction motor', 'three phase motor', 'ac motor', 'electric motor', 'motor', '3 phase motor', 'iec motor', 'asynchronous motor',
    'squirrel cage', 'ie3', 'b3', 'foot mount', '400v motor', 'kw motor', 'weg', 'abb', 'siemens',
  ],
  doc: {
    price: 160,
    description:
      'A totally enclosed, fan-cooled squirrel-cage motor on IEC feet, wired star for 400 V or delta for 230 V. Electrically each phase is a resistance to the star point drawing the rated current at 230 V, a single-phase equivalent: power factor and the starting surge are not modelled.',
  },
  params: [
    { key: 'power', label: 'Power', type: 'enum', default: '0.75', group: 'Motor', options: opts(Object.keys(MOTOR_KW), (v) => `${v} kW`) },
    { key: 'poles', label: 'Speed', type: 'enum', default: '4', group: 'Motor', options: [{ value: '4', label: '4-pole, 1430 rpm' }, { value: '2', label: '2-pole, 2850 rpm' }] },
    { key: 'load', label: 'Loaded to', type: 'number', unit: '%', default: 75, min: 0, max: 120, step: 5, group: 'Control' },
  ],
  solids: (p) => {
    const { f } = motorOf(p)
    const r = f.AC / 2
    const xR = -f.L / 2
    const xSh = f.L / 2 - f.E
    const Lb = f.L - f.E
    const cowl = Lb * 0.22
    const stator = Lb * 0.62
    const shield = Lb - cowl - stator
    const out: Solid[] = [
      { kind: 'cyl', mat: MOTOR, r: r * 0.96, h: cowl, at: [xR + cowl / 2, f.H, 0], rot: [0, 0, 90], seg: 32 },
      { kind: 'cyl', mat: HOLE, r: r * 0.8, h: 0.6, at: [xR - 0.2, f.H, 0], rot: [0, 0, 90], seg: 28, noCollide: true },
      { kind: 'cyl', mat: MOTOR, r: r * 0.86, h: stator, at: [xR + cowl + stator / 2, f.H, 0], rot: [0, 0, 90], seg: 32 },
      { kind: 'cyl', mat: MOTOR, r: r * 0.84, h: shield, at: [xSh - shield / 2, f.H, 0], rot: [0, 0, 90], seg: 32, chamfer: 4 },
      { kind: 'cyl', mat: 'steel', r: f.D / 2, h: f.E, at: [xSh + f.E / 2, f.H, 0], rot: [0, 0, 90], seg: 20, chamfer: 0.8 },
      { kind: 'box', mat: 'steel', size: [f.E * 0.7, 1.5, f.D * 0.32], at: [xSh + f.E * 0.45, f.H + f.D / 2, 0], noCollide: true },
    ]
    // Cooling fins round the stator.
    for (let k = 0; k < 6; k++) out.push({ kind: 'box', mat: MOTOR, size: [stator * 0.94, 2.5, f.AC], at: [xR + cowl + stator / 2, f.H, 0], rot: [k * 30, 0, 0] })
    // Cast feet, drilled for the foot bolts.
    const footH = f.H - f.AC * 0.3
    for (const fx of [xSh - f.C, xSh - f.C - f.B]) {
      out.push({ kind: 'box', mat: MOTOR, size: [30, footH, f.A + 26], at: [fx, footH / 2, 0], bevel: 1.5 })
      for (const s of [1, -1]) out.push({ kind: 'cyl', mat: HOLE, r: f.bolt * 0.6, h: 0.6, at: [fx, footH + 0.2, s * (f.A / 2)], seg: 12, noCollide: true })
    }
    // Terminal box on top.
    const tb = f.HD - (f.H + r) + 8
    const tbx = xR + cowl + stator * 0.62
    out.push({ kind: 'box', mat: MOTOR, size: [f.AC * 0.5, tb, f.AC * 0.55], at: [tbx, f.HD - tb / 2, 0], bevel: 3 })
    out.push({ kind: 'cyl', mat: 'nylon-black', r: 8, h: 10, at: [tbx, f.HD - tb * 0.45, f.AC * 0.275 + 4], rot: [90, 0, 0], seg: 6, noCollide: true })
    out.push({ kind: 'box', mat: 'alu-5052', size: [stator * 0.35, 24, 0.5], at: [xR + cowl + stator * 0.3, f.H + 6, r * 0.86 + 0.3], noCollide: true })
    return out
  },
  ports: (p) => {
    const { f, amps } = motorOf(p)
    const xSh = f.L / 2 - f.E
    const Lb = f.L - f.E
    const tbx = -f.L / 2 + Lb * 0.22 + Lb * 0.62 * 0.62
    const out: Port[] = [
      term('U1', 'U1', [tbx - 15, f.HD, -6], UP, 'passive', amps * 3),
      term('V1', 'V1', [tbx - 5, f.HD, -6], UP, 'passive', amps * 3),
      term('W1', 'W1', [tbx + 5, f.HD, -6], UP, 'passive', amps * 3),
      term('PE', 'PE, earth', [tbx + 15, f.HD, -6], UP, 'gnd', amps * 3),
      mech('stud', 'shaft', `${f.D} mm keyed shaft`, [f.L / 2, f.H, 0], RIGHT, f.D),
    ]
    let i = 0
    for (const fx of [xSh - f.C, xSh - f.C - f.B]) {
      for (const s of [1, -1]) out.push(mech('hole', `foot${i++}`, `Foot, M${f.bolt}`, [fx, 0, s * (f.A / 2)], DOWN, f.bolt, 'feet'))
    }
    return out
  },
  electrical: {
    devices: (p) => {
      const { amps } = motorOf(p)
      // No-load current is about two fifths of full load on a motor this size.
      const i = amps * (0.4 + 0.6 * (num(p, 'load', 75) / 100))
      const r = 230 / Math.max(i, 0.01)
      return [res('U1', '#star', r), res('V1', '#star', r), res('W1', '#star', r), res('PE', '#star', 2e6)]
    },
    limits: { vmax: 440 },
  },
  mass: (p) => motorOf(p).f.mass * 1000,
  price: (p) => motorOf(p).price,
  readouts: (p) => {
    const m = motorOf(p)
    return [
      { label: 'Rated', value: `${m.kw} kW, ${m.rpm} rpm, ${m.poles}-pole` },
      { label: 'Current', value: `${m.amps.toFixed(2)} A at 400 V star, ${(m.amps * Math.sqrt(3)).toFixed(2)} A at 230 V delta` },
      { label: 'Torque', value: `${m.torque.toFixed(2)} Nm rated, about ${(m.torque * 2.3).toFixed(1)} Nm to start` },
      { label: 'Starting current', value: `About ${(m.amps * 6.5).toFixed(1)} A direct on line at 400 V` },
      { label: 'Frame', value: `IEC ${m.frame} B3, shaft ${m.f.D} × ${m.f.E} mm, feet ${m.f.A} × ${m.f.B} mm` },
      { label: 'Efficiency', value: `${Math.round(m.eff * 1000) / 10} %, IE3 class, IP55` },
    ]
  },
}

/* ================================================================== */
/* Gearboxes and couplings                                             */
/* ================================================================== */

interface Worm { S: number; T: number; hub: number; a: number; bore: number; inBore: number; flange: string; torque: number; mount: number; mass: number; price: number }

/** NMRV-class worm reducers by centre distance. S is the housing, T its thickness, hub the output hollow shaft. */
const WORMS: Record<string, Worm> = {
  '030': { S: 80, T: 56, hub: 63, a: 30, bore: 14, inBore: 11, flange: 'IEC 63 B14', torque: 21, mount: 6, mass: 1.2, price: 55 },
  '040': { S: 100, T: 71, hub: 78, a: 40, bore: 18, inBore: 14, flange: 'IEC 71 B14', torque: 45, mount: 6, mass: 2.3, price: 75 },
  '050': { S: 120, T: 85, hub: 92, a: 50, bore: 25, inBore: 19, flange: 'IEC 80 B14', torque: 84, mount: 8, mass: 3.5, price: 105 },
  '063': { S: 144, T: 103, hub: 112, a: 63, bore: 25, inBore: 24, flange: 'IEC 90 B14', torque: 160, mount: 8, mass: 6.2, price: 160 },
  '075': { S: 172, T: 112, hub: 120, a: 75, bore: 28, inBore: 24, flange: 'IEC 90 B5', torque: 230, mount: 8, mass: 9, price: 230 },
  '090': { S: 206, T: 130, hub: 140, a: 90, bore: 35, inBore: 28, flange: 'IEC 100 B5', torque: 410, mount: 10, mass: 13, price: 320 },
}
const WORM_RATIOS: Record<string, { eff: number; k: number }> = {
  '5': { eff: 0.87, k: 0.55 }, '7.5': { eff: 0.85, k: 0.65 }, '10': { eff: 0.84, k: 0.75 }, '15': { eff: 0.8, k: 0.85 },
  '20': { eff: 0.77, k: 0.95 }, '25': { eff: 0.74, k: 1 }, '30': { eff: 0.71, k: 1 }, '40': { eff: 0.67, k: 0.95 },
  '50': { eff: 0.62, k: 0.9 }, '60': { eff: 0.59, k: 0.85 }, '80': { eff: 0.53, k: 0.7 }, '100': { eff: 0.48, k: 0.6 },
}

const wormGearbox: PartDef = {
  id: 'gearbox-worm',
  name: 'Worm gearbox',
  category: 'motion',
  blurb: 'Right-angle reducer with a hollow output, NMRV class',
  tags: [
    'worm gearbox', 'gearbox', 'worm gear', 'gear reducer', 'speed reducer', 'reducer', 'right angle gearbox', 'nmrv', 'worm reducer',
    'reduction gearbox', 'gear box', 'hollow shaft', 'gearmotor', 'motovario', 'conveyor drive',
  ],
  doc: {
    price: 75,
    description:
      'A worm and wheel in an aluminium housing: an IEC motor bolts to the flange, the machine shaft goes through the hollow output. High ratios are cheap but lossy, and above about 50:1 it resists being driven backwards, which is not the same as a brake.',
  },
  params: [
    { key: 'size', label: 'Size', type: 'enum', default: '040', group: 'Gearbox', options: Object.entries(WORMS).map(([v, w]) => ({ value: v, label: `${v}, ${w.flange}` })) },
    { key: 'ratio', label: 'Ratio', type: 'enum', default: '30', group: 'Gearbox', options: opts(Object.keys(WORM_RATIOS), (v) => `${v}:1`) },
  ],
  solids: (p) => {
    const w = pick(WORMS, p, 'size', '040')
    const wy = w.S / 2 + w.a * 0.25
    const hubR = w.bore / 2 + w.S * 0.1
    return [
      { kind: 'box', mat: GEAR_BLUE, size: [w.S, w.S, w.T], at: [0, w.S / 2, 0], bevel: w.S * 0.08 },
      { kind: 'cyl', mat: GEAR_BLUE, r: hubR, h: w.hub, at: [0, w.S / 2, 0], rot: [90, 0, 0], seg: 28, chamfer: 1.5 },
      { kind: 'cyl', mat: HOLE, r: w.bore / 2, h: w.hub + 0.4, at: [0, w.S / 2, 0], rot: [90, 0, 0], seg: 20, noCollide: true },
      { kind: 'cyl', mat: GEAR_BLUE, r: w.S * 0.22, h: w.S * 1.05, at: [-w.S * 0.025, wy, 0], rot: [0, 0, 90], seg: 24 },
      // Motor flange on the input side.
      { kind: 'cyl', mat: CAST, r: w.S * 0.38, h: w.S * 0.3, at: [-w.S / 2 - w.S * 0.15, wy, 0], rot: [0, 0, 90], seg: 32, chamfer: 2 },
      { kind: 'cyl', mat: HOLE, r: w.inBore / 2, h: 0.6, at: [-w.S / 2 - w.S * 0.3 - 0.2, wy, 0], rot: [0, 0, 90], seg: 16, noCollide: true },
      { kind: 'cyl', mat: 'steel', r: 4, h: 3, at: [w.S / 2 + 0.6, w.S * 0.82, 0], rot: [0, 0, 90], seg: 6, noCollide: true },
    ]
  },
  ports: (p) => {
    const w = pick(WORMS, p, 'size', '040')
    const wy = w.S / 2 + w.a * 0.25
    const out: Port[] = [
      mech('hole', 'input', `Motor bore ${w.inBore} mm, ${w.flange}`, [-w.S / 2 - w.S * 0.3, wy, 0], LEFT, w.inBore),
      mech('hole', 'out-a', `Hollow output, ${w.bore} mm`, [0, w.S / 2, w.hub / 2], FRONT, w.bore),
      mech('hole', 'out-b', `Hollow output, ${w.bore} mm`, [0, w.S / 2, -w.hub / 2], BACK, w.bore),
    ]
    let i = 0
    for (const sx of [1, -1]) for (const sz of [1, -1]) out.push(mech('thread', `base${i++}`, `M${w.mount} base fixing`, [sx * w.S * 0.35, 0, sz * w.T * 0.3], DOWN, w.mount, 'base'))
    return out
  },
  mass: (p) => pick(WORMS, p, 'size', '040').mass * 1000,
  price: (p) => pick(WORMS, p, 'size', '040').price,
  readouts: (p) => {
    const w = pick(WORMS, p, 'size', '040')
    const i = parseFloat(str(p, 'ratio', '30')) || 30
    const r = pick(WORM_RATIOS, p, 'ratio', '30')
    const t = w.torque * r.k
    const n2 = 1400 / i
    return [
      { label: 'Ratio', value: `${i}:1, ${n2.toFixed(1)} rpm out from a 1400 rpm motor` },
      { label: 'Rated output torque', value: `${Math.round(t)} Nm` },
      { label: 'Efficiency', value: `About ${Math.round(r.eff * 100)} %` },
      { label: 'Motor needed for that', value: `${((t * n2) / 9550 / r.eff).toFixed(2)} kW` },
      { label: 'Back-driving', value: i >= 50 ? 'Resists it, but is not a brake' : 'Back-drives' },
      { label: 'Output', value: `Hollow shaft ${w.bore} mm, ${w.flange} motor flange` },
    ]
  },
}

/* ------------------------------------------------------------------ */

interface Planet { f: number; bodyR: number; L1: number; L2: number; shaft: number; shaftL: number; inBore: number; adapter: number; pcd: number; screw: number; torque: number; nmax: number; mass: number; price: number; motor: string }

/** Inline servo planetary reducers by square flange size. */
const PLANETS: Record<string, Planet> = {
  '60': { f: 60, bodyR: 31, L1: 58, L2: 82, shaft: 14, shaftL: 25, inBore: 14, adapter: 28, pcd: 70, screw: 5, torque: 28, nmax: 6000, mass: 1.1, price: 175, motor: '60 mm servo, 200 to 400 W' },
  '90': { f: 90, bodyR: 46, L1: 80, L2: 112, shaft: 20, shaftL: 40, inBore: 19, adapter: 38, pcd: 100, screw: 6, torque: 85, nmax: 5000, mass: 3, price: 275, motor: '80 mm servo, 750 W' },
  '120': { f: 120, bodyR: 61, L1: 102, L2: 140, shaft: 25, shaftL: 50, inBore: 22, adapter: 46, pcd: 130, screw: 8, torque: 200, nmax: 4000, mass: 6.2, price: 410, motor: '130 mm servo, 1 to 1.5 kW' },
}
const PLANET_RATIOS = ['3', '4', '5', '7', '10', '15', '20', '25', '30', '40', '50', '70', '100']

function planetOf(p: Params): { g: Planet; i: number; stages: number; len: number; total: number; torque: number } {
  const g = pick(PLANETS, p, 'frame', '90')
  const i = parseInt(str(p, 'ratio', '10'), 10) || 10
  const stages = i <= 10 ? 1 : 2
  const len = stages === 1 ? g.L1 : g.L2
  const k = i === 3 ? 0.75 : i === 4 ? 0.9 : i === 10 || i === 100 ? 0.75 : 1
  return { g, i, stages, len, total: g.adapter + len + g.shaftL, torque: g.torque * k }
}

const planetaryGearbox: PartDef = {
  id: 'gearbox-planetary',
  name: 'Planetary gearbox',
  category: 'motion',
  blurb: 'Inline servo reducer, low backlash, 60 to 120 mm frames',
  tags: [
    'planetary gearbox', 'gearbox', 'planetary', 'servo gearbox', 'gear reducer', 'speed reducer', 'reducer', 'precision gearbox', 'inline gearbox',
    'epicyclic', 'gearhead', 'gear head', 'stepper gearbox', 'neugart', 'apex', 'wittenstein',
  ],
  doc: {
    price: 275,
    description:
      'Sun, planets and ring in a short steel body, with an adapter plate for the motor flange and a keyed output shaft. One stage up to 10:1, two stages beyond. Chosen for stiffness and low backlash where a servo has to hold a position.',
  },
  params: [
    { key: 'frame', label: 'Frame', type: 'enum', default: '90', group: 'Gearbox', options: Object.entries(PLANETS).map(([v, g]) => ({ value: v, label: `${v} mm, for a ${g.motor}` })) },
    { key: 'ratio', label: 'Ratio', type: 'enum', default: '10', group: 'Gearbox', options: opts(PLANET_RATIOS, (v) => `${v}:1`) },
  ],
  solids: (p) => {
    const { g, len, total } = planetOf(p)
    const x0 = -total / 2
    const fl = g.f * 0.15
    const y = g.f / 2
    return [
      { kind: 'box', mat: ANODISED, size: [g.adapter, g.f, g.f], at: [x0 + g.adapter / 2, y, 0], bevel: 2 },
      { kind: 'cyl', mat: { color: '#2A2E34', metal: 0.6, rough: 0.4, density: 7.85, name: 'Black oxide steel' }, r: g.bodyR, h: len - fl, at: [x0 + g.adapter + (len - fl) / 2, y, 0], rot: [0, 0, 90], seg: 32, chamfer: 1.5 },
      { kind: 'box', mat: ANODISED, size: [fl, g.f, g.f], at: [x0 + g.adapter + len - fl / 2, y, 0], bevel: 2 },
      { kind: 'cyl', mat: 'steel', r: g.shaft / 2, h: g.shaftL, at: [total / 2 - g.shaftL / 2, y, 0], rot: [0, 0, 90], seg: 20, chamfer: 0.8 },
      { kind: 'box', mat: 'steel', size: [g.shaftL * 0.7, 1.5, g.shaft * 0.32], at: [total / 2 - g.shaftL * 0.45, y + g.shaft / 2, 0], noCollide: true },
      { kind: 'cyl', mat: HOLE, r: g.inBore / 2, h: 0.6, at: [x0 - 0.2, y, 0], rot: [0, 0, 90], seg: 16, noCollide: true },
    ]
  },
  ports: (p) => {
    const { g, total } = planetOf(p)
    const y = g.f / 2
    const xf = total / 2 - g.shaftL
    const out: Port[] = [
      mech('hole', 'input', `Motor shaft ${g.inBore} mm`, [-total / 2, y, 0], LEFT, g.inBore),
      face('motor', 'Motor flange', [-total / 2, y, 0], LEFT),
      mech('stud', 'shaft', `${g.shaft} mm keyed shaft`, [total / 2, y, 0], RIGHT, g.shaft),
      face('flange', 'Output flange', [xf, y, 0], RIGHT),
    ]
    const r = (g.pcd / 2) * Math.SQRT1_2
    let i = 0
    for (const sy of [1, -1]) for (const sz of [1, -1]) out.push(mech('hole', `fix${i++}`, `M${g.screw} through hole`, [xf, y + sy * r, sz * r], RIGHT, g.screw, 'flange'))
    return out
  },
  mass: (p) => {
    const { g, stages } = planetOf(p)
    return g.mass * (stages === 2 ? 1.3 : 1) * 1000
  },
  price: (p) => {
    const { g, stages } = planetOf(p)
    return Math.round(g.price * (stages === 2 ? 1.25 : 1))
  },
  readouts: (p) => {
    const { g, i, stages, torque } = planetOf(p)
    return [
      { label: 'Ratio', value: `${i}:1, ${stages === 1 ? 'one stage' : 'two stages'}` },
      { label: 'Rated output torque', value: `${Math.round(torque)} Nm` },
      { label: 'Output speed', value: `${Math.round(3000 / i)} rpm from a 3000 rpm servo` },
      { label: 'Backlash', value: `${stages === 1 ? 8 : 12} arcmin or less` },
      { label: 'Efficiency', value: `${stages === 1 ? 97 : 94} %` },
      { label: 'Input', value: `${g.inBore} mm bore for a ${g.motor}, ${g.nmax} rpm max` },
    ]
  },
}

/* ------------------------------------------------------------------ */

const JAWS: Record<string, { od: number; len: number; maxBore: number; torque: number; price: number }> = {
  L050: { od: 27.4, len: 43.4, maxBore: 16, torque: 3, price: 22 },
  L070: { od: 34.5, len: 51.6, maxBore: 19, torque: 4.9, price: 26 },
  L075: { od: 44.5, len: 54.4, maxBore: 22, torque: 10.2, price: 32 },
  L090: { od: 53.8, len: 54.4, maxBore: 24, torque: 16.3, price: 38 },
  L095: { od: 53.8, len: 63.5, maxBore: 28, torque: 21.9, price: 44 },
  L100: { od: 64.5, len: 88.9, maxBore: 35, torque: 47, price: 62 },
  L110: { od: 84.1, len: 108, maxBore: 42, torque: 89.5, price: 95 },
}

const jawBores = (p: Params): [number, number] => {
  const j = pick(JAWS, p, 'size', 'L075')
  return [Math.min(num(p, 'boreA', 14), j.maxBore), Math.min(num(p, 'boreB', 19), j.maxBore)]
}

const jawCoupling: PartDef = {
  id: 'coupling-jaw',
  name: 'Jaw coupling',
  category: 'motion',
  blurb: 'Two iron hubs and an elastomer spider, L-type sizes',
  tags: [
    'jaw coupling', 'jaw', 'coupling', 'shaft coupling', 'flexible coupling', 'spider coupling', 'motor coupling', 'elastomer coupling',
    'l-type', 'lovejoy', 'rotex', 'ktr', 'coupler', 'l075', 'l100',
  ],
  doc: {
    price: 32,
    description:
      'Joins a motor or gearbox shaft to a pump, screw or roller. The spider between the jaws takes up a little misalignment and damps shock, and if it fails the jaws still drive, which is why it is the default industrial coupling.',
  },
  params: [
    { key: 'size', label: 'Size', type: 'enum', default: 'L075', group: 'Coupling', options: Object.entries(JAWS).map(([v, j]) => ({ value: v, label: `${v}, up to ${j.maxBore} mm` })) },
    { key: 'boreA', label: 'Bore A', type: 'number', unit: 'mm', default: 14, min: 6, max: 42, step: 1, group: 'Coupling' },
    { key: 'boreB', label: 'Bore B', type: 'number', unit: 'mm', default: 19, min: 6, max: 42, step: 1, group: 'Coupling' },
  ],
  solids: (p) => {
    const j = pick(JAWS, p, 'size', 'L075')
    const [a, b] = jawBores(p)
    const r = j.od / 2
    const gap = j.len * 0.2
    const hub = (j.len - gap) / 2
    const out: Solid[] = [
      { kind: 'cyl', mat: SPIDER, r: r * 0.9, h: gap, at: [0, r, 0], rot: [0, 0, 90], seg: 24 },
    ]
    for (const [s, bore] of [[-1, a], [1, b]] as const) {
      out.push({ kind: 'cyl', mat: IRON, r, h: hub, at: [s * (gap / 2 + hub / 2), r, 0], rot: [0, 0, 90], seg: 28, chamfer: 0.8 })
      out.push({ kind: 'cyl', mat: HOLE, r: bore / 2, h: 0.6, at: [s * (j.len / 2 + 0.1), r, 0], rot: [0, 0, 90], seg: 18, noCollide: true })
      out.push({ kind: 'cyl', mat: 'steel', r: Math.max(1.5, r * 0.08), h: 1, at: [s * (gap / 2 + hub / 2), r * 2 + 0.3, 0], seg: 8, noCollide: true })
      // Three jaws reaching into the spider, offset by 60 degrees between hubs.
      for (let k = 0; k < 3; k++) {
        const ang = k * 120 + (s > 0 ? 60 : 0)
        const t = (ang * Math.PI) / 180
        out.push({ kind: 'box', mat: IRON, size: [gap, r * 0.5, r * 0.55], at: [0, r + Math.cos(t) * r * 0.55, Math.sin(t) * r * 0.55], rot: [ang, 0, 0], noCollide: true })
      }
    }
    return out
  },
  ports: (p) => {
    const j = pick(JAWS, p, 'size', 'L075')
    const [a, b] = jawBores(p)
    return [
      mech('hole', 'a', `${a} mm bore`, [-j.len / 2, j.od / 2, 0], LEFT, a),
      mech('hole', 'b', `${b} mm bore`, [j.len / 2, j.od / 2, 0], RIGHT, b),
    ]
  },
  mass: (p) => {
    const j = pick(JAWS, p, 'size', 'L075')
    // Iron hubs, less their bores.
    return Math.PI * (j.od / 2) ** 2 * j.len * 0.8 * 0.0073 * 0.8
  },
  price: (p) => pick(JAWS, p, 'size', 'L075').price,
  readouts: (p) => {
    const j = pick(JAWS, p, 'size', 'L075')
    const [a, b] = jawBores(p)
    const asked = Math.max(num(p, 'boreA', 14), num(p, 'boreB', 19))
    return [
      { label: 'Bores', value: `${a} mm to ${b} mm${asked > j.maxBore ? `, limited to ${j.maxBore} mm` : ''}` },
      { label: 'Rated torque', value: `${j.torque} Nm with an NBR spider` },
      { label: 'Misalignment', value: '1 degree angular, 0.38 mm parallel' },
      { label: 'Size', value: `${j.od} mm across, ${j.len} mm long` },
    ]
  },
}

/* ================================================================== */
/* Pneumatics                                                          */
/* ================================================================== */

interface Iso15552 { e: number; rod: number; kk: string; kkD: number; port: string; base: number; wh: number; a: number; rt: number; tg: number; mass0: number; massMm: number; price0: number; priceMm: number }

/** ISO 15552 profile cylinders. base is body length at zero stroke, wh the rod projection, a its thread length. */
const ISO15552: Record<string, Iso15552> = {
  '32': { e: 45, rod: 12, kk: 'M10 × 1.25', kkD: 10, port: 'g1/8', base: 94, wh: 26, a: 22, rt: 6, tg: 32.5, mass0: 0.47, massMm: 0.0026, price0: 55, priceMm: 0.06 },
  '40': { e: 54, rod: 16, kk: 'M12 × 1.25', kkD: 12, port: 'g1/4', base: 105, wh: 30, a: 24, rt: 6, tg: 38, mass0: 0.75, massMm: 0.0034, price0: 65, priceMm: 0.07 },
  '50': { e: 64, rod: 20, kk: 'M16 × 1.5', kkD: 16, port: 'g1/4', base: 106, wh: 37, a: 32, rt: 8, tg: 46.5, mass0: 1.1, massMm: 0.0048, price0: 80, priceMm: 0.09 },
  '63': { e: 75, rod: 20, kk: 'M16 × 1.5', kkD: 16, port: 'g3/8', base: 121, wh: 37, a: 32, rt: 8, tg: 56.5, mass0: 1.6, massMm: 0.0055, price0: 100, priceMm: 0.11 },
  '80': { e: 93, rod: 25, kk: 'M20 × 1.5', kkD: 20, port: 'g3/8', base: 128, wh: 46, a: 40, rt: 10, tg: 72, mass0: 2.6, massMm: 0.0078, price0: 140, priceMm: 0.14 },
  '100': { e: 110, rod: 25, kk: 'M20 × 1.5', kkD: 20, port: 'g1/2', base: 138, wh: 51, a: 40, rt: 10, tg: 89, mass0: 3.9, massMm: 0.0095, price0: 180, priceMm: 0.17 },
  '125': { e: 134, rod: 32, kk: 'M27 × 2', kkD: 27, port: 'g1/2', base: 160, wh: 65, a: 54, rt: 12, tg: 110, mass0: 6.9, massMm: 0.014, price0: 260, priceMm: 0.24 },
}

function cylinderReadouts(bore: number, rod: number, stroke: number, port: string, kk: string): { label: string; value: string }[] {
  const push = force6(bore)
  const pull = force6(bore, rod)
  return [
    { label: 'Push at 6 bar', value: `${Math.round(push)} N theoretical, about ${Math.round(push * 0.9)} N usable` },
    { label: 'Pull at 6 bar', value: `${Math.round(pull)} N` },
    { label: 'Air per cycle', value: `${airPerCycle(bore, rod, stroke).toFixed(2)} litres of free air, out and back` },
    { label: 'Ports', value: `${AIR[port]?.label ?? port}, rod thread ${kk}` },
  ]
}

const cylinderIso: PartDef = {
  id: 'cylinder-iso15552',
  name: 'Pneumatic cylinder, ISO 15552',
  category: 'motion',
  blurb: 'Double-acting profile cylinder, 32 to 125 mm bore',
  tags: [
    'pneumatic cylinder', 'pneumatic', 'cylinder', 'air cylinder', 'pneumatic actuator', 'iso 15552', 'iso cylinder', 'profile cylinder',
    'double acting cylinder', 'air ram', 'linear actuator', 'dsbc', 'dnc', 'cp96', 'festo', 'smc',
  ],
  doc: {
    price: 89,
    description:
      'The standard industrial air cylinder: an aluminium profile with sensor slots, cushioned end caps and mounting threads on an ISO 15552 square, so a cylinder from any maker fits the same brackets. Air into the rear port pushes, into the front port pulls.',
  },
  params: [
    { key: 'bore', label: 'Bore', type: 'enum', default: '50', group: 'Cylinder', options: opts(Object.keys(ISO15552), (v) => `${v} mm`) },
    { key: 'stroke', label: 'Stroke', type: 'number', unit: 'mm', default: 100, min: 10, max: 1000, step: 5, group: 'Cylinder' },
    { key: 'extended', label: 'Rod out', type: 'bool', default: false, group: 'Control' },
  ],
  solids: (p) => {
    const c = pick(ISO15552, p, 'bore', '50')
    const stroke = num(p, 'stroke', 100)
    const body = c.base + stroke
    const cap = c.base * 0.2
    const y = c.e / 2
    const out = bool(p, 'extended', false) ? stroke : 0
    const x1 = body / 2
    const solids: Solid[] = [
      { kind: 'box', mat: ANODISED, size: [cap, c.e, c.e], at: [-body / 2 + cap / 2, y, 0], bevel: c.e * 0.08 },
      { kind: 'box', mat: ANODISED, size: [cap, c.e, c.e], at: [body / 2 - cap / 2, y, 0], bevel: c.e * 0.08 },
      { kind: 'box', mat: ANODISED, size: [body - 2 * cap, c.e * 0.94, c.e * 0.94], at: [0, y, 0], bevel: c.e * 0.06 },
      { kind: 'cyl', mat: CHROME, r: c.rod / 2, h: c.wh + out, at: [x1 + (c.wh + out) / 2, y, 0], rot: [0, 0, 90], seg: 20 },
      { kind: 'cyl', mat: 'steel', r: c.kkD / 2, h: c.a, at: [x1 + c.wh + out + c.a / 2, y, 0], rot: [0, 0, 90], seg: 16 },
      { kind: 'cyl', mat: CAST, r: c.rod * 0.95, h: 4, at: [x1 + 2, y, 0], rot: [0, 0, 90], seg: 20 },
    ]
    // Sensor slots along the profile, and the port holes.
    for (const s of [1, -1]) solids.push({ kind: 'box', mat: HOLE, size: [body - 2 * cap - 4, 4, 0.6], at: [0, y + s * c.e * 0.3, c.e * 0.47 + 0.1], noCollide: true })
    for (const x of [-body / 2 + cap / 2, body / 2 - cap / 2]) solids.push({ kind: 'cyl', mat: HOLE, r: (AIR[c.port]?.d ?? 10) * 0.4, h: 0.6, at: [x, c.e + 0.1, 0], seg: 14, noCollide: true })
    return solids
  },
  ports: (p) => {
    const c = pick(ISO15552, p, 'bore', '50')
    const stroke = num(p, 'stroke', 100)
    const body = c.base + stroke
    const cap = c.base * 0.2
    const y = c.e / 2
    const out = bool(p, 'extended', false) ? stroke : 0
    const ports: Port[] = [
      airPort('air-rear', 'Rear port, pushes the rod out', [-body / 2 + cap / 2, c.e, 0], UP, c.port),
      airPort('air-front', 'Front port, pulls the rod in', [body / 2 - cap / 2, c.e, 0], UP, c.port),
      mech('stud', 'rod', `Rod end, ${c.kk}`, [body / 2 + c.wh + out + c.a, y, 0], RIGHT, c.kkD),
    ]
    let i = 0
    for (const [x, dir, g] of [[-body / 2, LEFT, 'rear'], [body / 2, RIGHT, 'front']] as const) {
      for (const sy of [1, -1]) for (const sz of [1, -1]) ports.push(mech('thread', `mount${i++}`, `M${c.rt} ${g} mounting thread`, [x, y + (sy * c.tg) / 2, (sz * c.tg) / 2], dir, c.rt, g))
    }
    return ports
  },
  mass: (p) => {
    const c = pick(ISO15552, p, 'bore', '50')
    return (c.mass0 + c.massMm * num(p, 'stroke', 100)) * 1000
  },
  price: (p) => {
    const c = pick(ISO15552, p, 'bore', '50')
    return Math.round(c.price0 + c.priceMm * num(p, 'stroke', 100))
  },
  readouts: (p) => {
    const c = pick(ISO15552, p, 'bore', '50')
    const bore = parseInt(str(p, 'bore', '50'), 10) || 50
    const stroke = num(p, 'stroke', 100)
    return [
      { label: 'Bore × stroke', value: `${bore} × ${stroke} mm` },
      ...cylinderReadouts(bore, c.rod, stroke, c.port, c.kk),
      { label: 'Mounting', value: `4 × M${c.rt} each end on a ${c.tg} mm square` },
    ]
  },
}

/* ------------------------------------------------------------------ */

interface Iso6432 { od: number; capL: number; rod: number; kk: string; kkD: number; neckD: number; neckL: number; nutAF: number; port: string; base: number; rodOut: number; mass0: number; massMm: number; price0: number; priceMm: number }

/** ISO 6432 round cylinders. base is body length at zero stroke without the threaded neck. */
const ISO6432: Record<string, Iso6432> = {
  '8': { od: 10, capL: 10, rod: 4, kk: 'M4', kkD: 4, neckD: 12, neckL: 12, nutAF: 19, port: 'm5', base: 46, rodOut: 16, mass0: 30, massMm: 0.15, price0: 18, priceMm: 0.03 },
  '10': { od: 12, capL: 10, rod: 4, kk: 'M4', kkD: 4, neckD: 12, neckL: 12, nutAF: 19, port: 'm5', base: 46, rodOut: 16, mass0: 40, massMm: 0.2, price0: 19, priceMm: 0.03 },
  '12': { od: 14, capL: 11, rod: 6, kk: 'M6', kkD: 6, neckD: 16, neckL: 16, nutAF: 24, port: 'm5', base: 50, rodOut: 20, mass0: 70, massMm: 0.28, price0: 21, priceMm: 0.035 },
  '16': { od: 18, capL: 12, rod: 6, kk: 'M6', kkD: 6, neckD: 16, neckL: 16, nutAF: 24, port: 'm5', base: 56, rodOut: 20, mass0: 90, massMm: 0.32, price0: 23, priceMm: 0.04 },
  '20': { od: 22, capL: 14, rod: 8, kk: 'M8', kkD: 8, neckD: 22, neckL: 20, nutAF: 32, port: 'g1/8', base: 68, rodOut: 24, mass0: 180, massMm: 0.55, price0: 29, priceMm: 0.05 },
  '25': { od: 27, capL: 15, rod: 10, kk: 'M10 × 1.25', kkD: 10, neckD: 22, neckL: 22, nutAF: 32, port: 'g1/8', base: 69, rodOut: 28, mass0: 250, massMm: 0.75, price0: 33, priceMm: 0.06 },
}

function roundCyl(p: Params): { c: Iso6432; stroke: number; out: number; cap: number; ax: number; x0: number; x1: number; tail: number } {
  const c = pick(ISO6432, p, 'bore', '16')
  const stroke = num(p, 'stroke', 50)
  const body = c.base + stroke
  const tail = c.neckL * 0.7
  // Overall, rod in: rear spigot, body, front neck, rod.
  const total = tail + body + c.neckL + c.rodOut
  const x0 = -total / 2 + tail
  return { c, stroke, out: bool(p, 'extended', false) ? stroke : 0, cap: Math.max(c.od + 2, c.neckD + 2) / 2, ax: hexR(c.nutAF), x0, x1: x0 + body, tail }
}

const cylinderRound: PartDef = {
  id: 'cylinder-iso6432',
  name: 'Round pneumatic cylinder, ISO 6432',
  category: 'motion',
  blurb: 'Stainless mini cylinder, 8 to 25 mm bore',
  tags: [
    'round cylinder', 'pneumatic', 'cylinder', 'pneumatic cylinder', 'mini cylinder', 'iso 6432', 'air cylinder', 'compact cylinder',
    'pen cylinder', 'pneumatic actuator', 'stainless cylinder', 'dsnu', 'cj2', 'festo', 'smc',
  ],
  doc: {
    price: 25,
    description:
      'A small double-acting cylinder with a stainless barrel, held by the threaded neck through a bracket and a nut. For light pushing, clamping and sorting where a profile cylinder is too big.',
  },
  params: [
    { key: 'bore', label: 'Bore', type: 'enum', default: '16', group: 'Cylinder', options: opts(Object.keys(ISO6432), (v) => `${v} mm`) },
    { key: 'stroke', label: 'Stroke', type: 'number', unit: 'mm', default: 50, min: 10, max: 500, step: 5, group: 'Cylinder' },
    { key: 'extended', label: 'Rod out', type: 'bool', default: false, group: 'Control' },
  ],
  solids: (p) => {
    const { c, out, cap, ax, x0, x1, tail } = roundCyl(p)
    const capL = c.capL
    return [
      { kind: 'cyl', mat: 'stainless-304', r: c.od / 2, h: x1 - x0 - 2 * capL, at: [(x0 + x1) / 2, ax, 0], rot: [0, 0, 90], seg: 24 },
      { kind: 'cyl', mat: CAST, r: cap, h: capL, at: [x0 + capL / 2, ax, 0], rot: [0, 0, 90], seg: 24, chamfer: 0.8 },
      { kind: 'cyl', mat: CAST, r: cap, h: capL, at: [x1 - capL / 2, ax, 0], rot: [0, 0, 90], seg: 24, chamfer: 0.8 },
      { kind: 'cyl', mat: CAST, r: c.neckD / 2, h: tail, at: [x0 - tail / 2, ax, 0], rot: [0, 0, 90], seg: 20 },
      { kind: 'cyl', mat: CAST, r: c.neckD / 2, h: c.neckL, at: [x1 + c.neckL / 2, ax, 0], rot: [0, 0, 90], seg: 20 },
      { kind: 'cyl', mat: 'steel-zinc', r: ax, h: c.neckL * 0.3, at: [x1 + c.neckL * 0.7, ax, 0], rot: [0, 0, 90], seg: 6 },
      { kind: 'cyl', mat: 'stainless-304', r: c.rod / 2, h: c.rodOut + out, at: [x1 + c.neckL + (c.rodOut + out) / 2, ax, 0], rot: [0, 0, 90], seg: 16 },
      ...[x0 + capL / 2, x1 - capL / 2].map((x): Solid => ({ kind: 'cyl', mat: HOLE, r: (AIR[c.port]?.d ?? 5) * 0.4, h: 0.6, at: [x, ax + cap + 0.1, 0], seg: 12, noCollide: true })),
    ]
  },
  ports: (p) => {
    const { c, out, cap, ax, x0, x1, tail } = roundCyl(p)
    return [
      airPort('air-rear', 'Rear port, pushes the rod out', [x0 + c.capL / 2, ax + cap, 0], UP, c.port),
      airPort('air-front', 'Front port, pulls the rod in', [x1 - c.capL / 2, ax + cap, 0], UP, c.port),
      mech('stud', 'rod', `Rod end, ${c.kk}`, [x1 + c.neckL + c.rodOut + out, ax, 0], RIGHT, c.kkD),
      mech('stud', 'neck', `Mounting neck, M${c.neckD}`, [x1 + c.neckL, ax, 0], RIGHT, c.neckD),
      mech('stud', 'tail', `Rear spigot, M${c.neckD}`, [x0 - tail, ax, 0], LEFT, c.neckD),
    ]
  },
  mass: (p) => {
    const { c, stroke } = roundCyl(p)
    return c.mass0 + c.massMm * stroke
  },
  price: (p) => {
    const { c, stroke } = roundCyl(p)
    return Math.round(c.price0 + c.priceMm * stroke)
  },
  readouts: (p) => {
    const { c, stroke } = roundCyl(p)
    const bore = parseInt(str(p, 'bore', '16'), 10) || 16
    return [
      { label: 'Bore × stroke', value: `${bore} × ${stroke} mm` },
      ...cylinderReadouts(bore, c.rod, stroke, c.port, c.kk),
      { label: 'Mounting', value: `M${c.neckD} neck with a nut, ${c.nutAF} mm across flats` },
    ]
  },
}

/* ------------------------------------------------------------------ */

const VALVES: Record<string, { exh: string; s: number; area: number; flow: number; price: number; mass: number }> = {
  'g1/8': { exh: 'g1/8', s: 0.85, area: 12, flow: 650, price: 18, mass: 170 },
  'g1/4': { exh: 'g1/8', s: 1, area: 14, flow: 760, price: 22, mass: 230 },
  'g3/8': { exh: 'g1/4', s: 1.25, area: 25, flow: 1350, price: 32, mass: 380 },
  'g1/2': { exh: 'g1/2', s: 1.7, area: 50, flow: 2700, price: 55, mass: 760 },
}

function valveLayout(p: Params): { s: number; body: number; bh: number; bw: number; coil: number; cap: number; total: number; double: boolean; xb: number } {
  const v = pick(VALVES, p, 'size', 'g1/4')
  const double = str(p, 'actuation', 'single') === 'double'
  const s = v.s
  const body = 76 * s
  const coil = 30 * s
  const cap = double ? 0 : 8 * s
  const total = body + coil + (double ? coil : cap)
  // Body centre: the coil is on the +x end.
  const xb = -total / 2 + (double ? coil : cap) + body / 2
  return { s, body, bh: 37 * s, bw: 22 * s, coil, cap, total, double, xb }
}

const solenoidValve: PartDef = {
  id: 'valve-solenoid-52',
  name: '5/2 solenoid valve',
  category: 'motion',
  blurb: 'Pilot-operated spool valve that drives a double-acting cylinder',
  tags: [
    'solenoid valve', '5/2 valve', 'pneumatic valve', 'directional valve', 'air valve', 'valve', '5/2', 'directional control valve',
    'spool valve', 'pneumatic', 'coil', '4v210', 'airtac', 'vuvg', 'sy5120', 'festo', 'smc',
  ],
  doc: {
    price: 22,
    description:
      'Five ports, two positions: supply on 1, the cylinder on 2 and 4, exhausts on 3 and 5. At rest the spring holds 1 to 2; energising solenoid 14 sends 1 to 4. A double-solenoid valve stays where it was last sent.',
  },
  params: [
    { key: 'size', label: 'Ports', type: 'enum', default: 'g1/4', group: 'Valve', options: opts(Object.keys(VALVES), (v) => AIR[v]?.label ?? v) },
    { key: 'actuation', label: 'Actuation', type: 'enum', default: 'single', group: 'Valve', options: [{ value: 'single', label: 'Single solenoid, spring return' }, { value: 'double', label: 'Double solenoid, stays put' }] },
    { key: 'coil', label: 'Coil', type: 'enum', default: '24dc', group: 'Valve', options: COILS.filter((c) => c.value !== '110ac') },
    { key: 'energised', label: 'Solenoid 14 on', type: 'bool', default: false, group: 'Control' },
  ],
  solids: (p) => {
    const L = valveLayout(p)
    const on = bool(p, 'energised', false)
    const out: Solid[] = [
      { kind: 'box', mat: ANODISED, size: [L.body, L.bh, L.bw], at: [L.xb, L.bh / 2, 0], bevel: 1 },
    ]
    const coils: [number, boolean][] = [[L.xb + L.body / 2 + L.coil / 2, on]]
    if (L.double) coils.push([L.xb - L.body / 2 - L.coil / 2, !on])
    else out.push({ kind: 'box', mat: BLACK, size: [L.cap, L.bh, L.bw], at: [L.xb - L.body / 2 - L.cap / 2, L.bh / 2, 0], bevel: 1 })
    for (const [x, lit] of coils) {
      out.push({ kind: 'box', mat: BLACK, size: [L.coil, L.bh, L.bw + 2], at: [x, L.bh / 2, 0], bevel: 1.5 })
      out.push({ kind: 'box', mat: BLACK, size: [27, 18, 28], at: [x, L.bh + 9, 0], bevel: 2 })
      out.push({ kind: 'box', mat: { color: '#1A1D21', emissive: '#FF3A20', emissiveIntensity: lit ? 1.4 : 0.04, rough: 0.3, density: 0.01 }, size: [4, 4, 0.6], at: [x, L.bh + 12, 14.2], noCollide: true })
      out.push({ kind: 'cyl', mat: YELLOW, r: 2.5, h: 1, at: [x + (x > L.xb ? L.coil / 2 + 0.4 : -L.coil / 2 - 0.4), L.bh / 2, 0], rot: [0, 0, 90], seg: 10, noCollide: true })
    }
    for (const [dx, sz] of [[-0.18, 1], [0.18, 1], [-0.3, -1], [0, -1], [0.3, -1]] as const) {
      out.push({ kind: 'cyl', mat: HOLE, r: 4 * L.s, h: 0.6, at: [L.xb + dx * L.body, L.bh / 2, sz * (L.bw / 2 + 0.1)], rot: [90, 0, 0], seg: 14, noCollide: true })
    }
    return out
  },
  ports: (p) => {
    const L = valveLayout(p)
    const v = pick(VALVES, p, 'size', 'g1/4')
    const thread = str(p, 'size', 'g1/4')
    const y = L.bh / 2
    const coilX = L.xb + L.body / 2 + L.coil / 2
    const out: Port[] = [
      airPort('4', '4 (A), cylinder', [L.xb - 0.18 * L.body, y, L.bw / 2], FRONT, thread),
      airPort('2', '2 (B), cylinder', [L.xb + 0.18 * L.body, y, L.bw / 2], FRONT, thread),
      airPort('1', '1 (P), supply', [L.xb, y, -L.bw / 2], BACK, thread),
      airPort('5', '5 (EA), exhaust', [L.xb - 0.3 * L.body, y, -L.bw / 2], BACK, v.exh),
      airPort('3', '3 (EB), exhaust', [L.xb + 0.3 * L.body, y, -L.bw / 2], BACK, v.exh),
      term('A1', 'Solenoid 14, pin 1', [coilX - 5, L.bh + 18, 0], UP, 'passive', 0.5),
      term('A2', 'Solenoid 14, pin 2', [coilX + 5, L.bh + 18, 0], UP, 'passive', 0.5),
      mech('hole', 'fix-1', 'M4 fixing', [L.xb - L.body * 0.35, 0, 0], DOWN, 4, 'fixing'),
      mech('hole', 'fix-2', 'M4 fixing', [L.xb + L.body * 0.35, 0, 0], DOWN, 4, 'fixing'),
    ]
    if (L.double) {
      const x = L.xb - L.body / 2 - L.coil / 2
      out.push(term('B1', 'Solenoid 12, pin 1', [x - 5, L.bh + 18, 0], UP, 'passive', 0.5))
      out.push(term('B2', 'Solenoid 12, pin 2', [x + 5, L.bh + 18, 0], UP, 'passive', 0.5))
    }
    return out
  },
  electrical: {
    devices: (p) => {
      const r = coilOhms(p, coilDc(p) ? 3 : 3.5)
      const d: DeviceModel[] = [res('A1', 'A2', r)]
      if (str(p, 'actuation', 'single') === 'double') d.push(res('B1', 'B2', r))
      return d
    },
    limits: { vmax: 250 },
  },
  mass: (p) => pick(VALVES, p, 'size', 'g1/4').mass + (str(p, 'actuation', 'single') === 'double' ? 60 : 0),
  price: (p) => pick(VALVES, p, 'size', 'g1/4').price + (str(p, 'actuation', 'single') === 'double' ? 8 : 0) + (coilDc(p) ? 0 : 2),
  readouts: (p) => {
    const v = pick(VALVES, p, 'size', 'g1/4')
    const double = str(p, 'actuation', 'single') === 'double'
    const on = bool(p, 'energised', false)
    return [
      { label: 'Function', value: double ? '5/2, double solenoid, bistable' : '5/2, single solenoid, spring return' },
      { label: 'Flow', value: `${v.area} mm² effective, about ${v.flow} l/min at 6 bar` },
      { label: 'Pressure', value: '1.5 to 8 bar' },
      { label: 'Coil', value: `${coilText(p)}, ${coilDc(p) ? '3 W' : '3.5 VA'}, DIN 43650 plug` },
      { label: 'Now', value: on ? '1 to 4, 2 exhausts through 3' : double ? '1 to 2 if last sent there' : '1 to 2, 4 exhausts through 5' },
    ]
  },
}

/* ------------------------------------------------------------------ */

const FRLS: Record<string, { port: string; w: number; h: number; yP: number; flow: number; price: number; mass: number }> = {
  '20': { port: 'g1/4', w: 40, h: 161, yP: 100, flow: 800, price: 45, mass: 400 },
  '30': { port: 'g3/8', w: 53, h: 213, yP: 133, flow: 1700, price: 62, mass: 650 },
  '40': { port: 'g1/2', w: 70, h: 256, yP: 160, flow: 3000, price: 88, mass: 1100 },
}
const FRL_GAP = 8

const frlWidth = (p: Params): number => {
  const f = pick(FRLS, p, 'size', '20')
  return str(p, 'type', 'fr') === 'frl' ? 2 * f.w + FRL_GAP : f.w
}

const frl: PartDef = {
  id: 'frl-unit',
  name: 'Filter-regulator (FRL) unit',
  category: 'motion',
  blurb: 'Cleans the air and sets the machine pressure, with a gauge',
  tags: [
    'frl', 'filter regulator', 'air regulator', 'air filter', 'pressure regulator', 'air preparation', 'filter regulator lubricator', 'lubricator',
    'regulator', 'air treatment', 'compressed air', 'pneumatic', 'water trap', 'aw20', 'ms4', 'smc', 'festo',
  ],
  doc: {
    price: 45,
    description:
      'The first thing the air meets on a machine: a 5 µm filter bowl that drops water out through its drain, and a regulator that holds the pressure the machine is set for whatever the compressor is doing. A lubricator can follow it, though most modern valves and cylinders want dry air.',
  },
  params: [
    { key: 'size', label: 'Size', type: 'enum', default: '20', group: 'Unit', options: Object.entries(FRLS).map(([v, f]) => ({ value: v, label: `${v}, ${AIR[f.port].label}` })) },
    { key: 'type', label: 'Modules', type: 'enum', default: 'fr', group: 'Unit', options: [{ value: 'fr', label: 'Filter-regulator' }, { value: 'frl', label: 'Filter-regulator and lubricator' }] },
    { key: 'set', label: 'Set to', type: 'number', unit: 'bar', default: 6, min: 0.5, max: 8.5, step: 0.1, group: 'Control' },
  ],
  solids: (p) => {
    const f = pick(FRLS, p, 'size', '20')
    const lub = str(p, 'type', 'fr') === 'frl'
    const X = frlWidth(p)
    const xr = -X / 2 + f.w / 2
    const bowl = f.yP - f.w / 2 - 12
    const above = f.h - (f.yP + f.w / 2)
    const out: Solid[] = [
      { kind: 'box', mat: CAST, size: [f.w, f.w, f.w], at: [xr, f.yP, 0], bevel: f.w * 0.08 },
      { kind: 'cyl', mat: CAST, r: f.w * 0.36, h: above * 0.45, at: [xr, f.yP + f.w / 2 + above * 0.225, 0], seg: 24 },
      { kind: 'cyl', mat: BLACK, r: f.w * 0.3, h: above * 0.55, at: [xr, f.h - above * 0.275, 0], seg: 20, chamfer: 2 },
      { kind: 'cyl', mat: { color: '#D8E4EA', rough: 0.15, opacity: 0.6, density: 1.2, name: 'Polycarbonate bowl' }, r: f.w * 0.4, r2: f.w * 0.42, h: bowl, at: [xr, 12 + bowl / 2, 0], seg: 24 },
      { kind: 'cyl', mat: BLACK, r: f.w * 0.15, h: 12, at: [xr, 6, 0], seg: 14 },
      // Gauge on the front.
      { kind: 'cyl', mat: 'steel', r: f.w * 0.42, h: 22, at: [xr, f.yP, f.w / 2 + 11], rot: [90, 0, 0], seg: 28 },
      { kind: 'cyl', mat: LABEL, r: f.w * 0.38, h: 0.4, at: [xr, f.yP, f.w / 2 + 22.2], rot: [90, 0, 0], seg: 28, noCollide: true },
      { kind: 'box', mat: { color: '#C8241C', rough: 0.4, density: 0.01 }, size: [1, f.w * 0.3, 0.4], at: [xr, f.yP, f.w / 2 + 22.5], rot: [0, 0, 120 - (num(p, 'set', 6) / 10) * 240], noCollide: true },
    ]
    if (lub) {
      const xl = X / 2 - f.w / 2
      out.push({ kind: 'box', mat: CAST, size: [FRL_GAP, f.w * 0.7, f.w * 0.7], at: [0, f.yP, 0] })
      out.push({ kind: 'box', mat: CAST, size: [f.w, f.w, f.w], at: [xl, f.yP, 0], bevel: f.w * 0.08 })
      out.push({ kind: 'cyl', mat: { color: '#E8D9A0', rough: 0.15, opacity: 0.6, density: 1.2, name: 'Oil bowl' }, r: f.w * 0.4, h: bowl * 0.9, at: [xl, 12 + bowl * 0.1 + (bowl * 0.9) / 2, 0], seg: 24 })
      out.push({ kind: 'cyl', mat: { color: '#D8E4EA', rough: 0.15, opacity: 0.6, density: 1.2 }, r: f.w * 0.22, h: f.w * 0.3, at: [xl, f.yP + f.w / 2 + f.w * 0.15, 0], seg: 18 })
    }
    return out
  },
  ports: (p) => {
    const f = pick(FRLS, p, 'size', '20')
    const X = frlWidth(p)
    return [
      airPort('in', 'Air in', [-X / 2, f.yP, 0], LEFT, f.port),
      airPort('out', 'Air out, regulated', [X / 2, f.yP, 0], RIGHT, f.port),
    ]
  },
  mass: (p) => pick(FRLS, p, 'size', '20').mass * (str(p, 'type', 'fr') === 'frl' ? 1.6 : 1),
  price: (p) => Math.round(pick(FRLS, p, 'size', '20').price * (str(p, 'type', 'fr') === 'frl' ? 1.7 : 1)),
  readouts: (p) => {
    const f = pick(FRLS, p, 'size', '20')
    const out = [
      { label: 'Set pressure', value: `${num(p, 'set', 6).toFixed(1)} bar` },
      { label: 'Inlet', value: 'Up to 10 bar' },
      { label: 'Filter', value: '5 µm, semi-automatic drain' },
      { label: 'Flow', value: `About ${f.flow} l/min at 6 bar` },
      { label: 'Ports', value: AIR[f.port].label },
    ]
    if (str(p, 'type', 'fr') === 'frl') out.push({ label: 'Lubricator', value: 'Oil mist, ISO VG32 oil' })
    return out
  },
}

/* ------------------------------------------------------------------ */

interface Compressor { label: string; tank: number; kw: number; disp: number; fad: number; bar: number; L: number; H: number; W: number; tankD: number; tankL: number; wheel: number; mass: number; price: number; belt: boolean; db: number }

const COMPRESSORS: Record<string, Compressor> = {
  '24': { label: '24 L, 1.5 kW direct drive', tank: 24, kw: 1.5, disp: 206, fad: 150, bar: 8, L: 600, H: 610, W: 280, tankD: 250, tankL: 480, wheel: 75, mass: 24, price: 190, belt: false, db: 97 },
  '50': { label: '50 L, 1.5 kW direct drive', tank: 50, kw: 1.5, disp: 222, fad: 165, bar: 8, L: 760, H: 690, W: 330, tankD: 300, tankL: 700, wheel: 80, mass: 37, price: 310, belt: false, db: 97 },
  '100': { label: '100 L, 2.2 kW belt drive', tank: 100, kw: 2.2, disp: 360, fad: 270, bar: 10, L: 1080, H: 840, W: 420, tankD: 380, tankL: 950, wheel: 100, mass: 78, price: 720, belt: true, db: 92 },
}

const compressorWatts = (p: Params): number => (bool(p, 'running', false) ? (pick(COMPRESSORS, p, 'model', '50').kw * 1000) / 0.82 : 3)

const compressor: PartDef = {
  id: 'compressor-air',
  name: 'Workshop air compressor',
  category: 'tooling',
  blurb: 'Piston compressor on a receiver, plugs into a wall socket',
  tags: [
    'air compressor', 'compressor', 'workshop compressor', 'piston compressor', 'compressed air', 'air tank', 'receiver', 'shop air',
    'pneumatic', 'direct drive', 'belt drive', 'oil lubricated',
  ],
  doc: {
    price: 310,
    description:
      'An oil-lubricated piston pump and motor on a horizontal receiver, with a pressure switch, a regulator and a quick coupler. What it delivers is the free air figure, roughly three quarters of the displacement on the label. A 1.5 kW motor pulls several times its running current for a moment as it starts.',
  },
  params: [
    REGION_PARAM,
    { key: 'model', label: 'Model', type: 'enum', default: '50', group: 'Compressor', options: Object.entries(COMPRESSORS).map(([value, c]) => ({ value, label: c.label })) },
    { key: 'running', label: 'Pumping', type: 'bool', default: false, group: 'Control' },
  ],
  solids: (p) => {
    const c = pick(COMPRESSORS, p, 'model', '50')
    const r = c.tankD / 2
    const ty = r + 45
    const tx = c.L / 2 - c.tankL / 2
    const top = ty + r
    const plateY = top + 4
    const rM = c.belt ? 75 : 62
    const above = c.H - 18 - (plateY + 4)
    const crankH = above * 0.45
    const yc = plateY + 4 + crankH
    const out: Solid[] = [
      { kind: 'cyl', mat: TANK_RED, r, h: c.tankL, rot: [0, 0, 90], at: [tx, ty, 0], seg: 32, chamfer: r * 0.35 },
      { kind: 'box', mat: 'rubber', size: [50, ty - r + 12, 70], at: [tx + c.tankL / 2 - 70, (ty - r + 12) / 2, 0] },
      { kind: 'cyl', mat: 'steel', r: 6, h: c.W - 36, rot: [90, 0, 0], at: [tx - c.tankL / 2 + c.wheel + 10, c.wheel, 0], seg: 10, noCollide: true },
      { kind: 'box', mat: 'steel', size: [c.tankL * 0.5, 8, c.W * 0.55], at: [tx - c.tankL * 0.05, plateY, 0] },
      // Motor along the tank, the pump beside it.
      { kind: 'cyl', mat: { color: '#2A2D33', metal: 0.4, rough: 0.5, density: 2.7 }, r: rM, h: c.tankL * 0.28, rot: [0, 0, 90], at: [tx - c.tankL * 0.15, plateY + 4 + rM, 0], seg: 28 },
      { kind: 'box', mat: CAST, size: [rM * 1.6, crankH, rM * 1.6], at: [tx + c.tankL * 0.08, plateY + 4 + crankH / 2, 0], bevel: 4 },
      { kind: 'cyl', mat: CAST, r: rM * 0.55, h: c.H - 18 - yc, at: [tx + c.tankL * 0.08, yc + (c.H - 18 - yc) / 2, 0], seg: 24 },
      { kind: 'box', mat: CAST, size: [rM * 1.3, 18, rM * 1.3], at: [tx + c.tankL * 0.08, c.H - 9, 0], bevel: 2 },
      // Pressure switch, regulator and the outlet.
      { kind: 'box', mat: BLACK, size: [60, 50, 70], at: [tx + c.tankL * 0.3, plateY + 29, -c.W * 0.1], bevel: 4 },
      { kind: 'cyl', mat: 'steel', r: 25, h: 15, at: [tx + c.tankL * 0.3, plateY + 70, c.W * 0.15], rot: [90, 0, 0], seg: 24, noCollide: true },
      { kind: 'cyl', mat: 'brass', r: 7, h: 30, at: [tx + c.tankL * 0.22, plateY + 40, c.W * 0.2], rot: [90, 0, 0], seg: 14, noCollide: true },
      {
        kind: 'tube', mat: BLACK, r: 12, seg: 10,
        path: [[tx - c.tankL / 2 + 40, top - 20, -c.W * 0.28], [-c.L / 2 + 14, c.H * 0.8, -c.W * 0.28], [-c.L / 2 + 14, c.H * 0.8, c.W * 0.28], [tx - c.tankL / 2 + 40, top - 20, c.W * 0.28]],
      },
    ]
    for (const s of [-1, 1]) out.push({ kind: 'cyl', mat: 'rubber', r: c.wheel, h: 36, rot: [90, 0, 0], at: [tx - c.tankL / 2 + c.wheel + 10, c.wheel, s * (c.W / 2 - 18)], seg: 24, chamfer: 4 })
    if (c.belt) out.push({ kind: 'box', mat: TANK_RED, size: [c.tankL * 0.4, rM * 2.2, 30], at: [tx - c.tankL * 0.04, plateY + 4 + rM * 1.1, c.W * 0.5 - 15 - 20], bevel: 4 })
    return out
  },
  ports: (p) => {
    const c = pick(COMPRESSORS, p, 'model', '50')
    const r = c.tankD / 2
    const tx = c.L / 2 - c.tankL / 2
    const plateY = r + 45 + r + 4
    return [
      ...mainsPorts([tx - c.tankL * 0.25, plateY + 30, -c.W / 2 + 20], [0, 0, -1], '', [12, 0, 0], regionStandard(p), 'plug'),
      airPort('out', 'Air out, quick coupler', [tx + c.tankL * 0.22, plateY + 40, c.W * 0.2 + 15], FRONT, 'g1/4'),
      face('base', 'Wheels and foot', [0, 0, 0], DOWN),
    ]
  },
  electrical: { ...load(compressorWatts), limits: { vmax: 400, imax: 16 } },
  mass: (p) => pick(COMPRESSORS, p, 'model', '50').mass * 1000,
  price: (p) => pick(COMPRESSORS, p, 'model', '50').price,
  readouts: (p) => {
    const c = pick(COMPRESSORS, p, 'model', '50')
    const v = volts(p)
    const run = (c.kw * 1000) / 0.82
    return [
      { label: 'Air delivered', value: `About ${c.fad} l/min free air at 6 bar (${c.disp} l/min displacement)` },
      { label: 'Receiver', value: `${c.tank} L, ${c.bar} bar maximum` },
      { label: 'Draws now', value: `${Math.round(compressorWatts(p))} W, ${(compressorWatts(p) / v).toFixed(1)} A at ${v} V` },
      { label: 'Starting', value: `About ${Math.round((run / v) * 5)} A for a moment, so a C-curve breaker` },
      { label: 'Duty', value: c.belt ? 'About 70 % on' : 'About 50 %: rest it as long as it runs' },
      { label: 'Noise', value: `${c.db} dB(A) sound power` },
    ]
  },
}

/* ================================================================== */
/* Sensors                                                             */
/* ================================================================== */

/** Three-wire PNP sensor: brown L+, blue 0 V, black switches L+ out. */
function pnpPorts(at: (i: number) => Vec3, dir: Vec3): Port[] {
  return [
    term('brown', 'Brown, L+ 10 to 30 V', at(0), dir, 'power', 0.25),
    term('blue', 'Blue, 0 V', at(1), dir, 'gnd', 0.25),
    term('black', 'Black, PNP output', at(2), dir, 'io', 0.2),
  ]
}
const pnpDevices = (target: boolean): DeviceModel[] => [res('brown', 'blue', 2400), sw('brown', 'black', target, 10)]

const PROX: Record<string, { d: number; af: number; nut: number; body: number; conn: number; connR: number; sn: number; snn: number; hz: number; price: number; mass: number }> = {
  M8: { d: 8, af: 13, nut: 4, body: 33, conn: 12, connR: 4, sn: 1.5, snn: 2.5, hz: 2000, price: 32, mass: 15 },
  M12: { d: 12, af: 17, nut: 4, body: 42, conn: 18, connR: 6, sn: 2, snn: 4, hz: 1500, price: 30, mass: 35 },
  M18: { d: 18, af: 24, nut: 4, body: 46, conn: 18, connR: 6, sn: 5, snn: 8, hz: 1000, price: 36, mass: 70 },
  M30: { d: 30, af: 36, nut: 5, body: 46, conn: 18, connR: 6, sn: 10, snn: 15, hz: 400, price: 48, mass: 150 },
}

const proxLength = (p: Params): number => {
  const s = pick(PROX, p, 'size', 'M12')
  return s.conn + s.body + (str(p, 'mounting', 'flush') === 'flush' ? 0 : s.d * 0.35)
}

const inductiveSensor: PartDef = {
  id: 'sensor-inductive',
  name: 'Inductive proximity sensor',
  category: 'sensor',
  blurb: 'Threaded barrel that sees metal, 24 V PNP, M12 connector',
  tags: [
    'proximity sensor', 'proximity', 'sensor', 'inductive', 'inductive sensor', 'prox', 'inductive proximity sensor', 'proximity switch', 'pnp',
    'm12', 'm18', 'm8', 'm30', 'metal sensor', 'proxy', 'ime', 'e2e', 'sick', 'omron', 'ifm', 'pepperl', 'balluff',
  ],
  doc: {
    price: 30,
    description:
      'Senses steel in front of its face without touching it, and switches 24 V onto its black wire when it does. Flush types can sit buried in metal; non-flush ones reach about twice as far but need clear space round the face.',
  },
  params: [
    { key: 'size', label: 'Body', type: 'enum', default: 'M12', group: 'Sensor', options: opts(Object.keys(PROX), (v) => `${v} × 1`) },
    { key: 'mounting', label: 'Mounting', type: 'enum', default: 'flush', group: 'Sensor', options: [{ value: 'flush', label: 'Flush (shielded)' }, { value: 'nonflush', label: 'Non-flush, longer range' }] },
    { key: 'target', label: 'Metal in range', type: 'bool', default: false, group: 'Control' },
  ],
  solids: (p) => {
    const s = pick(PROX, p, 'size', 'M12')
    const flush = str(p, 'mounting', 'flush') === 'flush'
    const target = bool(p, 'target', false)
    const top = s.conn + s.body
    const out: Solid[] = [
      { kind: 'cyl', mat: 'nickel', r: s.connR, h: s.conn, at: [0, s.conn / 2, 0], seg: 20 },
      { kind: 'cyl', mat: 'nickel', r: s.d / 2, h: s.body, at: [0, s.conn + s.body / 2, 0], seg: 24 },
      { kind: 'cyl', mat: { color: '#1A1D21', emissive: '#FFC21A', emissiveIntensity: target ? 1.5 : 0.05, rough: 0.3, density: 0.01 }, r: s.d / 2 + 0.2, h: 1.5, at: [0, s.conn + 2, 0], seg: 20, noCollide: true },
      { kind: 'cyl', mat: 'steel-zinc', r: hexR(s.af), h: s.nut, at: [0, s.conn + s.body * 0.3, 0], seg: 6 },
      { kind: 'cyl', mat: 'steel-zinc', r: hexR(s.af), h: s.nut, at: [0, s.conn + s.body * 0.75, 0], seg: 6 },
    ]
    if (flush) out.push({ kind: 'cyl', mat: PBT, r: s.d / 2 - 0.6, h: 0.4, at: [0, top + 0.1, 0], seg: 24, noCollide: true })
    else out.push({ kind: 'cyl', mat: PBT, r: (s.d / 2) * 0.9, h: s.d * 0.35, at: [0, top + s.d * 0.175, 0], seg: 24, chamfer: 0.6 })
    return out
  },
  ports: (p) => {
    const s = pick(PROX, p, 'size', 'M12')
    const xs = [-1.6, 1.6, 0]
    return [
      ...pnpPorts((i) => [xs[i], 0, i === 2 ? 1.6 : 0], DOWN),
      mech('stud', 'thread', `M${s.d} × 1 body`, [0, proxLength(p), 0], UP, s.d),
    ]
  },
  electrical: { devices: (p) => pnpDevices(bool(p, 'target', false)), limits: { vmax: 30, imax: 0.25 } },
  mass: (p) => pick(PROX, p, 'size', 'M12').mass,
  price: (p) => pick(PROX, p, 'size', 'M12').price,
  readouts: (p) => {
    const s = pick(PROX, p, 'size', 'M12')
    const sn = str(p, 'mounting', 'flush') === 'flush' ? s.sn : s.snn
    return [
      { label: 'Sensing distance', value: `${sn} mm on mild steel, ${(sn * 0.81).toFixed(1)} mm assured` },
      { label: 'Other metals', value: `Stainless ${(sn * 0.7).toFixed(1)} mm, brass ${(sn * 0.45).toFixed(1)} mm, aluminium ${(sn * 0.4).toFixed(1)} mm` },
      { label: 'Output', value: 'PNP, normally open, 200 mA' },
      { label: 'Switching', value: `Up to ${s.hz} Hz` },
      { label: 'Supply', value: '10 to 30 V DC, IP67' },
      { label: 'Output now', value: bool(p, 'target', false) ? 'On, black at L+' : 'Off' },
    ]
  },
}

/* ------------------------------------------------------------------ */

const PHOTO_MODES: Record<string, { label: string; range: string; light: string; price: number }> = {
  diffuse: { label: 'Diffuse, energetic', range: '1000 mm on white card', light: 'Infrared LED, 860 nm', price: 42 },
  bgs: { label: 'Background suppression', range: '20 to 200 mm, adjustable', light: 'Red LED, 650 nm', price: 65 },
  retro: { label: 'Polarised retro-reflective', range: '4 m with a reflector', light: 'Red LED, 650 nm', price: 55 },
}

const photoSensor: PartDef = {
  id: 'sensor-photoelectric',
  name: 'Photoelectric sensor',
  category: 'sensor',
  blurb: 'Compact optical sensor, 24 V PNP, M8 connector',
  tags: [
    'photoelectric sensor', 'photo eye', 'photoelectric', 'sensor', 'optical sensor', 'photo sensor', 'diffuse sensor', 'retroreflective',
    'background suppression', 'light barrier', 'object detection', 'presence sensor', 'proximity', 'e3z', 'w12', 'sick', 'omron', 'keyence', 'banner',
  ],
  doc: {
    price: 42,
    description:
      'A small housing with an emitter and a receiver behind one front window. It switches when light comes back from an object, or, in the retro-reflective type, when an object breaks the beam to its reflector. Sees any material, unlike an inductive sensor.',
  },
  params: [
    { key: 'mode', label: 'Type', type: 'enum', default: 'diffuse', group: 'Sensor', options: Object.entries(PHOTO_MODES).map(([value, m]) => ({ value, label: m.label })) },
    { key: 'target', label: 'Object detected', type: 'bool', default: false, group: 'Control' },
  ],
  solids: (p) => {
    const target = bool(p, 'target', false)
    return [
      { kind: 'box', mat: { color: '#2B2F36', rough: 0.5, density: 1.3 }, size: [11, 31, 20], at: [0, 15.5, 0], bevel: 0.8 },
      { kind: 'box', mat: { color: '#5A1010', rough: 0.1, clearcoat: 0.8, density: 0.01 }, size: [9, 22, 0.6], at: [0, 17, 10.2], noCollide: true },
      { kind: 'cyl', mat: 'nickel', r: 4, h: 10, at: [0, 6, -15], rot: [90, 0, 0], seg: 16 },
      led([-2, 31.2, -5], target, '#FFC21A'),
      led([2, 31.2, -5], true),
      ...[2.8, 28.2].map((y): Solid => ({ kind: 'cyl', mat: HOLE, r: 1.6, h: 11.2, at: [0, y, -6], rot: [0, 0, 90], seg: 10, noCollide: true })),
    ]
  },
  ports: () => [
    ...pnpPorts((i) => [[-1.5, 1.5, 0][i], i === 2 ? 8 : 6, -20], BACK),
    mech('hole', 'fix-1', 'M3 through hole', [-5.5, 2.8, -6], LEFT, 3, 'fixing'),
    mech('hole', 'fix-2', 'M3 through hole', [-5.5, 28.2, -6], LEFT, 3, 'fixing'),
  ],
  electrical: { devices: (p) => pnpDevices(bool(p, 'target', false)), limits: { vmax: 30, imax: 0.25 } },
  mass: () => 25,
  price: (p) => pick(PHOTO_MODES, p, 'mode', 'diffuse').price,
  readouts: (p) => {
    const m = pick(PHOTO_MODES, p, 'mode', 'diffuse')
    return [
      { label: 'Range', value: m.range },
      { label: 'Light', value: m.light },
      { label: 'Output', value: 'PNP, light or dark switching, 100 mA, 1 ms' },
      { label: 'Supply', value: '10 to 30 V DC, IP67' },
      { label: 'Output now', value: bool(p, 'target', false) ? 'On, black at L+' : 'Off' },
    ]
  },
}

/* ------------------------------------------------------------------ */

const ENC_SHAFTS: Record<string, { label: string; d: number; len: number; hollow: boolean }> = {
  solid10: { label: 'Clamping flange, 10 mm shaft', d: 10, len: 20, hollow: false },
  solid6: { label: 'Synchro flange, 6 mm shaft', d: 6, len: 10, hollow: false },
  hollow12: { label: 'Blind hollow shaft, 12 mm', d: 12, len: 0, hollow: true },
}
const ENC_R = 29
const ENC_PPR = ['100', '360', '500', '600', '1000', '1024', '2000', '2048', '2500', '3600', '4096', '5000']

function encLayout(p: Params): { s: { label: string; d: number; len: number; hollow: boolean }; total: number; x0: number } {
  const s = pick(ENC_SHAFTS, p, 'shaft', 'solid10')
  const total = 18 + 6 + 42 + 10 + 3 + s.len
  return { s, total, x0: -total / 2 }
}

const encoder: PartDef = {
  id: 'encoder-incremental',
  name: 'Incremental encoder, 58 mm',
  category: 'sensor',
  blurb: 'Industrial shaft encoder, A/B/Z with inverted channels',
  tags: [
    'incremental encoder', 'encoder', 'rotary encoder', 'shaft encoder', 'quadrature encoder', 'industrial encoder', 'ppr', 'htl', 'ttl', 'rs422',
    '58mm encoder', 'pulse generator', 'kubler', 'dfs60', 'e6b2', 'autonics', 'sick',
  ],
  doc: {
    price: 165,
    description:
      'A 58 mm housing with an optical disc inside. It gives two square waves a quarter period apart, A and B, so the controller can count position and tell direction, plus one Z pulse a turn for homing. HTL runs on 24 V; TTL is RS-422 line driver at 5 V.',
  },
  params: [
    { key: 'ppr', label: 'Pulses per turn', type: 'enum', default: '1024', group: 'Encoder', options: opts(ENC_PPR, (v) => `${v} PPR`) },
    { key: 'output', label: 'Output', type: 'enum', default: 'htl', group: 'Encoder', options: [{ value: 'htl', label: 'HTL push-pull, 10 to 30 V' }, { value: 'ttl', label: 'TTL RS-422, 5 V' }] },
    { key: 'shaft', label: 'Shaft', type: 'enum', default: 'solid10', group: 'Encoder', options: Object.entries(ENC_SHAFTS).map(([value, s]) => ({ value, label: s.label })) },
  ],
  solids: (p) => {
    const { s, x0 } = encLayout(p)
    const y = ENC_R
    let x = x0
    const seg = (len: number): number => {
      const c = x + len / 2
      x += len
      return c
    }
    const out: Solid[] = [
      { kind: 'cyl', mat: 'nickel', r: 7.5, h: 18, at: [seg(18), y, 0], rot: [0, 0, 90], seg: 18 },
      { kind: 'cyl', mat: ANODISED, r: 27, h: 6, at: [seg(6), y, 0], rot: [0, 0, 90], seg: 32, chamfer: 1 },
      { kind: 'cyl', mat: ANODISED, r: ENC_R, h: 42, at: [seg(42), y, 0], rot: [0, 0, 90], seg: 36 },
      { kind: 'cyl', mat: CAST, r: ENC_R, h: 10, at: [seg(10), y, 0], rot: [0, 0, 90], seg: 36, chamfer: 0.8 },
      { kind: 'cyl', mat: CAST, r: 18, h: 3, at: [seg(3), y, 0], rot: [0, 0, 90], seg: 28 },
      { kind: 'box', mat: LABEL, size: [30, 0.4, 20], at: [x0 + 24 + 21, y * 2 + 0.1, 0], noCollide: true },
    ]
    if (s.hollow) {
      out.push({ kind: 'cyl', mat: HOLE, r: s.d / 2, h: 0.6, at: [x + 0.1, y, 0], rot: [0, 0, 90], seg: 18, noCollide: true })
      out.push({ kind: 'box', mat: 'steel', size: [1.5, 12, 10], at: [x - 4, y + 22, 0] })
    } else {
      out.push({ kind: 'cyl', mat: 'steel', r: s.d / 2, h: s.len, at: [seg(s.len), y, 0], rot: [0, 0, 90], seg: 16, chamfer: 0.4 })
    }
    return out
  },
  ports: (p) => {
    const { s, total, x0 } = encLayout(p)
    const ttl = str(p, 'output', 'htl') === 'ttl'
    const pins: [string, string, Role][] = [
      ['ub', `+V ${ttl ? '5 V' : '10 to 30 V'}, brown`, 'power'], ['gnd', '0 V, white', 'gnd'],
      ['a', 'A, green', 'io'], ['an', 'A inverted, yellow', 'io'], ['b', 'B, grey', 'io'], ['bn', 'B inverted, pink', 'io'],
      ['z', 'Z, blue', 'io'], ['zn', 'Z inverted, red', 'io'],
    ]
    const out: Port[] = pins.map(([id, label, role], i) => {
      const t = (i / pins.length) * Math.PI * 2
      return term(id, label, [x0, ENC_R + Math.cos(t) * 4, Math.sin(t) * 4], LEFT, role, role === 'io' ? 0.03 : 0.2)
    })
    const xf = x0 + 18 + 6 + 42 + 10
    out.push(s.hollow
      ? mech('hole', 'bore', `Hollow shaft ${s.d} mm`, [x0 + total, ENC_R, 0], RIGHT, s.d)
      : mech('stud', 'shaft', `${s.d} mm shaft`, [x0 + total, ENC_R, 0], RIGHT, s.d))
    for (let k = 0; k < 3; k++) {
      const t = (k * 120 * Math.PI) / 180
      out.push(mech('thread', `fix${k}`, 'M4 flange thread', [xf, ENC_R + Math.cos(t) * 24, Math.sin(t) * 24], RIGHT, 4, 'flange'))
    }
    return out
  },
  electrical: {
    devices: (p) => {
      const ttl = str(p, 'output', 'htl') === 'ttl'
      return [
        res('ub', 'gnd', ttl ? 125 : 600),
        ...['a', 'an', 'b', 'bn', 'z', 'zn'].map((id) => res(id, 'gnd', 1e5)),
      ]
    },
    limits: { vmax: 30 },
  },
  mass: () => 350,
  price: (p) => (pick(ENC_SHAFTS, p, 'shaft', 'solid10').hollow ? 185 : 165),
  readouts: (p) => {
    const ppr = parseInt(str(p, 'ppr', '1024'), 10) || 1024
    const ttl = str(p, 'output', 'htl') === 'ttl'
    const fmax = ttl ? 300000 : 200000
    const nmax = Math.min(6000, Math.floor((fmax * 60) / ppr))
    return [
      { label: 'Resolution', value: `${ppr} pulses, ${ppr * 4} counts a turn with x4 decoding` },
      { label: 'Smallest step', value: `${(360 / (ppr * 4)).toFixed(4)} degrees` },
      { label: 'Output', value: ttl ? 'RS-422 line driver, 300 kHz' : 'HTL push-pull, 200 kHz' },
      { label: 'Top speed', value: `${nmax} rpm before the output frequency runs out` },
      { label: 'Supply', value: ttl ? '5 V, about 40 mA' : '10 to 30 V, about 40 mA' },
      { label: 'Protection', value: 'IP65, shaft load 80 N radial, 40 N axial' },
    ]
  },
}

/* ------------------------------------------------------------------ */

const S_CELLS: Record<string, { w: number; h: number; t: number; thread: number; price: number }> = {
  '50': { w: 51, h: 76, t: 19, thread: 12, price: 45 },
  '100': { w: 51, h: 76, t: 19, thread: 12, price: 45 },
  '200': { w: 51, h: 76, t: 19, thread: 12, price: 48 },
  '500': { w: 51, h: 76, t: 19, thread: 12, price: 52 },
  '1000': { w: 51, h: 76, t: 25, thread: 12, price: 65 },
  '2000': { w: 51, h: 76, t: 25, thread: 16, price: 80 },
}

const sLoadCell: PartDef = {
  id: 'load-cell-s-type',
  name: 'S-type load cell',
  category: 'sensor',
  blurb: 'Alloy steel tension and compression cell, 50 kg to 2 t',
  tags: [
    's-type load cell', 'load cell', 's beam load cell', 'force sensor', 'force transducer', 'tension load cell', 'weighing', 'strain gauge',
    'industrial load cell', 'hopper weighing', 'crane scale', 'scale', 'weight', 'zemic',
  ],
  doc: {
    price: 52,
    description:
      'A nickel-plated alloy steel S with a strain-gauge bridge on its middle beam, loaded in line through the threaded holes top and bottom. It reads pull as well as push, which is why it hangs under hoppers and in test rigs. 2 mV/V at full load into a 350 Ω bridge.',
  },
  params: [
    { key: 'capacity', label: 'Capacity', type: 'enum', default: '500', group: 'Cell', options: opts(Object.keys(S_CELLS), (v) => (parseInt(v, 10) >= 1000 ? `${parseInt(v, 10) / 1000} t` : `${v} kg`)) },
    { key: 'load', label: 'Load', type: 'number', unit: 'kg', default: 0, min: 0, max: 3000, step: 1, group: 'Reading' },
  ],
  solids: (p) => {
    const c = pick(S_CELLS, p, 'capacity', '500')
    const { w, h, t } = c
    const steel: MatRef = 'nickel'
    const out: Solid[] = [
      { kind: 'box', mat: steel, size: [w, h * 0.2, t], at: [0, h * 0.9, 0], bevel: 1 },
      { kind: 'box', mat: steel, size: [w * 0.2, h * 0.2, t], at: [w / 2 - w * 0.1, h * 0.7, 0] },
      { kind: 'box', mat: steel, size: [w, h * 0.2, t], at: [0, h * 0.5, 0] },
      { kind: 'box', mat: steel, size: [w * 0.2, h * 0.2, t], at: [-w / 2 + w * 0.1, h * 0.3, 0] },
      { kind: 'box', mat: steel, size: [w, h * 0.2, t], at: [0, h * 0.1, 0], bevel: 1 },
      { kind: 'cyl', mat: HOLE, r: w * 0.12, h: t + 0.4, at: [0, h * 0.5, 0], rot: [90, 0, 0], seg: 20, noCollide: true },
      { kind: 'box', mat: { color: '#1C1E22', rough: 0.6, density: 0.01, name: 'Potting' }, size: [w * 0.5, h * 0.12, 0.6], at: [0, h * 0.5, t / 2 + 0.2], noCollide: true },
      { kind: 'cyl', mat: HOLE, r: c.thread / 2, h: 0.6, at: [0, h + 0.1, 0], seg: 18, noCollide: true },
      { kind: 'cyl', mat: HOLE, r: c.thread / 2, h: 0.6, at: [0, -0.1, 0], seg: 18, noCollide: true },
      { kind: 'cyl', mat: 'nickel', r: 4.5, h: 10, at: [w / 2 + 5, h * 0.5, 0], rot: [0, 0, 90], seg: 6, noCollide: true },
    ]
    ;['#C4262C', '#1A1C1E', '#1F9E4B', '#E6E9ED'].forEach((col, i) => {
      const z = -3 + i * 2
      out.push({ kind: 'tube', mat: { color: col, rough: 0.6, density: 1.4 }, r: 0.7, seg: 6, noCollide: true, path: [[w / 2 + 10, h * 0.5, z * 0.4], [w / 2 + 25, h * 0.5 - 4, z], [w / 2 + 45, h * 0.5 - 10, z * 1.6]] })
    })
    return out
  },
  ports: (p) => {
    const c = pick(S_CELLS, p, 'capacity', '500')
    const names: [string, string, Role][] = [['ep', 'Excitation +, red', 'power'], ['en', 'Excitation −, black', 'gnd'], ['ap', 'Signal +, green', 'analog'], ['am', 'Signal −, white', 'analog']]
    return [
      ...names.map(([id, label, role], i) => term(id, label, [c.w / 2 + 45, c.h * 0.5 - 10, (-3 + i * 2) * 1.6], RIGHT, role, 0.05)),
      mech('thread', 'top', `M${c.thread} load end`, [0, c.h, 0], UP, c.thread),
      mech('thread', 'bottom', `M${c.thread} fixed end`, [0, 0, 0], DOWN, c.thread),
    ]
  },
  electrical: {
    devices: (p) => {
      const cap = parseFloat(str(p, 'capacity', '500')) || 500
      const k = Math.min(num(p, 'load', 0) / cap, 1.5)
      const R = 350
      const d = 0.002 * k
      return [res('ep', 'ap', R * (1 - d)), res('ap', 'en', R * (1 + d)), res('ep', 'am', R * (1 + d)), res('am', 'en', R * (1 - d))]
    },
    limits: { vmax: 15 },
  },
  price: (p) => pick(S_CELLS, p, 'capacity', '500').price,
  readouts: (p) => {
    const cap = parseFloat(str(p, 'capacity', '500')) || 500
    const load = num(p, 'load', 0)
    return [
      { label: 'Sensitivity', value: '2.0 mV/V at full load, 350 Ω bridge' },
      { label: 'Signal at 10 V', value: `${(Math.min(load / cap, 1.5) * 20).toFixed(2)} mV` },
      { label: 'Loading', value: load > cap ? `Overloaded, ${Math.round((load / cap) * 100)} %` : `${Math.round((load / cap) * 100)} % of rated` },
      { label: 'Accuracy', value: 'C3, 0.02 % of full scale' },
      { label: 'Overload', value: '150 % safe, 300 % ultimate' },
      { label: 'Protection', value: 'IP67, excitation 5 to 15 V' },
    ]
  },
}

/* ------------------------------------------------------------------ */

const CURTAIN_HEIGHTS = ['150', '300', '450', '600', '750', '900', '1050', '1200', '1500']
const CURTAIN_W = 30
const CURTAIN_D = 34
const CURTAIN_END = 18

function curtainOf(p: Params): { height: number; res: number; gap: number; len: number; beams: number; tr: number } {
  const height = parseInt(str(p, 'height', '600'), 10) || 600
  const res = str(p, 'resolution', '14') === '30' ? 30 : 14
  const beams = Math.round(height / (res * 0.7))
  return { height, res, gap: num(p, 'gap', 600), len: height + 2 * CURTAIN_END, beams, tr: 5 + beams * 0.08 }
}

const lightCurtain: PartDef = {
  id: 'light-curtain-safety',
  name: 'Safety light curtain',
  category: 'sensor',
  blurb: 'Type 4 emitter and receiver pair with two OSSD outputs',
  tags: [
    'safety light curtain', 'light curtain', 'safety curtain', 'light grid', 'safety sensor', 'machine guarding', 'type 4', 'espe', 'aopd',
    'finger protection', 'hand protection', 'ossd', 'safety', 'detec4', 'sick', 'keyence', 'banner',
  ],
  doc: {
    price: 1020,
    description:
      'An emitter column and a receiver column facing each other across an opening. While every beam arrives, both OSSD outputs carry 24 V; a finger or hand in the field drops them within milliseconds, and the safety relay or safety PLC stops the machine.',
  },
  params: [
    { key: 'height', label: 'Protective height', type: 'enum', default: '600', group: 'Curtain', options: opts(CURTAIN_HEIGHTS, (v) => `${v} mm`) },
    { key: 'resolution', label: 'Resolution', type: 'enum', default: '14', group: 'Curtain', options: [{ value: '14', label: '14 mm, finger' }, { value: '30', label: '30 mm, hand' }] },
    { key: 'gap', label: 'Distance apart', type: 'number', unit: 'mm', default: 600, min: 200, max: 6000, step: 10, group: 'Curtain' },
    { key: 'clear', label: 'Field clear', type: 'bool', default: true, group: 'Control' },
  ],
  solids: (p) => {
    const c = curtainOf(p)
    const clear = bool(p, 'clear', true)
    const out: Solid[] = []
    for (const s of [-1, 1]) {
      const x = (s * c.gap) / 2
      out.push({ kind: 'box', mat: YELLOW, size: [CURTAIN_W, c.height, CURTAIN_D], at: [x, CURTAIN_END + c.height / 2, 0], bevel: 1.5 })
      out.push({ kind: 'box', mat: BLACK, size: [CURTAIN_W, CURTAIN_END, CURTAIN_D], at: [x, CURTAIN_END / 2, 0], bevel: 1.5 })
      out.push({ kind: 'box', mat: BLACK, size: [CURTAIN_W, CURTAIN_END, CURTAIN_D], at: [x, c.len - CURTAIN_END / 2, 0], bevel: 1.5 })
      out.push({ kind: 'box', mat: { color: '#3A0A0A', rough: 0.1, clearcoat: 0.8, opacity: 0.85, density: 0.01 }, size: [0.6, c.height - 4, CURTAIN_D - 12], at: [x - s * (CURTAIN_W / 2 + 0.1), CURTAIN_END + c.height / 2, 0], noCollide: true })
    }
    out.push(led([c.gap / 2, c.len + 0.5, 8], clear, '#35E08A'))
    out.push(led([c.gap / 2, c.len + 0.5, -8], !clear, '#FF3A20'))
    return out
  },
  ports: (p) => {
    const c = curtainOf(p)
    const e = -c.gap / 2
    const r = c.gap / 2
    return [
      term('e24', 'Emitter, +24 V', [e - 3, 0, 0], DOWN, 'power', 0.3),
      term('e0v', 'Emitter, 0 V', [e + 3, 0, 0], DOWN, 'gnd', 0.3),
      term('r24', 'Receiver, +24 V', [r - 7.5, 0, 0], DOWN, 'power', 1),
      term('r0v', 'Receiver, 0 V', [r - 2.5, 0, 0], DOWN, 'gnd', 1),
      term('ossd1', 'Receiver, OSSD 1', [r + 2.5, 0, 0], DOWN, 'io', 0.3),
      term('ossd2', 'Receiver, OSSD 2', [r + 7.5, 0, 0], DOWN, 'io', 0.3),
      face('mount-e', 'Emitter, back', [e, c.len / 2, -CURTAIN_D / 2], BACK),
      face('mount-r', 'Receiver, back', [r, c.len / 2, -CURTAIN_D / 2], BACK),
    ]
  },
  electrical: {
    devices: (p) => {
      const clear = bool(p, 'clear', true)
      return [res('e24', 'e0v', 300), res('r24', 'r0v', 200), sw('r24', 'ossd1', clear, 1), sw('r24', 'ossd2', clear, 1)]
    },
    limits: { vmax: 30 },
  },
  mass: (p) => (curtainOf(p).len / 1000) * 2 * 1000 + 400,
  price: (p) => {
    const c = curtainOf(p)
    return Math.round(c.res === 14 ? 420 + c.height : 350 + c.height * 0.7)
  },
  readouts: (p) => {
    const c = curtainOf(p)
    const C = 8 * (c.res - 14)
    const T = 0.1 + c.tr / 1000
    let S = 2000 * T + C
    if (S > 500) S = Math.max(500, 1600 * T + C)
    S = Math.max(100, S)
    return [
      { label: 'Safety rating', value: 'Type 4, PL e, SIL 3' },
      { label: 'Detects', value: c.res === 14 ? 'A finger, 14 mm' : 'A hand, 30 mm' },
      { label: 'Field', value: `${c.height} mm high, ${c.beams} beams, ${(c.gap / 1000).toFixed(2)} m wide` },
      { label: 'Range', value: c.res === 14 ? '0.2 to 6 m' : '0.2 to 15 m' },
      { label: 'Response', value: `${c.tr.toFixed(1)} ms` },
      { label: 'Safety distance', value: `${Math.round(S)} mm from the hazard if the machine stops in 100 ms (ISO 13855)` },
    ]
  },
}

/* ------------------------------------------------------------------ */

const limitSwitch: PartDef = {
  id: 'switch-limit-industrial',
  name: 'Industrial limit switch',
  category: 'electromech',
  blurb: 'Metal-bodied position switch, 1 NO + 1 NC, IP67',
  tags: [
    'limit switch', 'limit', 'switch', 'position switch', 'roller lever switch', 'safety limit switch', 'end switch', 'travel switch',
    'roller switch', 'industrial switch', 'positive opening', 'xck', 'd4n', '3se5',
  ],
  doc: {
    price: 45,
    description:
      'A sealed switch in a die-cast body, worked by a cam or a moving part against its roller. The NC contact is positive-opening: it is forced apart mechanically, so it opens even if it has welded, which is what makes it usable in a safety circuit.',
  },
  params: [
    { key: 'actuator', label: 'Head', type: 'enum', default: 'lever', group: 'Switch', options: [{ value: 'lever', label: 'Roller lever, rotary' }, { value: 'roller', label: 'Roller plunger' }, { value: 'plunger', label: 'Plain plunger' }] },
    { key: 'actuated', label: 'Actuated', type: 'bool', default: false, group: 'Control' },
  ],
  solids: (p) => {
    const act = bool(p, 'actuated', false)
    const type = str(p, 'actuator', 'lever')
    const body: MatRef = { color: '#C9CCD0', metal: 0.5, rough: 0.45, density: 2.7, name: 'Die-cast zinc, painted' }
    const out: Solid[] = [
      { kind: 'box', mat: body, size: [31, 60, 30], at: [0, 30, 0], bevel: 2 },
      { kind: 'box', mat: BLACK, size: [31, 20, 30], at: [0, 70, 0], bevel: 2 },
      { kind: 'cyl', mat: HOLE, r: 9, h: 0.6, at: [0, -0.1, 0], seg: 16, noCollide: true },
      { kind: 'box', mat: LABEL, size: [20, 26, 0.4], at: [0, 32, 15.2], noCollide: true },
    ]
    if (type === 'lever') {
      const ang = act ? -25 : 0
      const t = (ang * Math.PI) / 180
      out.push({ kind: 'cyl', mat: 'steel', r: 6, h: 6, at: [0, 70, 18], rot: [90, 0, 0], seg: 16 })
      out.push({ kind: 'box', mat: 'steel', size: [6, 40, 4], at: [-20 * Math.sin(t), 70 + 20 * Math.cos(t), 21], rot: [0, 0, ang] })
      out.push({ kind: 'cyl', mat: 'nylon-black', r: 8.75, h: 7, at: [-40 * Math.sin(t), 70 + 40 * Math.cos(t), 21], rot: [90, 0, 0], seg: 20 })
    } else {
      const dip = act ? 4 : 0
      out.push({ kind: 'cyl', mat: 'steel', r: type === 'roller' ? 4.5 : 5, h: 12, at: [0, 86 - dip, 0], seg: 16 })
      if (type === 'roller') out.push({ kind: 'cyl', mat: 'nylon-black', r: 6, h: 6, at: [0, 98 - dip, 0], rot: [90, 0, 0], seg: 18 })
    }
    return out
  },
  ports: () => [
    term('11', '11, normally closed', [-9, 0, 4], DOWN, 'passive', 10),
    term('12', '12, normally closed', [-3, 0, 4], DOWN, 'passive', 10),
    term('23', '23, normally open', [3, 0, 4], DOWN, 'passive', 10),
    term('24', '24, normally open', [9, 0, 4], DOWN, 'passive', 10),
    mech('hole', 'fix-1', 'M4 fixing', [0, 10, -15], BACK, 4, 'fixing'),
    mech('hole', 'fix-2', 'M4 fixing', [0, 50, -15], BACK, 4, 'fixing'),
  ],
  electrical: {
    devices: (p) => {
      const act = bool(p, 'actuated', false)
      return [sw('11', '12', !act, 0.01), sw('23', '24', act, 0.01)]
    },
    limits: { vmax: 400, imax: 10 },
  },
  mass: () => 120,
  price: () => 45,
  readouts: (p) => [
    { label: 'Contacts', value: '1 NC positive-opening (11-12), 1 NO (23-24), slow action' },
    { label: 'Rating', value: 'AC-15 3 A at 240 V, DC-13 0.27 A at 250 V' },
    { label: 'Body', value: 'EN 50047, IP67, M20 cable entry' },
    { label: 'Life', value: '10 million operations' },
    { label: 'State', value: bool(p, 'actuated', false) ? 'Actuated, NO closed' : 'Released, NC closed' },
  ],
}

/* ================================================================== */
/* Guarding                                                            */
/* ================================================================== */

const GUARD_FLOOR = 150
const GUARD_TOP = 50
const POST_W = 60
const POST_D = 40
const FOOT: Vec3 = [120, 8, 100]

function guardOf(p: Params): { W: number; postH: number; panelH: number; posts: number[] } {
  const W = parseInt(str(p, 'width', '1000'), 10) || 1000
  const postH = parseInt(str(p, 'height', '2200'), 10) || 2200
  const which = str(p, 'posts', 'both')
  const xp = W / 2 + 5 + POST_W / 2
  const posts = which === 'none' ? [] : which === 'one' ? [-xp] : [-xp, xp]
  return { W, postH, panelH: postH - GUARD_FLOOR - GUARD_TOP, posts }
}

const guardPanel: PartDef = {
  id: 'guard-mesh-panel',
  name: 'Machine guard panel',
  category: 'structural',
  blurb: 'Welded mesh fence panel with posts, for robot cells and machines',
  tags: [
    'machine guard', 'mesh panel', 'machine guarding', 'safety fence', 'guard fence', 'perimeter guarding', 'wire mesh', 'fence panel', 'guard post',
    'safety guarding', 'robot cell', 'cage', 'guarding', 'troax', 'axelent',
  ],
  doc: {
    price: 225,
    description:
      'A black steel frame with 20 × 100 mm welded mesh, held between yellow posts bolted to the floor. Chained panel to post to panel, it fences a robot cell or the dangerous side of a machine, with the floor gap and height chosen so nobody reaches the hazard.',
  },
  params: [
    { key: 'width', label: 'Panel width', type: 'enum', default: '1000', group: 'Guard', options: opts(['200', '300', '500', '700', '800', '1000', '1200', '1500'], (v) => `${v} mm`) },
    { key: 'height', label: 'Post height', type: 'enum', default: '2200', group: 'Guard', options: opts(['1400', '2000', '2200'], (v) => `${v} mm`) },
    { key: 'posts', label: 'Posts', type: 'enum', default: 'both', group: 'Guard', options: [{ value: 'both', label: 'Both ends' }, { value: 'one', label: 'Left end, to chain panels' }, { value: 'none', label: 'None' }] },
  ],
  solids: (p) => {
    const g = guardOf(p)
    const frame: MatRef = { color: '#1E2024', metal: 0.3, rough: 0.55, density: 7.85, name: 'Powder-coated steel, RAL 9005' }
    const y0 = GUARD_FLOOR
    const y1 = GUARD_FLOOR + g.panelH
    const out: Solid[] = [
      { kind: 'box', mat: frame, size: [20, g.panelH, 20], at: [-g.W / 2 + 10, (y0 + y1) / 2, 0] },
      { kind: 'box', mat: frame, size: [20, g.panelH, 20], at: [g.W / 2 - 10, (y0 + y1) / 2, 0] },
      { kind: 'box', mat: frame, size: [g.W - 40, 20, 20], at: [0, y0 + 10, 0] },
      { kind: 'box', mat: frame, size: [g.W - 40, 20, 20], at: [0, y1 - 10, 0] },
    ]
    for (let x = -g.W / 2 + 40; x <= g.W / 2 - 40 + 0.1; x += 20) out.push({ kind: 'box', mat: frame, size: [3, g.panelH - 40, 3], at: [x, (y0 + y1) / 2, 0] })
    for (let y = y0 + 100; y < y1 - 30; y += 100) out.push({ kind: 'box', mat: frame, size: [g.W - 40, 3, 3], at: [0, y, 3] })
    for (const x of g.posts) {
      out.push({ kind: 'box', mat: YELLOW, size: [POST_W, g.postH - FOOT[1], POST_D], at: [x, FOOT[1] + (g.postH - FOOT[1]) / 2, 0], bevel: 1.5 })
      out.push({ kind: 'box', mat: YELLOW, size: FOOT, at: [x, FOOT[1] / 2, 0], bevel: 1 })
      for (const y of [y0 + 200, y1 - 200]) out.push({ kind: 'box', mat: 'steel', size: [20, 40, 30], at: [x - Math.sign(x) * (POST_W / 2 + 5), y, 0], noCollide: true })
    }
    return out
  },
  ports: (p) => {
    const g = guardOf(p)
    const out: Port[] = []
    const left = g.posts.length ? g.posts[0] - POST_W / 2 : -g.W / 2
    const right = g.posts.length > 1 ? g.posts[1] + POST_W / 2 : g.W / 2
    out.push(face('end-a', 'Left end', [left, g.postH / 2, 0], LEFT))
    out.push(face('end-b', 'Right end', [right, g.postH / 2, 0], RIGHT))
    let i = 0
    for (const x of g.posts) for (const dx of [-40, 40]) for (const dz of [-35, 35]) out.push(mech('hole', `anchor${i++}`, 'M10 floor anchor', [x + dx, 0, dz], DOWN, 10, 'anchors'))
    return out
  },
  mass: (p) => {
    const g = guardOf(p)
    return ((g.W * g.panelH) / 1e6) * 9000 + g.posts.length * ((g.postH / 1000) * 4500 + 2500)
  },
  price: (p) => {
    const g = guardOf(p)
    return Math.round(35 + ((g.W * g.panelH) / 1e6) * 50 + g.posts.length * 45)
  },
  readouts: (p) => {
    const g = guardOf(p)
    return [
      { label: 'Panel', value: `${g.W} × ${g.panelH} mm, ${GUARD_FLOOR} mm off the floor` },
      { label: 'Mesh', value: '20 × 100 mm, 3 mm wire' },
      { label: 'Reach through', value: 'Keep the hazard at least 120 mm behind the mesh (ISO 13857, 20 mm slot)' },
      { label: 'Top of guard', value: `${GUARD_FLOOR + g.panelH} mm` },
      { label: 'Posts', value: g.posts.length ? `${g.posts.length} × ${POST_W} × ${POST_D} mm, 4 × M10 anchors each` : 'None, fits between existing posts' },
    ]
  },
}

/* ================================================================== */
/* VFD                                                                 */
/* ================================================================== */

const VFDS: Record<string, { w: number; h: number; d: number; out: number; in: number; price: number; mass: number }> = {
  '0.37': { w: 72, h: 142, d: 130, out: 2.4, in: 5.9, price: 140, mass: 800 },
  '0.75': { w: 72, h: 142, d: 130, out: 4.2, in: 10.2, price: 165, mass: 900 },
  '1.5': { w: 105, h: 142, d: 150, out: 7.5, in: 17.6, price: 230, mass: 1450 },
  '2.2': { w: 140, h: 184, d: 152, out: 10, in: 24, price: 290, mass: 2050 },
}

const vfdWatts = (p: Params): number => ((parseFloat(str(p, 'power', '0.75')) || 0.75) * 1000 * num(p, 'load', 50)) / 100 / 0.95 + 12

const vfd: PartDef = {
  id: 'vfd',
  name: 'Variable frequency drive (VFD)',
  category: 'motion',
  blurb: 'Single-phase in, three-phase out, for motors to 2.2 kW',
  tags: [
    'vfd', 'variable frequency drive', 'inverter', 'frequency inverter', 'ac drive', 'variable speed drive', 'vsd', 'frequency converter',
    'speed controller', 'single phase to three phase', 'sinamics v20', 'altivar', 'atv12', 'acs150',
  ],
  doc: {
    price: 165,
    description:
      'Runs a three-phase motor from a single-phase supply at any speed, by making three phases at the frequency it is asked for. The motor is wired delta for 230 V. Speed comes from a 0-10 V input or the keypad, start and direction from two digital inputs fed by its own 24 V.',
  },
  params: [
    { key: 'power', label: 'Motor', type: 'enum', default: '0.75', group: 'Drive', options: opts(Object.keys(VFDS), (v) => `${v} kW`) },
    { key: 'load', label: 'Working at', type: 'number', unit: '%', default: 50, min: 0, max: 100, step: 5, group: 'Control' },
  ],
  solids: (p) => {
    const v = pick(VFDS, p, 'power', '0.75')
    return [
      { kind: 'box', mat: ANTHRACITE, size: [v.w, v.h, v.d - 4], at: [0, v.h / 2, (v.d - 4) / 2], bevel: 2 },
      { kind: 'box', mat: PALE, size: [v.w - 6, v.h * 0.42, 4], at: [0, v.h * 0.68, v.d - 2], bevel: 1 },
      { kind: 'box', mat: { color: '#1A0606', emissive: '#FF4A3A', emissiveIntensity: 0.6, rough: 0.3, density: 0.01 }, size: [v.w * 0.5, 12, 0.6], at: [0, v.h * 0.78, v.d + 0.3], noCollide: true },
      { kind: 'cyl', mat: BLACK, r: 8, h: 4, at: [0, v.h * 0.6, v.d + 2], rot: [90, 0, 0], seg: 20, noCollide: true },
      { kind: 'box', mat: { color: '#2F9E5B', rough: 0.5, density: 0.01 }, size: [v.w - 16, 8, 0.6], at: [0, v.h * 0.3, v.d - 3.7], noCollide: true },
      ...[-1, 0, 1].map((k): Solid => ({ kind: 'box', mat: HOLE, size: [v.w * 0.22, 1, 3], at: [k * v.w * 0.28, v.h + 0.2, v.d * 0.5], noCollide: true })),
    ]
  },
  ports: (p) => {
    const v = pick(VFDS, p, 'power', '0.75')
    const lx = across(3, v.w * 0.3).map((x) => x - v.w * 0.25)
    const mx = across(4, v.w * 0.38).map((x) => x + v.w * 0.22)
    const cx = across(5, v.w - 20)
    const zt = v.d * 0.6
    return [
      term('l', 'L, live in', [lx[0], 0, zt], DOWN, 'passive', v.in * 1.1),
      term('n', 'N, neutral in', [lx[1], 0, zt], DOWN, 'passive', v.in * 1.1),
      term('e', 'PE, earth in', [lx[2], 0, zt], DOWN, 'gnd', v.in * 1.1),
      term('u', 'U, motor', [mx[0], 0, zt], DOWN, 'power', v.out * 1.5),
      term('v', 'V, motor', [mx[1], 0, zt], DOWN, 'power', v.out * 1.5),
      term('w', 'W, motor', [mx[2], 0, zt], DOWN, 'power', v.out * 1.5),
      term('pe', 'PE, motor earth', [mx[3], 0, zt], DOWN, 'gnd', v.out * 1.5),
      term('DI1', 'DI1, run forward', [cx[0], v.h * 0.3, v.d], FRONT, 'io', 0.01),
      term('DI2', 'DI2, reverse', [cx[1], v.h * 0.3, v.d], FRONT, 'io', 0.01),
      term('AI1', 'AI1, speed 0-10 V', [cx[2], v.h * 0.3, v.d], FRONT, 'analog', 0.01),
      term('24V', '+24 V for the inputs', [cx[3], v.h * 0.3, v.d], FRONT, 'power', 0.1),
      term('COM', 'COM, 0 V for the inputs', [cx[4], v.h * 0.3, v.d], FRONT, 'gnd', 0.1),
      face('wall', 'Back, panel fixing', [0, v.h / 2, 0], BACK),
    ]
  },
  electrical: {
    devices: (p) => [
      res('l', 'n', (230 * 230) / vfdWatts(p)),
      res('e', 'n', 2e6),
      short('pe', 'e'),
      ...['u', 'v', 'w'].map((id) => res(id, 'e', 1e6)),
      { type: 'vsource', a: '24V', b: 'COM', v: 24, rint: 50 },
      res('DI1', 'COM', 3500), res('DI2', 'COM', 3500), res('AI1', 'COM', 30000),
    ],
    supplies: ['24V'],
    limits: { vmax: 264 },
  },
  mass: (p) => pick(VFDS, p, 'power', '0.75').mass,
  price: (p) => pick(VFDS, p, 'power', '0.75').price,
  readouts: (p) => {
    const v = pick(VFDS, p, 'power', '0.75')
    return [
      { label: 'Input', value: `1-phase 200 to 240 V, ${v.in} A at full load` },
      { label: 'Output', value: `3-phase 0 to 230 V, ${v.out} A, 0.5 to 400 Hz` },
      { label: 'Motor', value: `Up to ${str(p, 'power', '0.75')} kW, wired delta for 230 V` },
      { label: 'Draws now', value: `${Math.round(vfdWatts(p))} W, ${(vfdWatts(p) / 230).toFixed(1)} A` },
      { label: 'Overload', value: '150 % for 60 s' },
    ]
  },
}

registerParts([
  plc, ioModule, hmi,
  contactor, overload, mpcb, interfaceRelay, safetyRelay, isolator, pilot, stackLight, limitSwitch,
  dinTerminal, wiringDuct, cableGland, enclosure,
  inductionMotor, vfd, wormGearbox, planetaryGearbox, jawCoupling,
  cylinderIso, cylinderRound, solenoidValve, frl, compressor,
  inductiveSensor, photoSensor, encoder, sLoadCell, lightCurtain, guardPanel,
])
