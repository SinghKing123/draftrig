import type { DeviceModel, Material, Params, PartDef, Port, Solid, Vec3 } from '../kernel/types'
import { registerParts } from '../kernel/registry'
import { bool, num, str } from './_helpers'
import { REGION_PARAM, mainsPorts, regionStandard, volts } from './setup'

/**
 * A part Drafter makes on the spot.
 *
 * No catalogue holds everything people ask for. A request for a Mac mini on a
 * desk, a beeper on a handlebar or a press brake in a workshop should not end
 * at "that part is not in the catalogue": the assistant knows roughly what the
 * thing is, how big it is, what it weighs, what it draws and what plugs into
 * it, and that is enough to plan around while saying plainly where the
 * figures came from.
 *
 * It is one definition, like the generic kitchen appliance, and the thing it
 * stands for rides in its parameters as a small JSON spec. That is the whole
 * trick. A document is data, so a part that lives in a document has to be
 * data too: the spec saves, undoes, copies and opens on another machine with
 * the build, and every consumer that already reads a part through its params
 * (geometry, ports, the solver, mass, price, the parts list) reads this one
 * the same way. There is no second registry to keep in step.
 *
 * Figures are from memory and it says so: `madeBy` puts that beside the name
 * in the inspector and the parts list. Width, height, depth and watts stay
 * editable, so whoever measures the real thing can correct it.
 */

export const MADE_ID = 'made-part'

export type MadeFace = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom'

export type MadePortType =
  /** A captive lead with the region's wall plug. */
  | 'mains'
  /** An IEC C14 inlet, for a detachable kettle-style lead. */
  | 'iec'
  | 'hdmi'
  | 'displayport'
  | 'usb-c'
  | 'usb-a'
  | 'ethernet'
  | 'thunderbolt'
  /** A DC power input: two terminals, + and gnd. */
  | 'dc-in'
  /** A DC output, for a supply or a battery pack: two terminals. */
  | 'dc-out'
  /** One electrical terminal: a GPIO, a signal, a speaker lead. */
  | 'pin'
  /** A fixing hole. `size` is the screw, M-size in mm. */
  | 'mount'
  /** A flat face that sits on or bolts to something. */
  | 'face'

export interface MadeShape {
  kind: 'box' | 'cyl'
  /** Centre, mm, in the part's frame (origin at the centre of its underside). */
  at: Vec3
  /** Box: [w, h, d] mm. */
  size?: Vec3
  /** Cylinder: radius and length, mm, along `axis`. */
  r?: number
  h?: number
  axis?: 'x' | 'y' | 'z'
  color?: string
}

export interface MadePort {
  id: string
  type: MadePortType
  label?: string
  /** Which face it is on. Where on that face, if `at` is not given, is shared out evenly. */
  face?: MadeFace
  at?: Vec3
  /** For dc-in and dc-out. */
  volts?: number
  /** For a mount: the screw size, mm. */
  size?: number
}

export interface MadeSpec {
  v: 1
  name: string
  /** One line: what it is. */
  what?: string
  /** Overall [w, h, d] mm, as the maker would quote it. */
  size: Vec3
  shapes?: MadeShape[]
  color?: string
  finish?: 'plastic' | 'metal' | 'rubber' | 'wood' | 'glass'
  /** Kilograms. */
  kg: number
  /** Typical street price, USD. */
  price: number
  /** What it draws in use, watts. */
  watts?: number
  ports?: MadePort[]
  /** Who made it. Drafter's figures are from memory. */
  by: 'drafter' | 'you'
}

const FACES: MadeFace[] = ['front', 'back', 'left', 'right', 'top', 'bottom']
const PORT_TYPES: MadePortType[] = ['mains', 'iec', 'hdmi', 'displayport', 'usb-c', 'usb-a', 'ethernet', 'thunderbolt', 'dc-in', 'dc-out', 'pin', 'mount', 'face']

/** The part as it stands before anything has been made: a box, so a sweep of the params still builds. */
const BLANK: MadeSpec = { v: 1, name: 'Made part', size: [100, 60, 100], kg: 0.5, price: 0, by: 'drafter' }

/* ------------------------------------------------------------------ */
/* Reading and checking a spec                                         */
/* ------------------------------------------------------------------ */

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
const vec = (v: unknown): Vec3 | null =>
  Array.isArray(v) && v.length === 3 && v.every(finite) ? (v.map(Number) as Vec3) : null
const hex = (v: unknown): string | undefined =>
  typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim() : undefined
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const slug = (v: string): string => v.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 16)

/**
 * A spec from anywhere — a model's tool call, a saved part, a document from
 * an older build — made safe to draw, or a reason it cannot be.
 *
 * Sizes are clamped rather than refused: a part 30 m long is a mistake to
 * point out, not a reason to lose the turn. What is refused is a spec with no
 * name or no size, because there is nothing to draw.
 */
export function checkSpec(raw: unknown): { spec: MadeSpec; notes: string[] } | { error: string } {
  if (!raw || typeof raw !== 'object') return { error: 'the part must be an object' }
  const r = raw as Record<string, unknown>
  const notes: string[] = []
  const name = text(r.name, 60)
  if (!name) return { error: 'give the part a name' }
  const size = vec(r.size)
  if (!size) return { error: 'size must be [width, height, depth] in mm' }
  const big = size.map((n) => clamp(Math.abs(n), 1, 20000)) as Vec3
  if (big.some((n, i) => n !== Math.abs(size[i]))) notes.push('size was clamped to between 1 mm and 20 m')

  const shapes: MadeShape[] = []
  for (const s of Array.isArray(r.shapes) ? r.shapes.slice(0, 32) : []) {
    if (!s || typeof s !== 'object') continue
    const o = s as Record<string, unknown>
    const at = vec(o.at) ?? [0, big[1] / 2, 0]
    const color = hex(o.color)
    if (o.kind === 'cyl' && finite(o.r) && finite(o.h)) {
      const axis = o.axis === 'x' || o.axis === 'z' ? o.axis : 'y'
      shapes.push({ kind: 'cyl', at, r: clamp(Math.abs(o.r), 0.2, 10000), h: clamp(Math.abs(o.h), 0.2, 20000), axis, ...(color ? { color } : {}) })
    } else {
      const sz = vec(o.size)
      if (!sz) continue
      shapes.push({ kind: 'box', at, size: sz.map((n) => clamp(Math.abs(n), 0.2, 20000)) as Vec3, ...(color ? { color } : {}) })
    }
  }
  if (Array.isArray(r.shapes) && r.shapes.length > 32) notes.push('only the first 32 shapes were kept')

  const ports: MadePort[] = []
  const used = new Set<string>()
  let mains = 0
  for (const s of Array.isArray(r.ports) ? r.ports.slice(0, 32) : []) {
    if (!s || typeof s !== 'object') continue
    const o = s as Record<string, unknown>
    const type = PORT_TYPES.includes(o.type as MadePortType) ? (o.type as MadePortType) : null
    if (!type) {
      notes.push(`a port of type "${String(o.type)}" was left out; types are ${PORT_TYPES.join(', ')}`)
      continue
    }
    if (type === 'mains' || type === 'iec') {
      if (mains++) {
        notes.push('only one mains connection is kept')
        continue
      }
    }
    let id = slug(text(o.id, 24) || type)
    if (!id) id = type.replace(/-/g, '')
    while (used.has(id) || ['l', 'n', 'e'].includes(id)) id = `${id}_${used.size + 1}`
    used.add(id)
    const face = FACES.includes(o.face as MadeFace) ? (o.face as MadeFace) : undefined
    const at = vec(o.at) ?? undefined
    ports.push({
      id,
      type,
      ...(text(o.label, 40) ? { label: text(o.label, 40) } : {}),
      ...(face ? { face } : {}),
      ...(at ? { at } : {}),
      ...((type === 'dc-in' || type === 'dc-out') ? { volts: finite(o.volts) ? clamp(Math.abs(o.volts), 0.5, 1000) : 5 } : {}),
      ...(type === 'mount' && finite(o.size) ? { size: clamp(Math.abs(o.size), 1, 64) } : {}),
    })
  }
  if (Array.isArray(r.ports) && r.ports.length > 32) notes.push('only the first 32 ports were kept')

  const kg = finite(r.kg) ? clamp(Math.abs(r.kg), 0.001, 50000) : 1
  if (!finite(r.kg)) notes.push('no weight was given, 1 kg was assumed')
  const price = finite(r.price) ? clamp(Math.abs(r.price), 0, 5_000_000) : 0
  const watts = finite(r.watts) ? clamp(Math.abs(r.watts), 0, 100000) : undefined
  const finish = ['plastic', 'metal', 'rubber', 'wood', 'glass'].includes(String(r.finish)) ? (r.finish as MadeSpec['finish']) : undefined
  const powered = ports.some((p) => p.type === 'mains' || p.type === 'iec' || p.type === 'dc-in')
  if (watts && !powered) notes.push('it has a power figure but no mains or dc-in port, so nothing draws it')

  const spec: MadeSpec = {
    v: 1,
    name,
    ...(text(r.what, 140) ? { what: text(r.what, 140) } : {}),
    size: big,
    ...(shapes.length ? { shapes } : {}),
    ...(hex(r.color) ? { color: hex(r.color) } : {}),
    ...(finish ? { finish } : {}),
    kg,
    price,
    ...(watts !== undefined ? { watts } : {}),
    ...(ports.length ? { ports } : {}),
    by: r.by === 'you' ? 'you' : 'drafter',
  }
  return { spec, notes }
}

/*
 * Parsing on every call would be parsing on every frame of a drag, so the
 * last few specs are kept by their text. A document rarely has more than a
 * handful of different made parts in it.
 */
const parsed = new Map<string, MadeSpec>()

export function specOf(p: Params): MadeSpec {
  const raw = str(p, 'spec', '')
  if (!raw) return BLANK
  const hit = parsed.get(raw)
  if (hit) return hit
  let spec = BLANK
  try {
    const out = checkSpec(JSON.parse(raw))
    if ('spec' in out) spec = out.spec
  } catch {
    spec = BLANK
  }
  if (parsed.size > 64) parsed.clear()
  parsed.set(raw, spec)
  return spec
}

/** Params for a made part: the spec, as text, and the region if it has a plug. */
export const madeParams = (spec: MadeSpec, region?: string): Params => ({
  spec: JSON.stringify(spec),
  ...(region ? { region } : {}),
})

/* ------------------------------------------------------------------ */
/* Size, as made or as corrected                                       */
/* ------------------------------------------------------------------ */

/** The body, width by height by depth: what was typed over it, else as made. */
export function madeSize(p: Params): Vec3 {
  const s = specOf(p).size
  return [num(p, 'width', 0) || s[0], num(p, 'height', 0) || s[1], num(p, 'depth', 0) || s[2]]
}

/** How far each axis has been stretched from the size it was made at. */
const scaleOf = (p: Params): Vec3 => {
  const s = specOf(p).size
  const b = madeSize(p)
  return [b[0] / s[0], b[1] / s[1], b[2] / s[2]]
}

const wattsOf = (p: Params): number => num(p, 'watts', 0) || specOf(p).watts || 0

/* ------------------------------------------------------------------ */
/* Drawing it                                                          */
/* ------------------------------------------------------------------ */

const FINISH: Record<NonNullable<MadeSpec['finish']>, Omit<Material, 'color'>> = {
  plastic: { rough: 0.5, density: 1.2 },
  metal: { metal: 0.85, rough: 0.35, density: 2.7 },
  rubber: { rough: 0.9, density: 1.1 },
  wood: { rough: 0.7, density: 0.6 },
  glass: { rough: 0.1, clearcoat: 0.8, density: 2.4 },
}

function material(spec: MadeSpec, color?: string): Material {
  return { color: color ?? spec.color ?? '#5A6068', ...FINISH[spec.finish ?? 'plastic'] }
}

/** Where on a face a port sits, when it was only told which face. */
function onFace(face: MadeFace, i: number, n: number, b: Vec3): Vec3 {
  const [W, H, D] = b
  const t = n > 1 ? (i + 1) / (n + 1) - 0.5 : 0
  switch (face) {
    case 'front': return [t * W * 0.8, H * 0.45, D / 2]
    case 'back': return [t * W * 0.8, H * 0.45, -D / 2]
    case 'left': return [-W / 2, H * 0.45, t * D * 0.8]
    case 'right': return [W / 2, H * 0.45, t * D * 0.8]
    case 'top': return [t * W * 0.8, H, 0]
    case 'bottom': return [t * W * 0.8, 0, 0]
  }
}

const OUT: Record<MadeFace, Vec3> = {
  front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0], top: [0, 1, 0], bottom: [0, -1, 0],
}

/** The face a point is nearest, for a port given a position but no face. */
function nearestFace(at: Vec3, b: Vec3): MadeFace {
  const [W, H, D] = b
  const gaps: [MadeFace, number][] = [
    ['front', Math.abs(at[2] - D / 2)], ['back', Math.abs(at[2] + D / 2)],
    ['left', Math.abs(at[0] + W / 2)], ['right', Math.abs(at[0] - W / 2)],
    ['top', Math.abs(at[1] - H)], ['bottom', Math.abs(at[1])],
  ]
  return gaps.sort((a, c) => a[1] - c[1])[0][0]
}

interface Placed { port: MadePort; at: Vec3; dir: Vec3 }

/** Every port with a position and an outward direction, in the part's frame at its current size. */
function placePorts(p: Params): Placed[] {
  const spec = specOf(p)
  const b = madeSize(p)
  const k = scaleOf(p)
  const ports = spec.ports ?? []
  const counts = new Map<MadeFace, number>()
  const index = new Map<MadeFace, number>()
  for (const port of ports) if (!port.at) counts.set(port.face ?? 'back', (counts.get(port.face ?? 'back') ?? 0) + 1)
  return ports.map((port) => {
    if (port.at) {
      const at: Vec3 = [port.at[0] * k[0], port.at[1] * k[1], port.at[2] * k[2]]
      return { port, at, dir: OUT[port.face ?? nearestFace(at, b)] }
    }
    const face = port.face ?? 'back'
    const i = index.get(face) ?? 0
    index.set(face, i + 1)
    return { port, at: onFace(face, i, counts.get(face) ?? 1, b), dir: OUT[face] }
  })
}

const CONNECTOR_COLOR: Partial<Record<MadePortType, string>> = {
  hdmi: '#1A1C20', displayport: '#1A1C20', 'usb-c': '#2A2D33', 'usb-a': '#2050C0', ethernet: '#C9A640',
  thunderbolt: '#2A2D33', 'dc-in': '#1A1C20', 'dc-out': '#1A1C20', iec: '#15171A', mains: '#15171A', pin: '#C9A640',
}

function solids(p: Params): Solid[] {
  const spec = specOf(p)
  const b = madeSize(p)
  const k = scaleOf(p)
  const out: Solid[] = []
  if (spec.shapes?.length) {
    for (const s of spec.shapes) {
      const at: Vec3 = [s.at[0] * k[0], s.at[1] * k[1], s.at[2] * k[2]]
      const mat = material(spec, s.color)
      if (s.kind === 'cyl') {
        const axis = s.axis ?? 'y'
        const along = axis === 'x' ? k[0] : axis === 'z' ? k[2] : k[1]
        const across = axis === 'x' ? Math.min(k[1], k[2]) : axis === 'z' ? Math.min(k[0], k[1]) : Math.min(k[0], k[2])
        const rot: Vec3 = axis === 'x' ? [0, 0, 90] : axis === 'z' ? [90, 0, 0] : [0, 0, 0]
        out.push({ kind: 'cyl', mat, r: (s.r ?? 10) * across, h: (s.h ?? 10) * along, seg: 28, at, rot })
      } else {
        const sz = s.size ?? [10, 10, 10]
        const size: Vec3 = [sz[0] * k[0], sz[1] * k[1], sz[2] * k[2]]
        out.push({ kind: 'box', mat, size, at, bevel: Math.min(2, Math.min(...size) * 0.08) })
      }
    }
  } else {
    out.push({ kind: 'box', mat: material(spec), size: b, at: [0, b[1] / 2, 0], bevel: Math.min(4, Math.min(...b) * 0.06) })
  }
  /* The connectors, small and dark on the face they are on, so a port is
     something you can see as well as a dot to wire to. */
  for (const { port, at, dir } of placePorts(p)) {
    const c = CONNECTOR_COLOR[port.type]
    if (!c) continue
    const w = port.type === 'iec' || port.type === 'mains' ? 26 : port.type === 'hdmi' ? 15 : port.type === 'ethernet' ? 16 : port.type === 'pin' ? 2.5 : 9
    const h = port.type === 'iec' || port.type === 'mains' ? 20 : port.type === 'ethernet' ? 13 : port.type === 'pin' ? 2.5 : 4
    const flat: Vec3 = dir[0] !== 0 ? [1.2, h, w] : dir[2] !== 0 ? [w, h, 1.2] : [w, 1.2, h]
    out.push({ kind: 'box', mat: { color: c, rough: 0.4, density: 1 }, size: flat, at: [at[0] - dir[0] * 0.4, at[1] - dir[1] * 0.4, at[2] - dir[2] * 0.4], noCollide: true })
  }
  return out
}

/* ------------------------------------------------------------------ */
/* Terminals and the electrical model                                  */
/* ------------------------------------------------------------------ */

const DATA_LABEL: Partial<Record<MadePortType, string>> = {
  hdmi: 'HDMI', displayport: 'DisplayPort', 'usb-c': 'USB-C', 'usb-a': 'USB-A', ethernet: 'Ethernet', thunderbolt: 'Thunderbolt',
}

function ports(p: Params): Port[] {
  const out: Port[] = []
  for (const { port, at, dir } of placePorts(p)) {
    const label = port.label
    switch (port.type) {
      case 'mains':
        out.push(...mainsPorts(at, dir, '', [8, 0, 0], regionStandard(p), 'plug'))
        break
      case 'iec':
        out.push(...mainsPorts(at, dir))
        break
      case 'dc-in':
      case 'dc-out': {
        const v = port.volts ?? 5
        const side: Vec3 = dir[0] !== 0 ? [0, 0, 4] : [4, 0, 0]
        const name = label ?? `${port.type === 'dc-in' ? 'DC in' : 'DC out'} ${v} V`
        out.push(
          { id: port.id, label: `${name} +`, kind: 'electrical', pos: [at[0] - side[0], at[1], at[2] - side[2]], dir, role: 'power', imax: 10, solderable: false },
          { id: `${port.id}_gnd`, label: `${name} −`, kind: 'electrical', pos: [at[0] + side[0], at[1], at[2] + side[2]], dir, role: 'gnd', imax: 10, solderable: false },
        )
        break
      }
      case 'pin':
        out.push({ id: port.id, label: label ?? port.id.toUpperCase(), kind: 'electrical', pos: at, dir, role: 'io', imax: 1, solderable: false })
        break
      case 'mount':
        out.push({ id: port.id, label: label ?? `M${port.size ?? 4} fixing`, kind: 'mechanical', pos: at, dir, mate: { type: 'hole', size: port.size ?? 4 } })
        break
      case 'face':
        out.push({ id: port.id, label: label ?? 'Mounting face', kind: 'mechanical', pos: at, dir, mate: { type: 'face' } })
        break
      default:
        out.push({ id: port.id, label: label ?? DATA_LABEL[port.type] ?? port.id, kind: 'electrical', pos: at, dir, role: 'io', imax: 0.5, solderable: false })
    }
  }
  return out
}

function devices(p: Params): DeviceModel[] {
  const spec = specOf(p)
  const on = bool(p, 'on', true)
  const w = Math.max(0.1, on ? wattsOf(p) : 0.1)
  const list = spec.ports ?? []
  const out: DeviceModel[] = []
  const mainsIn = list.some((x) => x.type === 'mains' || x.type === 'iec')
  if (mainsIn) {
    const v = volts(p)
    out.push({ type: 'resistor', a: 'l', b: 'n', r: (v * v) / w }, { type: 'resistor', a: 'e', b: 'n', r: 2e6 })
  }
  /* Draw comes in once. With a mains inlet the DC inputs are only there to
     be wired to, not a second load; with none, the first DC input takes it. */
  let drawn = mainsIn
  for (const port of list) {
    const v = port.volts ?? 5
    if (port.type === 'dc-in') {
      out.push({ type: 'resistor', a: port.id, b: `${port.id}_gnd`, r: drawn ? 1e6 : (v * v) / w })
      drawn = true
    } else if (port.type === 'dc-out') {
      out.push({ type: 'vsource', v, a: port.id, b: `${port.id}_gnd`, rint: 0.05 })
    }
  }
  return out
}

/* ------------------------------------------------------------------ */
/* The part                                                            */
/* ------------------------------------------------------------------ */

const hasMains = (p: Params): boolean => (specOf(p).ports ?? []).some((x) => x.type === 'mains')
const powered = (p: Params): boolean => (specOf(p).ports ?? []).some((x) => x.type === 'mains' || x.type === 'iec' || x.type === 'dc-in')

const made: PartDef = {
  id: MADE_ID,
  name: 'Made part',
  category: 'module',
  blurb: 'A part Drafter made for this build, at the size and figures it gave',
  tags: [],
  unlisted: true,
  doc: {
    description:
      'Made on the spot for a thing the catalogue does not have. Its size, weight, price and power are from the assistant\'s memory of the product, not checked data: measure the real one and correct them here.',
  },
  params: [
    { key: 'spec', label: 'Spec', type: 'text', default: '', showIf: () => false },
    { ...REGION_PARAM, showIf: hasMains },
    { key: 'width', label: 'Width', type: 'number', unit: 'mm', default: 0, min: 0, max: 20000, step: 1, group: 'Size', help: '0 keeps the size it was made at.' },
    { key: 'height', label: 'Height', type: 'number', unit: 'mm', default: 0, min: 0, max: 20000, step: 1, group: 'Size' },
    { key: 'depth', label: 'Depth', type: 'number', unit: 'mm', default: 0, min: 0, max: 20000, step: 1, group: 'Size' },
    { key: 'watts', label: 'Draw', type: 'number', unit: 'W', default: 0, min: 0, max: 100000, step: 1, group: 'Power', help: '0 keeps the figure it was made with.', showIf: powered },
    { key: 'on', label: 'Running', type: 'bool', default: true, group: 'Control', showIf: powered },
  ],
  solids,
  ports,
  electrical: { devices, limits: { vmax: 400 } },
  mass: (p) => specOf(p).kg * 1000,
  price: (p) => specOf(p).price,
  nameOf: (p) => specOf(p).name,
  madeBy: (p) => (specOf(p).by === 'you' ? undefined : 'Made by Drafter · figures from memory'),
  readouts: (p) => {
    const spec = specOf(p)
    const [W, H, D] = madeSize(p)
    const w = wattsOf(p)
    const list = spec.ports ?? []
    return [
      { label: 'Made by', value: spec.by === 'you' ? 'you' : 'Drafter, from memory — check before buying' },
      ...(spec.what ? [{ label: 'What', value: spec.what }] : []),
      { label: 'Size', value: `${Math.round(W)} × ${Math.round(H)} × ${Math.round(D)} mm` },
      { label: 'Weight', value: spec.kg >= 1 ? `${spec.kg.toFixed(1)} kg` : `${Math.round(spec.kg * 1000)} g` },
      ...(w ? [{ label: 'Draws', value: `${w} W` }] : []),
      ...(list.length ? [{ label: 'Connections', value: list.map((x) => x.label ?? DATA_LABEL[x.type] ?? x.type).join(', ') }] : []),
    ]
  },
}

registerParts([made])
