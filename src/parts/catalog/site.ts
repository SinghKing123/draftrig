import type { DeviceModel, Material, MatRef, ParamSpec, Params, PartDef, Port, Profile, Solid, Vec2, Vec3 } from '../kernel/types'
import { registerParts } from '../kernel/registry'
import { bool, circle, num, str } from './_helpers'
import { WALL } from './_mains'

/**
 * Site and installation parts: what a building is framed, fixed and wired with.
 *
 * Timber, sheet, anchors, strut and its fittings, conduit, boxes and the
 * consumer unit; then the clamps, brackets and bands that put equipment on a
 * pole, a tube, a beam or a handlebar. Everything is drawn at its catalogue
 * size from boxes, rings and swept rod, with the fixings as ports where the
 * holes and threads really are.
 *
 * Load figures are the recommended (already factored) working values a
 * maker's table gives for a typical product of that size, rounded and
 * labelled "about". They are there to pick the right size of thing, not to
 * sign off a design: an anchor in particular depends on the concrete, the
 * edge distance and whether the slab is cracked.
 */

/* ================================================================== */
/* Shared                                                              */
/* ================================================================== */

const DARK: Material = { color: '#0A0C0F', rough: 0.9, density: 0.01 }
const GALV: Material = { color: '#B7BDC3', metal: 1, rough: 0.42, density: 7.85, name: 'Pre-galvanised steel' }
const HDG: Material = { color: '#9CA2A5', metal: 0.85, rough: 0.62, density: 7.85, name: 'Hot-dip galvanised steel' }
const SS316: Material = { color: '#B9BEC4', metal: 1, rough: 0.26, density: 8.0, name: 'Stainless 316' }
const EMT_STEEL: Material = { color: '#C3C8CD', metal: 1, rough: 0.3, density: 7.85, name: 'Galvanised steel tube' }
const IRON: Material = { color: '#6B7075', metal: 0.75, rough: 0.6, density: 7.3, name: 'Malleable iron, zinc plated' }
const EPDM: Material = { color: '#151617', rough: 0.95, density: 1.3, name: 'EPDM rubber' }
const NYLON: Material = { color: '#D8D8D2', rough: 0.6, density: 1.14, name: 'Nylon 6' }
const PVC_WHITE: Material = { color: '#ECEBE6', rough: 0.5, density: 1.4, name: 'PVC, white' }
const PVC_GREY: Material = { color: '#8F9499', rough: 0.55, density: 1.4, name: 'PVC, grey' }
const PVC_BLACK: Material = { color: '#1A1B1D', rough: 0.6, density: 1.4, name: 'PVC, black' }
const TIMBER: Material = { color: '#DDC193', rough: 0.8, density: 0.5, name: 'Kiln-dried spruce' }
const OSB: Material = { color: '#C7A266', rough: 0.88, density: 0.62, name: 'OSB/3' }
const BAR_ALU: Material = { color: '#1C1F23', metal: 0.6, rough: 0.42, density: 2.7, name: 'Aluminium 6061, black anodised' }
const ENAMEL: Material = { color: '#F0EFEA', rough: 0.45, density: 7.85, name: 'Powder-coated steel' }
const DEVICE: Material = { color: '#F4F3EF', rough: 0.55, density: 1.4, name: 'Polycarbonate' }
const BLACK_DEVICE: Material = { color: '#1E2023', rough: 0.55, density: 1.4, name: 'Moulded phenolic' }

/** Finishes a steel fitting is sold in, with what each does to the price. */
const FINISH: Record<string, { mat: MatRef; label: string; k: number }> = {
  zinc: { mat: 'steel-zinc', label: 'Zinc plated', k: 1 },
  pg: { mat: GALV, label: 'Pre-galvanised', k: 1 },
  hdg: { mat: HDG, label: 'Hot-dip galvanised', k: 1.35 },
  a2: { mat: 'stainless-304', label: 'Stainless A2 (304)', k: 2.4 },
  a4: { mat: SS316, label: 'Stainless A4 (316)', k: 3.2 },
}

function finishParam(keys: string[], def: string): ParamSpec {
  return {
    key: 'finish', label: 'Finish', type: 'enum', default: def, group: 'Finish',
    options: keys.map((k) => ({ value: k, label: FINISH[k].label })),
  }
}

const fin = (p: Params, d = 'zinc') => FINISH[str(p, 'finish', d)] ?? FINISH[d]

/** Across-flats of an ISO hex nut, mm. */
const AF: Record<number, number> = { 4: 7, 5: 8, 6: 10, 8: 13, 10: 16, 12: 18, 16: 24 }
const afOf = (d: number): number => AF[d] ?? d * 1.6
/** Radius to the corners of a hex with the given across-flats. */
const hexR = (af: number): number => af / Math.sqrt(3)
/** Tensile stress area of a coarse metric thread, mm². */
const AS: Record<number, number> = { 6: 20.1, 8: 36.6, 10: 58, 12: 84.3, 16: 157 }

/** "M10" or "M10x90" to its diameter. */
const mOf = (s: string, d = 10): number => parseFloat(s.replace(/^M/i, '')) || d

/** A hex nut standing on the Y axis with its underside at `y`. */
function nut(d: number, y: number, mat: MatRef, x = 0, z = 0): Solid {
  const h = d * 0.8
  return { kind: 'cyl', mat, r: hexR(afOf(d)), h, seg: 6, at: [x, y + h / 2, z], chamfer: d * 0.08 }
}

function annulus(rOut: number, rIn: number, cx = 0, cy = 0, seg = 32): Profile {
  return { outline: circle(rOut, cx, cy, seg), holes: [circle(rIn, cx, cy, seg)] }
}

/** A ring whose axis runs along X, centred at height `cy`. */
function ringX(rOut: number, rIn: number, width: number, cy: number, mat: MatRef, x = 0, seg = 32): Solid {
  return { kind: 'extrude', mat, profile: annulus(rOut, rIn, 0, cy, seg), depth: width, rot: [0, 90, 0], at: [x, 0, 0] }
}

/** Part of an annulus, from `a0` to `a1` degrees counter-clockwise, as a closed outline. */
function arcBand(rOut: number, rIn: number, a0: number, a1: number, cx: number, cy: number, seg = 20): Profile {
  const pts: Vec2[] = []
  const at = (i: number) => ((a0 + ((a1 - a0) * i) / seg) * Math.PI) / 180
  for (let i = 0; i <= seg; i++) pts.push([cx + Math.cos(at(i)) * rOut, cy + Math.sin(at(i)) * rOut])
  for (let i = seg; i >= 0; i--) pts.push([cx + Math.cos(at(i)) * rIn, cy + Math.sin(at(i)) * rIn])
  return { outline: pts }
}

type Mate = NonNullable<Port['mate']>

const mech = (id: string, label: string, pos: Vec3, dir: Vec3, mate: Mate, groupId?: string): Port =>
  groupId ? { id, label, kind: 'mechanical', pos, dir, mate, groupId } : { id, label, kind: 'mechanical', pos, dir, mate }

const face = (id: string, label: string, pos: Vec3, dir: Vec3): Port => mech(id, label, pos, dir, { type: 'face' })

const UP: Vec3 = [0, 1, 0]
const DOWN: Vec3 = [0, -1, 0]

/* ================================================================== */
/* Timber and sheet                                                    */
/* ================================================================== */

const JOISTS: Record<string, { w: number; h: number; label: string; us?: boolean }> = {
  '47x75': { w: 47, h: 75, label: '47 × 75 (3 × 2)' },
  '47x100': { w: 47, h: 100, label: '47 × 100 (4 × 2)' },
  '47x150': { w: 47, h: 150, label: '47 × 150 (6 × 2)' },
  '47x175': { w: 47, h: 175, label: '47 × 175 (7 × 2)' },
  '47x195': { w: 47, h: 195, label: '47 × 195 (8 × 2)' },
  '47x225': { w: 47, h: 225, label: '47 × 225 (9 × 2)' },
  '2x8': { w: 38, h: 184, label: '2 × 8 (38 × 184)', us: true },
  '2x10': { w: 38, h: 235, label: '2 × 10 (38 × 235)', us: true },
  '2x12': { w: 38, h: 286, label: '2 × 12 (38 × 286)', us: true },
}

const joistOf = (p: Params) => JOISTS[str(p, 'size', '47x150')] ?? JOISTS['47x150']

/**
 * Clear span as a domestic floor joist, metres.
 *
 * A straight-line fit to the published tables (1.5 kN/m² imposed, light
 * dead load, 400 mm centres), which land close to twenty times the depth for
 * C24. It is good for choosing a size, and a building inspector will still
 * want the table itself.
 */
function joistSpan(w: number, h: number, grade: string, centres: number): number {
  const k = (grade === 'C24' ? 20.3 : 19.1) * Math.cbrt(w / 47) * (centres === 600 ? 0.86 : 1)
  return Math.max(0, (h / 1000) * k - 0.05)
}

const timberJoist: PartDef = {
  id: 'timber-joist',
  name: 'Structural timber',
  category: 'structural',
  blurb: 'C16 / C24 joists, studs and rafters in regularised sizes',
  tags: [
    'structural timber', 'joist', 'stud', 'timber', 'floor joist', 'timber joist', 'rafter', 'c24', 'c16', 'lumber', 'beam', 'noggin',
    'lintel', 'kiln dried', 'regularised timber', 'framing', '47x100', '47x150', '47x195', '4x2', '6x2', '8x2', '2x8', '2x10', '2x12',
  ],
  doc: {
    description:
      'Kiln-dried softwood, strength graded C16 or C24 and planed to a regularised size, for floor joists, rafters, studs and lintels. The span shown is read from typical domestic span tables.',
  },
  price: (p) => {
    const s = joistOf(p)
    const k = (s.us ? 0.6 : 0.85) * (str(p, 'grade', 'C24') === 'C24' ? 1.12 : 1)
    return ((num(p, 'length', 3600) / 1000) * s.w * s.h * k) / 1000
  },
  params: [
    {
      key: 'size', label: 'Section', type: 'enum', default: '47x150', group: 'Stock',
      options: Object.entries(JOISTS).map(([value, v]) => ({ value, label: v.label })),
    },
    { key: 'length', label: 'Length', type: 'number', unit: 'mm', default: 3600, min: 300, max: 7200, step: 100, group: 'Stock' },
    { key: 'grade', label: 'Grade', type: 'enum', default: 'C24', group: 'Stock', options: [{ value: 'C16', label: 'C16' }, { value: 'C24', label: 'C24' }] },
  ],
  solids: (p) => {
    const s = joistOf(p)
    return [{ kind: 'box', mat: TIMBER, size: [num(p, 'length', 3600), s.h, s.w], at: [0, s.h / 2, 0], bevel: 2 }]
  },
  ports: (p) => {
    const s = joistOf(p)
    const len = num(p, 'length', 3600)
    return [
      face('end-a', 'End A', [-len / 2, s.h / 2, 0], [-1, 0, 0]),
      face('end-b', 'End B', [len / 2, s.h / 2, 0], [1, 0, 0]),
      face('top', 'Top edge', [0, s.h, 0], UP),
      face('bottom', 'Bottom edge', [0, 0, 0], DOWN),
      face('side-a', 'Side', [0, s.h / 2, s.w / 2], [0, 0, 1]),
      face('side-b', 'Side', [0, s.h / 2, -s.w / 2], [0, 0, -1]),
    ]
  },
  readouts: (p) => {
    const s = joistOf(p)
    const grade = str(p, 'grade', 'C24')
    const len = num(p, 'length', 3600)
    const kgm = (s.w * s.h * 0.5) / 1000
    return [
      { label: 'Section', value: `${s.w} × ${s.h} mm, ${grade}` },
      {
        label: 'Floor span, about',
        value: `${joistSpan(s.w, s.h, grade, 400).toFixed(2)} m at 400 mm centres, ${joistSpan(s.w, s.h, grade, 600).toFixed(2)} m at 600`,
      },
      { label: 'Basis', value: 'Domestic floor, 1.5 kN/m²; confirm against the span table' },
      { label: 'Mass', value: `${kgm.toFixed(1)} kg/m, ${((kgm * len) / 1000).toFixed(1)} kg this length` },
    ]
  },
}

const HANGERS: Record<string, { w: number; h: number }> = {
  '47x150': { w: 47, h: 150 },
  '47x175': { w: 47, h: 175 },
  '47x195': { w: 47, h: 195 },
  '47x225': { w: 47, h: 225 },
  '2x6': { w: 38, h: 140 },
  '2x8': { w: 38, h: 184 },
  '2x10': { w: 38, h: 235 },
}

/** The hanger's own dimensions: inner width, height, seat depth, flange width, gauge. */
function hangerDims(p: Params) {
  const j = HANGERS[str(p, 'joist', '47x150')] ?? HANGERS['47x150']
  return { j, W: j.w + 1.5, H: Math.round(j.h * 0.85), B: 52, F: 25, t: 1.5 }
}

const joistHanger: PartDef = {
  id: 'hanger-joist',
  name: 'Joist hanger',
  category: 'fastener',
  blurb: 'Galvanised face-fix hanger for one joist',
  tags: ['joist hanger', 'hanger', 'face fix hanger', 'timber connector', 'framing connector', 'joist', 'strong-tie', 'simpson', 'galvanised', 'timber'],
  doc: { description: 'A pressed galvanised steel hanger nailed to the face of a header or trimmer, carrying the end of a joist on its seat. It reaches its rated load only with every flange hole filled.' },
  price: (p) => 1.8 + hangerDims(p).j.h * 0.006,
  params: [
    {
      key: 'joist', label: 'For joist', type: 'enum', default: '47x150', group: 'Hanger',
      options: Object.keys(HANGERS).map((v) => ({ value: v, label: v.replace('x', ' × ') + (v.startsWith('2') ? '' : ' mm') })),
    },
  ],
  solids: (p) => {
    const { W, H, B, F, t } = hangerDims(p)
    const out: Solid[] = [{ kind: 'box', mat: GALV, size: [W + 2 * t, t, B], at: [0, t / 2, B / 2] }]
    for (const s of [-1, 1]) {
      out.push({ kind: 'box', mat: GALV, size: [t, H, B], at: [s * (W / 2 + t / 2), H / 2, B / 2] })
      out.push({ kind: 'box', mat: GALV, size: [F, H, t], at: [s * (W / 2 + t + F / 2), H / 2, t / 2] })
      for (const f of [0.2, 0.5, 0.8]) {
        out.push({ kind: 'cyl', mat: DARK, r: 2.2, h: t + 0.4, seg: 10, rot: [90, 0, 0], at: [s * (W / 2 + t + F / 2), H * f, t / 2], noCollide: true })
      }
      for (const f of [0.3, 0.6]) {
        out.push({ kind: 'cyl', mat: DARK, r: 2.2, h: t + 0.4, seg: 10, rot: [0, 0, 90], at: [s * (W / 2 + t / 2), H * f, B * 0.55], noCollide: true })
      }
    }
    return out
  },
  ports: (p) => {
    const { W, H, B, F, t } = hangerDims(p)
    return [
      face('header', 'Against the header', [0, H / 2, 0], [0, 0, -1]),
      face('seat', 'Joist seat', [0, t, B / 2], UP),
      mech('fix-l', 'Flange holes', [-(W / 2 + t + F / 2), H / 2, 0], [0, 0, -1], { type: 'hole', size: 5 }, 'flange'),
      mech('fix-r', 'Flange holes', [W / 2 + t + F / 2, H / 2, 0], [0, 0, -1], { type: 'hole', size: 5 }, 'flange'),
    ]
  },
  readouts: (p) => {
    const { j, W, H, B } = hangerDims(p)
    return [
      { label: 'Fits', value: `${j.w} × ${j.h} mm joist` },
      { label: 'Hanger', value: `${W} mm inside, ${H} mm tall, ${B} mm seat` },
      { label: 'Safe load, about', value: `${(H * 0.03).toFixed(1)} kN with every hole filled` },
      { label: 'Fixings', value: '3.75 × 30 mm square-twist nails or connector screws, every hole' },
    ]
  },
}

const OSB_FORMATS: Record<string, { l: number; w: number; label: string }> = {
  sheet: { l: 2440, w: 1220, label: 'Square edge, 2440 × 1220 (8 × 4 ft)' },
  tg: { l: 2397, w: 590, label: 'Tongue and groove, 2397 × 590' },
}

const osbOf = (p: Params) => ({
  f: OSB_FORMATS[str(p, 'format', 'sheet')] ?? OSB_FORMATS.sheet,
  t: parseFloat(str(p, 'thickness', '18')) || 18,
  tg: str(p, 'format', 'sheet') === 'tg',
})

const osbSheet: PartDef = {
  id: 'sheet-osb',
  name: 'OSB sheet',
  category: 'panel',
  blurb: 'OSB/3 board, square edge or tongue and groove',
  tags: ['osb', 'osb3', 'oriented strand board', 'sterling board', 'sheathing', 'subfloor', 'board', 'sheet', 'sheet material', 'flooring', 'roof deck', 'decking'],
  doc: { description: 'Oriented strand board to EN 300 OSB/3, for load-bearing use in humid conditions: wall sheathing, roof decks and floors. Lay it with the long edge across the joists.' },
  price: (p) => {
    const { t, tg } = osbOf(p)
    const sheet = 3 + t * 1.55
    return tg ? sheet * 0.5 + 1 : sheet
  },
  params: [
    { key: 'format', label: 'Format', type: 'enum', default: 'sheet', group: 'Board', options: Object.entries(OSB_FORMATS).map(([value, v]) => ({ value, label: v.label })) },
    { key: 'thickness', label: 'Thickness', type: 'enum', default: '18', group: 'Board', options: ['9', '11', '15', '18', '22'].map((v) => ({ value: v, label: `${v} mm` })) },
  ],
  solids: (p) => {
    const { f, t, tg } = osbOf(p)
    const out: Solid[] = [{ kind: 'box', mat: OSB, size: [f.l, t, f.w], at: [0, t / 2, 0], bevel: 0.6 }]
    if (tg) {
      out.push({ kind: 'box', mat: OSB, size: [f.l, t * 0.3, 7], at: [0, t / 2, f.w / 2 + 3.5] })
      out.push({ kind: 'box', mat: DARK, size: [f.l, t * 0.32, 0.4], at: [0, t / 2, -f.w / 2 - 0.1], noCollide: true })
    }
    return out
  },
  ports: (p) => {
    const { f, t } = osbOf(p)
    return [
      face('top', 'Top face', [0, t, 0], UP),
      face('bottom', 'Bottom face', [0, 0, 0], DOWN),
      face('edge-x-', 'Edge', [-f.l / 2, t / 2, 0], [-1, 0, 0]),
      face('edge-x+', 'Edge', [f.l / 2, t / 2, 0], [1, 0, 0]),
      face('edge-z-', 'Edge', [0, t / 2, -f.w / 2], [0, 0, -1]),
      face('edge-z+', 'Edge', [0, t / 2, f.w / 2], [0, 0, 1]),
    ]
  },
  readouts: (p) => {
    const { f, t } = osbOf(p)
    const use =
      t >= 22 ? 'Floors on joists at up to 600 mm centres'
      : t >= 18 ? 'Floors at 400 mm centres, roofs at 600'
      : t >= 15 ? 'Roof decks and floors at 400 mm centres with care'
      : 'Wall sheathing and racking, not a floor'
    return [
      { label: 'Sheet', value: `${f.l} × ${f.w} × ${t} mm` },
      { label: 'Weight', value: `${((f.l * f.w * t * 0.62) / 1e6).toFixed(1)} kg a sheet` },
      { label: 'Covers', value: `${((f.l * f.w) / 1e6).toFixed(2)} m²` },
      { label: 'Use', value: use },
    ]
  },
}

const BOARD_TYPES: Record<string, { label: string; color: string; density: number; k: number }> = {
  standard: { label: 'Standard wallboard', color: '#ECE8DE', density: 0.68, k: 1 },
  moisture: { label: 'Moisture resistant', color: '#A9C6A4', density: 0.72, k: 1.5 },
  fire: { label: 'Fire rated (type F)', color: '#EAC3C3', density: 0.82, k: 1.5 },
  acoustic: { label: 'Acoustic, dense core', color: '#B3C7DE', density: 0.86, k: 1.9 },
}

const BOARD_SIZES: Record<string, { l: number; w: number; label: string }> = {
  '2400x1200': { l: 2400, w: 1200, label: '2400 × 1200' },
  '2438x1219': { l: 2438, w: 1219, label: '8 × 4 ft (2438 × 1219)' },
  '3000x1200': { l: 3000, w: 1200, label: '3000 × 1200' },
  '1800x900': { l: 1800, w: 900, label: '1800 × 900' },
}

const boardOf = (p: Params) => ({
  s: BOARD_SIZES[str(p, 'size', '2400x1200')] ?? BOARD_SIZES['2400x1200'],
  b: BOARD_TYPES[str(p, 'type', 'standard')] ?? BOARD_TYPES.standard,
  t: parseFloat(str(p, 'thickness', '12.5')) || 12.5,
})

const plasterboard: PartDef = {
  id: 'sheet-plasterboard',
  name: 'Plasterboard sheet',
  category: 'panel',
  blurb: 'Gypsum board for walls and ceilings',
  tags: ['plasterboard', 'drywall', 'gypsum board', 'sheetrock', 'gyproc', 'wallboard', 'dry lining', 'board', 'sheet', 'gypsum', 'fire board', 'moisture resistant'],
  doc: { description: 'A gypsum core between paper faces, screwed to studs or ceiling joists and then taped or skimmed. The colour of the face paper tells the type: ivory standard, green moisture resistant, pink fire rated, blue acoustic.' },
  price: (p) => {
    const { s, b, t } = boardOf(p)
    return 13 * b.k * ((s.l * s.w) / 2.88e6) * (t <= 9.5 ? 0.9 : t >= 15 ? 1.3 : 1)
  },
  params: [
    { key: 'size', label: 'Sheet', type: 'enum', default: '2400x1200', group: 'Board', options: Object.entries(BOARD_SIZES).map(([value, v]) => ({ value, label: v.label })) },
    { key: 'thickness', label: 'Thickness', type: 'enum', default: '12.5', group: 'Board', options: ['9.5', '12.5', '15'].map((v) => ({ value: v, label: `${v} mm` })) },
    { key: 'type', label: 'Type', type: 'enum', default: 'standard', group: 'Board', options: Object.entries(BOARD_TYPES).map(([value, v]) => ({ value, label: v.label })) },
  ],
  solids: (p) => {
    const { s, b, t } = boardOf(p)
    return [
      { kind: 'box', mat: { color: b.color, rough: 0.9, density: b.density, name: 'Gypsum board' }, size: [s.l, t, s.w], at: [0, t / 2, 0] },
      // The grey-brown back paper, a hair proud so it reads from underneath.
      { kind: 'box', mat: { color: '#B9AE98', rough: 0.95, density: 0.01 }, size: [s.l - 2, 0.1, s.w - 2], at: [0, -0.05, 0], noCollide: true },
    ]
  },
  ports: (p) => {
    const { s, t } = boardOf(p)
    return [
      face('face', 'Face', [0, t, 0], UP),
      face('back', 'Back, onto the studs', [0, 0, 0], DOWN),
      face('edge-x-', 'Edge', [-s.l / 2, t / 2, 0], [-1, 0, 0]),
      face('edge-x+', 'Edge', [s.l / 2, t / 2, 0], [1, 0, 0]),
      face('edge-z-', 'Edge', [0, t / 2, -s.w / 2], [0, 0, -1]),
      face('edge-z+', 'Edge', [0, t / 2, s.w / 2], [0, 0, 1]),
    ]
  },
  readouts: (p) => {
    const { s, b, t } = boardOf(p)
    const out = [
      { label: 'Weight', value: `${((s.l * s.w * t * b.density) / 1e6).toFixed(1)} kg a sheet, ${(t * b.density).toFixed(1)} kg/m²` },
      { label: 'Covers', value: `${((s.l * s.w) / 1e6).toFixed(2)} m²` },
      { label: 'Studs at', value: t >= 12.5 ? '600 mm centres' : '400 mm centres' },
      { label: 'Screws', value: `${t >= 15 ? 38 : 25} mm drywall screws, 230 mm apart on walls, 150 mm on ceilings` },
      { label: 'Hanging things on it', value: 'A cavity fixing holds 10 to 20 kg; heavier goes into a stud or a noggin' },
    ]
    if (str(p, 'type', 'standard') === 'fire') out.push({ label: 'Fire', value: `about ${t >= 15 ? 60 : 30} min in a tested stud-wall system` })
    return out
  },
}

/* ================================================================== */
/* Anchors and fixings                                                 */
/* ================================================================== */

const WEDGE: Record<number, { hef: number; torque: number; n: number; v: number; price: number; std: number }> = {
  8: { hef: 48, torque: 20, n: 4.3, v: 5, price: 0.45, std: 75 },
  10: { hef: 60, torque: 45, n: 7.6, v: 8, price: 0.7, std: 90 },
  12: { hef: 70, torque: 60, n: 10.5, v: 12, price: 1.1, std: 100 },
  16: { hef: 85, torque: 110, n: 16.7, v: 22, price: 2.5, std: 125 },
}

/** "M10x90" to thread and length. */
function sizeOf(p: Params, d: string): { d: number; len: number } {
  const [m, l] = str(p, 'size', d).slice(1).split('x').map(Number)
  return { d: m || 10, len: l || 90 }
}

const sizeOptions = (list: string[]) => list.map((v) => ({ value: v, label: v.replace('x', ' × ') }))

function wedgeGeom(p: Params) {
  const { d, len } = sizeOf(p, 'M10x90')
  const s = WEDGE[d] ?? WEDGE[10]
  const wt = Math.max(1.6, d * 0.2)
  const nh = d * 0.8
  const top = wt + nh + d * 0.35
  return { d, len, s, wt, nh, top, bottom: top - len }
}

const wedgeAnchor: PartDef = {
  id: 'anchor-wedge',
  name: 'Wedge anchor',
  category: 'fastener',
  blurb: 'Torque-controlled through bolt for concrete',
  tags: [
    'wedge anchor', 'anchor', 'wedge', 'through bolt', 'expansion bolt', 'masonry anchor', 'concrete anchor', 'stud anchor',
    'expansion anchor', 'hilti', 'fischer', 'concrete', 'fixing', 'm8', 'm10', 'm12', 'm16',
  ],
  doc: { description: 'A stud with a cone at the tip and a clip round it. Drilled through the fixture and tightened, the cone pulls into the clip and wedges it against the hole; it is for solid concrete, not brick or block.' },
  price: (p) => {
    const { len, s } = wedgeGeom(p)
    return s.price * (0.5 + (0.5 * len) / s.std) * fin(p).k
  },
  params: [
    { key: 'size', label: 'Size', type: 'enum', default: 'M10x90', group: 'Anchor', options: sizeOptions(['M8x75', 'M8x100', 'M10x90', 'M10x120', 'M12x100', 'M12x150', 'M16x125', 'M16x170']) },
    finishParam(['zinc', 'hdg', 'a4'], 'zinc'),
  ],
  solids: (p) => {
    const { d, wt, top, bottom } = wedgeGeom(p)
    const mat = fin(p).mat
    const cone = d * 1.1
    return [
      { kind: 'cyl', mat, r: d, h: wt, seg: 24, at: [0, wt / 2, 0] },
      nut(d, wt, mat),
      { kind: 'cyl', mat, r: (d / 2) * 0.94, h: top - bottom - cone, seg: 18, at: [0, (top + bottom + cone) / 2, 0] },
      { kind: 'cyl', mat, r: d / 2, r2: d * 0.33, h: cone, seg: 18, at: [0, bottom + cone / 2, 0] },
      { kind: 'cyl', mat: 'stainless-304', r: d / 2 + 0.35, h: d * 1.2, seg: 18, at: [0, bottom + cone + d * 0.6, 0] },
    ]
  },
  ports: (p) => {
    const { d, s, top, bottom } = wedgeGeom(p)
    return [
      mech('stud', `M${d} thread`, [0, top, 0], UP, { type: 'stud', size: d }),
      face('face', 'Under the washer', [0, 0, 0], DOWN),
      mech('embed', `Into a ${d} mm hole`, [0, bottom, 0], DOWN, { type: 'stud', size: d, depth: s.hef }),
    ]
  },
  readouts: (p) => {
    const { d, len, s, wt, nh } = wedgeGeom(p)
    return [
      { label: 'Drill', value: `${d} mm bit, at least ${s.hef + 15} mm deep` },
      { label: 'Fixture up to', value: `${Math.max(0, Math.round(len - s.hef - 6 - wt - nh))} mm thick` },
      { label: 'Torque', value: `${s.torque} Nm` },
      { label: 'Tension, about', value: `${s.n} kN in uncracked C20/25 concrete, about 60% of that cracked` },
      { label: 'Shear, about', value: `${s.v} kN` },
      { label: 'Spacing', value: `${3 * s.hef} mm apart, ${Math.round(1.5 * s.hef)} mm from an edge` },
    ]
  },
}

const SLEEVE: Record<number, { hole: number; hef: number; torque: number; n: number; price: number; std: number }> = {
  8: { hole: 12, hef: 50, torque: 25, n: 4.8, price: 1.1, std: 80 },
  10: { hole: 15, hef: 60, torque: 50, n: 7.6, price: 1.7, std: 95 },
  12: { hole: 18, hef: 70, torque: 80, n: 10.5, price: 2.6, std: 110 },
  16: { hole: 24, hef: 90, torque: 120, n: 15, price: 4.8, std: 145 },
}

function sleeveGeom(p: Params) {
  const { d, len } = sizeOf(p, 'M10x95')
  const s = SLEEVE[d] ?? SLEEVE[10]
  return { d, len, s, wt: Math.max(2, d * 0.25), hh: d * 0.65 }
}

const sleeveAnchor: PartDef = {
  id: 'anchor-sleeve',
  name: 'Sleeve anchor',
  category: 'fastener',
  blurb: 'Heavy-duty through fixing for concrete and solid brick',
  tags: [
    'sleeve anchor', 'anchor', 'sleeve', 'shield anchor', 'rawlbolt', 'heavy duty anchor', 'expansion anchor', 'masonry anchor',
    'concrete anchor', 'through fixing', 'concrete', 'brick', 'fixing', 'm8', 'm10', 'm12', 'm16',
  ],
  doc: { description: 'A hex bolt in a slotted steel sleeve with a cone nut at the far end. Tightening the bolt draws the cone into the sleeve and spreads it; the sleeve passes through the fixture, so it also takes shear well.' },
  price: (p) => {
    const { len, s } = sleeveGeom(p)
    return s.price * (0.6 + (0.4 * len) / s.std) * fin(p).k
  },
  params: [
    { key: 'size', label: 'Size', type: 'enum', default: 'M10x95', group: 'Anchor', options: sizeOptions(['M8x80', 'M8x100', 'M10x95', 'M10x130', 'M12x110', 'M12x150', 'M16x145', 'M16x185']) },
    finishParam(['zinc', 'a4'], 'zinc'),
  ],
  solids: (p) => {
    const { d, len, s, wt, hh } = sleeveGeom(p)
    const mat = fin(p).mat
    const cone = d * 1.3
    return [
      { kind: 'cyl', mat, r: s.hole / 2 + 5, h: wt, seg: 24, at: [0, wt / 2, 0] },
      { kind: 'cyl', mat, r: hexR(afOf(d)), h: hh, seg: 6, at: [0, wt + hh / 2, 0], chamfer: d * 0.08 },
      { kind: 'cyl', mat, r: s.hole / 2, h: len - cone, seg: 20, at: [0, -(len - cone) / 2, 0] },
      { kind: 'cyl', mat: NYLON, r: s.hole / 2 + 0.15, h: 6, seg: 20, at: [0, -9, 0] },
      { kind: 'cyl', mat, r: s.hole / 2, r2: d / 2 + 1, h: cone, seg: 18, at: [0, -len + cone / 2, 0] },
      { kind: 'box', mat: DARK, size: [0.6, len * 0.35, 3], at: [s.hole / 2, -len + cone + len * 0.18, 0], noCollide: true },
      { kind: 'box', mat: DARK, size: [0.6, len * 0.35, 3], at: [-s.hole / 2, -len + cone + len * 0.18, 0], noCollide: true },
    ]
  },
  ports: (p) => {
    const { len, s, wt, hh } = sleeveGeom(p)
    return [
      face('face', 'Under the washer', [0, 0, 0], DOWN),
      face('head', 'Bolt head', [0, wt + hh, 0], UP),
      mech('embed', `Into a ${s.hole} mm hole`, [0, -len, 0], DOWN, { type: 'stud', size: s.hole, depth: s.hef }),
    ]
  },
  readouts: (p) => {
    const { d, len, s } = sleeveGeom(p)
    return [
      { label: 'Drill', value: `${s.hole} mm bit, through the fixture, ${len + 10} mm deep` },
      { label: 'Fixture up to', value: `${Math.max(0, len - s.hef - 10)} mm thick` },
      { label: 'Bolt', value: `M${d}, ${s.torque} Nm` },
      { label: 'Tension, about', value: `${s.n} kN in uncracked C20/25 concrete` },
      { label: 'Spacing', value: `${3 * s.hef} mm apart, ${Math.round(1.5 * s.hef)} mm from an edge` },
    ]
  },
}

const DROPIN: Record<number, { od: number; len: number; thread: number; n: number; torque: number; price: number }> = {
  6: { od: 8, len: 25, thread: 10, n: 1.6, torque: 4, price: 0.25 },
  8: { od: 10, len: 30, thread: 13, n: 2.4, torque: 8, price: 0.35 },
  10: { od: 12, len: 40, thread: 15, n: 3.6, torque: 15, price: 0.55 },
  12: { od: 15, len: 50, thread: 20, n: 5.3, torque: 35, price: 0.9 },
  16: { od: 20, len: 65, thread: 27, n: 8.4, torque: 60, price: 1.8 },
}

const dropInOf = (p: Params) => {
  const d = mOf(str(p, 'thread', 'M10'))
  return { d, s: DROPIN[d] ?? DROPIN[10] }
}

const dropInAnchor: PartDef = {
  id: 'anchor-drop-in',
  name: 'Drop-in anchor',
  category: 'fastener',
  blurb: 'Flush, internally threaded anchor for concrete soffits',
  tags: [
    'drop-in anchor', 'anchor', 'drop-in', 'drop in anchor', 'setting anchor', 'internally threaded anchor', 'concrete anchor',
    'ceiling anchor', 'rod hanger', 'concrete', 'fixing', 'm6', 'm8', 'm10', 'm12', 'm16',
  ],
  doc: { description: 'A threaded steel shell set flush in a concrete hole by driving its internal plug home with a setting tool. It takes a threaded rod or bolt, which is why it is the usual fixing for hanging strut and services from a slab.' },
  price: (p) => dropInOf(p).s.price * fin(p).k,
  mass: (p) => {
    const { d, s } = dropInOf(p)
    return (Math.PI / 4) * (s.od * s.od - (d * 0.85) ** 2) * s.len * 7.85e-3
  },
  params: [
    { key: 'thread', label: 'Thread', type: 'enum', default: 'M10', group: 'Anchor', options: ['M6', 'M8', 'M10', 'M12', 'M16'].map((v) => ({ value: v, label: v })) },
    finishParam(['zinc', 'a4'], 'zinc'),
  ],
  solids: (p) => {
    const { d, s } = dropInOf(p)
    const mat = fin(p).mat
    return [
      { kind: 'cyl', mat, r: s.od / 2, h: s.len, seg: 24, at: [0, -s.len / 2, 0], chamfer: 0.4 },
      { kind: 'cyl', mat: DARK, r: d / 2, h: 0.4, seg: 18, at: [0, 0.1, 0], noCollide: true },
      { kind: 'box', mat: DARK, size: [s.od + 0.2, s.len * 0.4, 0.7], at: [0, -s.len * 0.78, 0], noCollide: true },
      { kind: 'box', mat: DARK, size: [0.7, s.len * 0.4, s.od + 0.2], at: [0, -s.len * 0.78, 0], noCollide: true },
    ]
  },
  ports: (p) => {
    const { d, s } = dropInOf(p)
    return [
      mech('thread', `M${d} thread`, [0, 0, 0], UP, { type: 'thread', size: d, depth: s.thread }),
      mech('embed', `Into a ${s.od} mm hole`, [0, -s.len, 0], DOWN, { type: 'stud', size: s.od, depth: s.len }),
    ]
  },
  readouts: (p) => {
    const { d, s } = dropInOf(p)
    return [
      { label: 'Drill', value: `${s.od} mm bit, ${s.len} mm deep, so it sits flush` },
      { label: 'Thread', value: `M${d}, ${s.thread} mm of engagement` },
      { label: 'Setting', value: 'Drive the plug with the matching setting tool until its shoulder meets the anchor' },
      { label: 'Tension, about', value: `${s.n} kN in uncracked C20/25 concrete` },
      { label: 'Torque, max', value: `${s.torque} Nm` },
    ]
  },
}

const PLUGS: Record<string, { d: number; len: number; screw: string; screwMax: number; n: number; price: number }> = {
  '5x25': { d: 5, len: 25, screw: '3 to 4 mm', screwMax: 4, n: 0.25, price: 0.03 },
  '6x30': { d: 6, len: 30, screw: '4 to 5 mm', screwMax: 5, n: 0.4, price: 0.04 },
  '8x40': { d: 8, len: 40, screw: '4.5 to 6 mm', screwMax: 6, n: 0.7, price: 0.07 },
  '10x50': { d: 10, len: 50, screw: '6 to 8 mm', screwMax: 8, n: 1.1, price: 0.12 },
  '12x60': { d: 12, len: 60, screw: '8 to 10 mm', screwMax: 10, n: 1.7, price: 0.2 },
}

const plugOf = (p: Params) => PLUGS[str(p, 'size', '6x30')] ?? PLUGS['6x30']

const wallPlug: PartDef = {
  id: 'anchor-plug',
  name: 'Wall plug',
  category: 'fastener',
  blurb: 'Nylon expansion plug for a wood screw in masonry',
  tags: ['wall plug', 'plug', 'rawlplug', 'nylon plug', 'expansion plug', 'masonry plug', 'raw plug', 'dowel', 'anchor', 'wall anchor', 'screw anchor', 'brick', 'concrete', 'fixing'],
  doc: { description: 'A ribbed nylon sleeve pushed into a drilled hole; the screw spreads it against the sides. Sized by the drill, and the screw has to be long enough to reach the end of the plug.' },
  price: (p) => plugOf(p).price,
  params: [
    { key: 'size', label: 'Size', type: 'enum', default: '6x30', group: 'Plug', options: Object.keys(PLUGS).map((v) => ({ value: v, label: v.replace('x', ' × ') + ' mm' })) },
  ],
  solids: (p) => {
    const { d, len } = plugOf(p)
    return [
      { kind: 'cyl', mat: NYLON, r: d / 2 + 1, h: 1.2, seg: 20, at: [0, 0.6, 0] },
      { kind: 'cyl', mat: NYLON, r: d / 2, h: len - d, seg: 18, at: [0, -(len - d) / 2, 0] },
      { kind: 'cyl', mat: NYLON, r: d * 0.36, r2: d / 2, h: d, seg: 18, at: [0, -len + d / 2, 0] },
      { kind: 'box', mat: NYLON, size: [d + 1.6, len * 0.3, 0.8], at: [0, -len * 0.22, 0] },
      { kind: 'cyl', mat: DARK, r: d * 0.3, h: 0.3, seg: 14, at: [0, 1.3, 0], noCollide: true },
      { kind: 'box', mat: DARK, size: [0.5, len * 0.5, d + 0.2], at: [0, -len * 0.65, 0], noCollide: true },
    ]
  },
  ports: (p) => {
    const { d, len, screwMax } = plugOf(p)
    return [
      mech('screw', 'Screw', [0, 1.2, 0], UP, { type: 'hole', size: screwMax }),
      mech('embed', `Into a ${d} mm hole`, [0, -len, 0], DOWN, { type: 'stud', size: d, depth: len }),
    ]
  },
  readouts: (p) => {
    const { d, len, screw, n } = plugOf(p)
    return [
      { label: 'Drill', value: `${d} mm, ${len + 10} mm deep` },
      { label: 'Screw', value: `${screw}, at least ${len + 5} mm plus the fixture` },
      { label: 'Holds, about', value: `${n} kN (${Math.round(n * 102)} kg) in concrete; less in brick or block` },
    ]
  },
}

const CAVITY: Record<number, { hole: number; toggleHole: number; lens: [number, number]; kg: number; tkg: number; price: number }> = {
  4: { hole: 8, toggleHole: 12, lens: [32, 45], kg: 12, tkg: 15, price: 0.3 },
  5: { hole: 10, toggleHole: 14, lens: [37, 52], kg: 17, tkg: 20, price: 0.35 },
  6: { hole: 12, toggleHole: 16, lens: [52, 65], kg: 20, tkg: 25, price: 0.45 },
}

function cavityGeom(p: Params) {
  const d = mOf(str(p, 'thread', 'M5'), 5)
  const c = CAVITY[d] ?? CAVITY[5]
  const toggle = str(p, 'type', 'metal') === 'toggle'
  const long = str(p, 'grip', 'short') === 'long'
  const len = toggle ? 60 + d * 4 : c.lens[long ? 1 : 0]
  return { d, c, toggle, long, len, hole: toggle ? c.toggleHole : c.hole }
}

const cavityAnchor: PartDef = {
  id: 'anchor-cavity',
  name: 'Cavity anchor',
  category: 'fastener',
  blurb: 'Hollow-wall fixing for plasterboard and panels',
  tags: [
    'cavity anchor', 'hollow wall anchor', 'plasterboard fixing', 'drywall anchor', 'cavity fixing', 'molly bolt', 'spring toggle',
    'toggle bolt', 'anchor', 'hollow wall', 'butterfly', 'plasterboard', 'drywall', 'fixing',
  ],
  doc: { description: 'A fixing that opens out behind a hollow board. The metal type folds its legs against the back of the board and keeps its screw removable; the spring toggle opens two wings and needs a bigger hole.' },
  price: (p) => {
    const { c, toggle, long } = cavityGeom(p)
    return c.price * (toggle ? 1.8 : long ? 1.2 : 1)
  },
  params: [
    { key: 'type', label: 'Type', type: 'enum', default: 'metal', group: 'Anchor', options: [{ value: 'metal', label: 'Metal hollow-wall anchor' }, { value: 'toggle', label: 'Spring toggle' }] },
    { key: 'thread', label: 'Thread', type: 'enum', default: 'M5', group: 'Anchor', options: ['M4', 'M5', 'M6'].map((v) => ({ value: v, label: v })) },
    {
      key: 'grip', label: 'Board', type: 'enum', default: 'short', group: 'Anchor', showIf: (p) => p.type !== 'toggle',
      options: [{ value: 'short', label: '4 to 13 mm, one board' }, { value: 'long', label: '13 to 26 mm, two boards' }],
    },
  ],
  solids: (p) => {
    const { d, toggle, len, hole } = cavityGeom(p)
    const head: Solid = { kind: 'cyl', mat: 'steel-zinc', r: d * 0.95, h: d * 0.6, seg: 20, at: [0, 1.2 + d * 0.3, 0] }
    const slot: Solid = { kind: 'box', mat: DARK, size: [d * 1.2, 0.4, d * 0.25], at: [0, 1.2 + d * 0.6, 0], noCollide: true }
    if (toggle) {
      return [
        { kind: 'cyl', mat: 'steel-zinc', r: d / 2, h: len, seg: 14, at: [0, -len / 2 + 1.2, 0] },
        head, slot,
        { kind: 'box', mat: 'steel-zinc', size: [hole - 2, 30, 7], at: [0, -len + 22, 0] },
        { kind: 'cyl', mat: 'steel-zinc', r: 2, h: 8, seg: 10, rot: [90, 0, 0], at: [0, -len + 37, 0] },
      ]
    }
    return [
      { kind: 'cyl', mat: 'steel-zinc', r: hole / 2 + 3.5, h: 1.2, seg: 22, at: [0, 0.6, 0] },
      { kind: 'cyl', mat: 'steel-zinc', r: (hole / 2) * 0.95, h: len, seg: 18, at: [0, -len / 2, 0] },
      head, slot,
      { kind: 'box', mat: DARK, size: [hole + 0.2, len * 0.45, 0.6], at: [0, -len * 0.55, 0], noCollide: true },
    ]
  },
  ports: (p) => {
    const { len, hole } = cavityGeom(p)
    return [
      face('face', 'Under the head', [0, 1.2, 0], DOWN),
      mech('embed', `Into a ${hole} mm hole`, [0, -len, 0], DOWN, { type: 'stud', size: hole, depth: len }),
    ]
  },
  readouts: (p) => {
    const { c, toggle, long, hole } = cavityGeom(p)
    return [
      { label: 'Drill', value: `${hole} mm` },
      { label: 'Board', value: toggle ? '10 to 50 mm, anything the wings clear' : long ? '13 to 26 mm, two layers' : '4 to 13 mm, one layer of 12.5 mm board' },
      { label: 'Holds, about', value: `${toggle ? c.tkg : c.kg} kg in 12.5 mm plasterboard as shear on a wall, less pulling down from a ceiling` },
      { label: 'Setting', value: toggle ? 'Thread the fixture on first; the wings spring open behind the board' : 'Tap flush, then draw the legs up with the setting tool or the screw until it bites' },
    ]
  },
}

/* ================================================================== */
/* Strut channel and its fittings                                      */
/* ================================================================== */

/** Slot opening of 41 mm strut, 7/8 in. */
const STRUT_SLOT = 22.2

const STRUT: Record<string, { w: number; h: number; t: number; lip: number; double?: boolean; kgm: number; m: number; perM: number; label: string }> = {
  '41x41': { w: 41.3, h: 41.3, t: 2.5, lip: 9, kgm: 2.8, m: 573, perM: 12, label: '41 × 41 × 2.5' },
  '41x21': { w: 41.3, h: 20.6, t: 2.5, lip: 6.5, kgm: 1.93, m: 225, perM: 8.5, label: '41 × 21 × 2.5' },
  '41x82': { w: 41.3, h: 41.3, t: 2.5, lip: 9, double: true, kgm: 5.6, m: 1430, perM: 30, label: '41 × 82, back to back' },
}

const strutOf = (p: Params) => STRUT[str(p, 'profile', '41x41')] ?? STRUT['41x41']

/**
 * A strut channel's section, back on y = 0 and the slot facing up.
 *
 * The lips turn in to a 22 mm mouth and then down, which is what a spring
 * nut's grooves bite on.
 */
function strutProfile(w: number, h: number, t: number, lip: number): Vec2[] {
  const a = w / 2
  const s = STRUT_SLOT / 2
  return [
    [-a, 0], [a, 0], [a, h], [s, h], [s, h - lip], [s + t, h - lip], [s + t, h - t], [a - t, h - t],
    [a - t, t], [-a + t, t], [-a + t, h - t], [-s - t, h - t], [-s - t, h - lip], [-s, h - lip], [-s, h], [-a, h],
  ]
}

/** Bending moment a strut section carries at its allowable stress, N·m. */
const strutLoad = (m: number, spanMm: number): number => (8 * m) / (spanMm / 1000) / 1000

const strutChannel: PartDef = {
  id: 'strut-channel',
  name: 'Strut channel',
  category: 'structural',
  blurb: '41 mm slotted steel channel for supports and frames',
  tags: [
    'strut channel', 'strut', 'unistrut', 'channel', 'slotted channel', 'c channel', 'metal framing', 'support channel', 'cable support',
    'b-line', 'superstrut', 'kindorf', '41x41', '41x21', 'containment', 'framing',
  ],
  doc: { description: 'Cold-rolled steel channel with inturned lips, the standard frame for hanging services, cable tray and equipment. Fittings bolt anywhere along it with spring nuts.' },
  price: (p) => (num(p, 'length', 3000) / 1000) * strutOf(p).perM * fin(p, 'pg').k,
  mass: (p) => num(p, 'length', 3000) * strutOf(p).kgm,
  params: [
    { key: 'profile', label: 'Profile', type: 'enum', default: '41x41', group: 'Channel', options: Object.entries(STRUT).map(([value, v]) => ({ value, label: v.label })) },
    { key: 'length', label: 'Length', type: 'number', unit: 'mm', default: 3000, min: 100, max: 6000, step: 50, group: 'Channel' },
    { key: 'punch', label: 'Back', type: 'enum', default: 'slotted', group: 'Channel', options: [{ value: 'slotted', label: 'Slotted, 14 × 28 at 50 mm' }, { value: 'plain', label: 'Plain' }] },
    finishParam(['pg', 'hdg', 'a4'], 'pg'),
  ],
  solids: (p) => {
    const s = strutOf(p)
    const L = num(p, 'length', 3000)
    const mat = fin(p, 'pg').mat
    const prof = strutProfile(s.w, s.h, s.t, s.lip)
    const out: Solid[] = s.double
      ? [
          { kind: 'extrude', mat, profile: { outline: prof.map(([x, y]) => [x, s.h - y] as Vec2) }, depth: L, rot: [0, 90, 0] },
          { kind: 'extrude', mat, profile: { outline: prof.map(([x, y]) => [x, s.h + y] as Vec2) }, depth: L, rot: [0, 90, 0] },
        ]
      : [{ kind: 'extrude', mat, profile: { outline: prof }, depth: L, rot: [0, 90, 0] }]
    if (!s.double && str(p, 'punch', 'slotted') === 'slotted') {
      const step = Math.max(50, L / 60)
      for (let x = -L / 2 + step / 2; x < L / 2; x += step) {
        out.push({ kind: 'box', mat: DARK, size: [Math.min(28, step - 10), 0.3, 14], at: [x, s.t + 0.2, 0], noCollide: true })
        out.push({ kind: 'box', mat: DARK, size: [Math.min(28, step - 10), 0.3, 14], at: [x, -0.2, 0], noCollide: true })
      }
    }
    return out
  },
  ports: (p) => {
    const s = strutOf(p)
    const L = num(p, 'length', 3000)
    const H = s.double ? s.h * 2 : s.h
    const slotted = str(p, 'punch', 'slotted') === 'slotted'
    const out: Port[] = [
      face('end-a', 'End A', [-L / 2, H / 2, 0], [-1, 0, 0]),
      face('end-b', 'End B', [L / 2, H / 2, 0], [1, 0, 0]),
      face('side-a', 'Side', [0, H / 2, s.w / 2], [0, 0, 1]),
      face('side-b', 'Side', [0, H / 2, -s.w / 2], [0, 0, -1]),
    ]
    if (!s.double && !slotted) out.push(face('back', 'Back', [0, 0, 0], DOWN))
    const step = Math.max(50, L / 60)
    for (let x = -L / 2 + step / 2; x < L / 2; x += step) {
      const at = Math.round(x + L / 2)
      const px = Math.round(x * 10) / 10
      out.push(mech(`slot-${at}`, 'Slot', [px, H, 0], UP, { type: 'tslot', size: STRUT_SLOT }, 'slot'))
      if (s.double) out.push(mech(`slot-b-${at}`, 'Lower slot', [px, 0, 0], DOWN, { type: 'tslot', size: STRUT_SLOT }, 'slot-b'))
      else if (slotted) out.push(mech(`back-${at}`, 'Back slot', [px, 0, 0], DOWN, { type: 'hole', size: 14 }, 'back'))
    }
    return out
  },
  readouts: (p) => {
    const s = strutOf(p)
    const L = num(p, 'length', 3000)
    return [
      { label: 'Section', value: `${s.label} mm, ${STRUT_SLOT} mm slot` },
      { label: 'Mass', value: `${s.kgm} kg/m, ${((s.kgm * L) / 1000).toFixed(1)} kg` },
      {
        label: 'Beam load, about',
        value: `${strutLoad(s.m, 600).toFixed(1)} kN over a 600 mm span, ${strutLoad(s.m, 1200).toFixed(1)} kN over 1200 mm, spread evenly`,
      },
      { label: 'Long spans', value: 'Past about 1.5 m the sag (span / 200) limits it before strength does' },
    ]
  },
}

const CHNUT: Record<number, { t: number; slip: number; pull: number; torque: number; price: number }> = {
  6: { t: 6, slip: 1.3, pull: 1.8, torque: 8, price: 0.6 },
  8: { t: 8, slip: 2.7, pull: 3.3, torque: 15, price: 0.7 },
  10: { t: 9, slip: 3.6, pull: 4.5, torque: 26, price: 0.85 },
  12: { t: 10, slip: 6.7, pull: 8.9, torque: 68, price: 1.1 },
}

function chNutGeom(p: Params) {
  const d = mOf(str(p, 'thread', 'M10'))
  const n = CHNUT[d] ?? CHNUT[10]
  const spring = str(p, 'spring', 'long')
  const s = spring === 'long' ? 19 : spring === 'short' ? 6 : 0
  return { d, n, s, top: s + n.t }
}

const channelNut: PartDef = {
  id: 'nut-channel',
  name: 'Channel spring nut',
  category: 'fastener',
  blurb: 'Grooved nut that locks under the lips of 41 mm strut',
  tags: ['channel nut', 'spring nut', 'strut nut', 'unistrut nut', 'nut', 'strut', 'unistrut', 'channel', 'm6', 'm8', 'm10', 'm12'],
  doc: { description: 'A rectangular nut pushed into the slot and turned a quarter turn, so its grooves catch the inturned lips. The spring holds it in place along the channel while the fitting is offered up.' },
  price: (p) => {
    const { n, s } = chNutGeom(p)
    return n.price * (s === 0 ? 0.85 : 1) * fin(p).k
  },
  params: [
    { key: 'thread', label: 'Thread', type: 'enum', default: 'M10', group: 'Nut', options: ['M6', 'M8', 'M10', 'M12'].map((v) => ({ value: v, label: v })) },
    {
      key: 'spring', label: 'Spring', type: 'enum', default: 'long', group: 'Nut',
      options: [{ value: 'long', label: 'Long, for 41 deep' }, { value: 'short', label: 'Short, for 21 deep' }, { value: 'none', label: 'None' }],
    },
    finishParam(['zinc', 'a4'], 'zinc'),
  ],
  solids: (p) => {
    const { d, n, s, top } = chNutGeom(p)
    const mat = fin(p).mat
    const out: Solid[] = [
      { kind: 'box', mat, size: [20.6, n.t, 35], at: [0, s + n.t / 2, 0], bevel: 1.5 },
      { kind: 'cyl', mat: DARK, r: d / 2, h: n.t + 0.4, seg: 16, at: [0, s + n.t / 2, 0], noCollide: true },
    ]
    for (const z of [-12.4, 12.4]) out.push({ kind: 'box', mat: DARK, size: [20.8, 0.4, 1.6], at: [0, top + 0.05, z], noCollide: true })
    if (s > 0) {
      const turns = s > 10 ? 6 : 2.5
      const steps = Math.round(turns * 12)
      const path: Vec3[] = []
      for (let i = 0; i <= steps; i++) {
        const a = (i / 12) * Math.PI * 2
        path.push([4.5 * Math.cos(a), 0.8 + ((s - 1.6) * i) / steps, 4.5 * Math.sin(a)])
      }
      out.push({ kind: 'tube', mat: 'steel', r: 0.8, seg: 6, path })
    }
    return out
  },
  ports: (p) => {
    const { d, top } = chNutGeom(p)
    return [
      mech('thread', `M${d} thread`, [0, top, 0], UP, { type: 'thread', size: d }),
      mech('slot', 'Under the lips', [0, top, 0], UP, { type: 'tslot', size: STRUT_SLOT }),
    ]
  },
  readouts: (p) => {
    const { d, n } = chNutGeom(p)
    return [
      { label: 'Fits', value: '41 mm strut; the long spring for 41 deep, the short for 21' },
      { label: 'Slip along the channel, about', value: `${n.slip} kN` },
      { label: 'Pull-out, about', value: `${n.pull} kN` },
      { label: 'Torque', value: `M${d}, ${n.torque} Nm` },
    ]
  },
}

const BEAM_CLAMP: Record<number, { k: number; flange: number; load: number; mass: number; price: number }> = {
  8: { k: 0.9, flange: 18, load: 1.3, mass: 110, price: 2.8 },
  10: { k: 1, flange: 20, load: 2.2, mass: 140, price: 3.4 },
  12: { k: 1.15, flange: 22, load: 3.3, mass: 230, price: 4.6 },
}

const beamClampOf = (p: Params) => {
  const d = mOf(str(p, 'rod', 'M10'))
  return { d, b: BEAM_CLAMP[d] ?? BEAM_CLAMP[10] }
}

const beamClamp: PartDef = {
  id: 'clamp-beam',
  name: 'Beam clamp',
  category: 'fastener',
  blurb: 'C-type girder clamp that hangs a rod from a steel flange',
  tags: ['beam clamp', 'girder clamp', 'c clamp', 'flange clamp', 'clamp', 'steel beam', 'rod hanger', 'threaded rod', 'drop rod', 'hanger', 'm8', 'm10', 'm12'],
  doc: { description: 'A malleable iron jaw that hooks over a beam flange and is held by a cup-point set screw. The tapped hole underneath takes a threaded drop rod, so services hang from steelwork without drilling it.' },
  price: (p) => beamClampOf(p).b.price,
  mass: (p) => beamClampOf(p).b.mass,
  params: [{ key: 'rod', label: 'Rod', type: 'enum', default: 'M10', group: 'Clamp', options: ['M8', 'M10', 'M12'].map((v) => ({ value: v, label: v })) }],
  solids: (p) => {
    const { d, b } = beamClampOf(p)
    const k = b.k
    const outline: Vec2[] = ([
      [-20, 0], [20, 0], [20, 15], [13, 15], [13, 13], [-11, 13], [-11, 33], [16, 33], [16, 44], [-20, 44],
    ] as Vec2[]).map(([x, y]) => [x * k, y * k] as Vec2)
    return [
      { kind: 'extrude', mat: IRON, profile: { outline }, depth: 25 * k },
      // Set screw backed off to clear a full-thickness flange.
      { kind: 'cyl', mat: 'steel-zinc', r: d / 2, h: 23 * k, seg: 14, at: [3 * k, 42.5 * k, 0] },
      nut(d, 44 * k, 'steel-zinc', 3 * k),
      { kind: 'cyl', mat: DARK, r: d / 2, h: 0.2, seg: 14, at: [3 * k, -0.2, 0], noCollide: true },
    ]
  },
  ports: (p) => {
    const { d, b } = beamClampOf(p)
    return [
      mech('rod', `M${d} rod`, [3 * b.k, 0, 0], DOWN, { type: 'thread', size: d }),
      mech('flange', 'Beam flange', [0, 23 * b.k, 0], [1, 0, 0], { type: 'face', size: b.flange }),
    ]
  },
  readouts: (p) => {
    const { d, b } = beamClampOf(p)
    return [
      { label: 'Flange', value: `up to ${b.flange} mm thick` },
      { label: 'Rod', value: `M${d}, hanging straight down` },
      { label: 'Hanging load, about', value: `${b.load} kN` },
      { label: 'Fitting', value: 'Set screw onto the flange, lock it with the nut; add a retaining strap where it could be knocked' },
    ]
  },
}

const PIPE_OD = ['15', '22', '28', '35', '42', '48.3', '54', '60.3', '76.1', '88.9', '114.3']

function strutPipeGeom(p: Params) {
  const od = parseFloat(str(p, 'pipe', '28')) || 28
  const t = od <= 35 ? 1.5 : od <= 61 ? 2 : 2.5
  const R = od / 2
  const bolt = od <= 54 ? 6 : 10
  const earH = 14
  return { od, t, R, bolt, earH, yc: R, boltY: od + t + earH / 2 }
}

const strutPipeClamp: PartDef = {
  id: 'clamp-strut-pipe',
  name: 'Strut pipe clamp',
  category: 'fastener',
  blurb: 'Two-piece pipe strap that locks into strut channel',
  tags: ['strut pipe clamp', 'pipe clamp', 'strut clamp', 'unistrut clamp', 'pipe strap', 'two piece clamp', 'clamp', 'pipe support', 'conduit clamp', 'strut', 'unistrut'],
  doc: { description: 'Two formed steel straps that wrap a pipe or conduit lying across a strut channel. Their ends hook under the lips and a bolt across the top pulls them together, so no spring nut is needed.' },
  price: (p) => (1.2 + strutPipeGeom(p).od * 0.035) * fin(p, 'pg').k,
  params: [
    { key: 'pipe', label: 'Pipe OD', type: 'enum', default: '28', group: 'Clamp', options: PIPE_OD.map((v) => ({ value: v, label: `${v} mm` })) },
    finishParam(['pg', 'hdg', 'a4'], 'pg'),
  ],
  solids: (p) => {
    const { t, R, bolt, earH, yc, boltY } = strutPipeGeom(p)
    const mat = fin(p, 'pg').mat
    const out: Solid[] = [{ kind: 'extrude', mat, profile: arcBand(R + t, R, 0, 180, 0, yc, 24), depth: 20 }]
    for (const s of [-1, 1]) {
      out.push({ kind: 'box', mat, size: [t, yc + 6, 20], at: [s * (R + t / 2), (yc - 6) / 2, 0] })
      out.push({ kind: 'box', mat, size: [t + 3, t, 30], at: [s * (R + t / 2), -6 + t / 2, 0] })
      out.push({ kind: 'box', mat, size: [t, earH, 20], at: [s * (t / 2 + 1), 2 * R + t + earH / 2 - 1, 0] })
    }
    out.push({ kind: 'cyl', mat: 'steel-zinc', r: bolt / 2, h: 2 * t + 2 + bolt * 1.6, seg: 12, rot: [0, 0, 90], at: [0, boltY, 0] })
    out.push({ kind: 'cyl', mat: 'steel-zinc', r: hexR(afOf(bolt)), h: bolt * 0.8, seg: 6, rot: [0, 0, 90], at: [t + 1 + bolt * 0.4, boltY, 0] })
    return out
  },
  ports: (p) => {
    const { od, yc } = strutPipeGeom(p)
    return [
      mech('pipe', `${od} mm pipe`, [0, yc, 0], [0, 0, 1], { type: 'hole', size: od }),
      mech('strut', 'Into the strut slot', [0, 0, 0], DOWN, { type: 'tslot', size: STRUT_SLOT }),
    ]
  },
  readouts: (p) => {
    const { od, bolt } = strutPipeGeom(p)
    return [
      { label: 'Pipe', value: `${od} mm OD, resting on the channel` },
      { label: 'Bolt', value: `M${bolt} across the top` },
      { label: 'Design load, about', value: `${od <= 35 ? 2.7 : od <= 61 ? 4.4 : 6.7} kN` },
    ]
  },
}

const cantileverOf = (p: Params) => ({ L: num(p, 'length', 450), s: STRUT['41x41'], k: fin(p, 'pg').k })

const cantileverArm: PartDef = {
  id: 'bracket-cantilever',
  name: 'Cantilever arm',
  category: 'structural',
  blurb: 'Strut arm on a base plate, for trays and services off a wall',
  tags: [
    'cantilever arm', 'cantilever bracket', 'wall bracket', 'heavy duty bracket', 'strut bracket', 'unistrut bracket', 'support arm',
    'cable tray bracket', 'bracket', 'cantilever', 'arm', 'strut', 'shelf bracket',
  ],
  doc: { description: 'A length of 41 × 41 strut welded square to a base plate with two anchor holes. Its limit is usually the top anchor, which carries the whole moment as pull-out, not the steel.' },
  price: (p) => {
    const { L, k } = cantileverOf(p)
    return (14 + L * 0.035) * k
  },
  mass: (p) => {
    const { L, s } = cantileverOf(p)
    const g = L >= 300 ? Math.min(0.3 * L, 90) : 0
    return L * s.kgm + 80 * 200 * 8 * 7.85e-3 + 0.5 * g * g * 6 * 7.85e-3
  },
  params: [
    { key: 'length', label: 'Reach', type: 'number', unit: 'mm', default: 450, min: 150, max: 900, step: 50, group: 'Arm' },
    finishParam(['pg', 'hdg'], 'pg'),
  ],
  solids: (p) => {
    const { L, s } = cantileverOf(p)
    const mat = fin(p, 'pg').mat
    const prof = strutProfile(s.w, s.h, s.t, s.lip).map(([x, y]) => [x, y + 100] as Vec2)
    const out: Solid[] = [
      { kind: 'box', mat, size: [80, 200, 8], at: [0, 100, 4] },
      { kind: 'extrude', mat, profile: { outline: prof }, depth: L, at: [0, 0, 8 + L / 2] },
      { kind: 'box', mat: PVC_BLACK, size: [43, 43, 3], at: [0, 100 + s.h / 2, 8 + L + 1.5], bevel: 1 },
      { kind: 'cyl', mat: DARK, r: 6.5, h: 8.4, seg: 16, rot: [90, 0, 0], at: [0, 20, 4], noCollide: true },
      { kind: 'cyl', mat: DARK, r: 6.5, h: 8.4, seg: 16, rot: [90, 0, 0], at: [0, 180, 4], noCollide: true },
    ]
    if (L >= 300) {
      const g = Math.min(0.3 * L, 90)
      out.push({ kind: 'extrude', mat, profile: { outline: [[-8, 100], [-(8 + g), 100], [-8, 100 - g]] }, depth: 6, rot: [0, 90, 0] })
    }
    return out
  },
  ports: (p) => {
    const { L, s } = cantileverOf(p)
    const out: Port[] = [
      face('wall', 'Base plate, to the wall', [0, 100, 0], [0, 0, -1]),
      mech('anchor-top', 'Top anchor hole', [0, 180, 0], [0, 0, -1], { type: 'hole', size: 13 }),
      mech('anchor-bottom', 'Bottom anchor hole', [0, 20, 0], [0, 0, -1], { type: 'hole', size: 13 }),
      face('tip', 'Tip', [0, 100 + s.h / 2, 8 + L + 3], [0, 0, 1]),
    ]
    for (let z = 8 + 25, i = 0; z < 8 + L; z += 50, i++) {
      out.push(mech(`slot-${i}`, 'Slot', [0, 100 + s.h, z], UP, { type: 'tslot', size: STRUT_SLOT }, 'slot'))
    }
    return out
  },
  readouts: (p) => {
    const { L, s } = cantileverOf(p)
    const tip = Math.min(s.m / (L / 1000), 4500)
    const udl = Math.min((2 * s.m) / (L / 1000), 9000)
    const pull = (tip * (L + 8)) / 160
    return [
      { label: 'Reach', value: `${L} mm` },
      { label: 'Point load at the tip, about', value: `${(tip / 1000).toFixed(1)} kN (${Math.round(tip / 9.81)} kg)` },
      { label: 'Spread along the arm, about', value: `${(udl / 1000).toFixed(1)} kN (${Math.round(udl / 9.81)} kg)` },
      { label: 'Top anchor pulls', value: `about ${(pull / 1000).toFixed(1)} kN at that tip load; choose the anchor for this` },
    ]
  },
}

/* ================================================================== */
/* Conduit, boxes and cable tray                                       */
/* ================================================================== */

const CONDUIT: Record<string, {
  label: string; od: number; wall: number; kind: 'pvc' | 'steel' | 'emt'; perM: number; R: number; bend: number
  coupler: { len: number; wall: number; price: number }
}> = {
  'pvc-20': { label: 'PVC 20 mm, heavy gauge', od: 20, wall: 1.6, kind: 'pvc', perM: 1.2, R: 60, bend: 0.9, coupler: { len: 45, wall: 2, price: 0.35 } },
  'pvc-25': { label: 'PVC 25 mm, heavy gauge', od: 25, wall: 1.8, kind: 'pvc', perM: 1.7, R: 75, bend: 1.3, coupler: { len: 50, wall: 2.2, price: 0.5 } },
  'pvc-32': { label: 'PVC 32 mm, heavy gauge', od: 32, wall: 2.1, kind: 'pvc', perM: 2.6, R: 96, bend: 2.2, coupler: { len: 56, wall: 2.4, price: 0.8 } },
  'steel-20': { label: 'Steel 20 mm, galvanised', od: 20, wall: 1.6, kind: 'steel', perM: 3.5, R: 60, bend: 4, coupler: { len: 38, wall: 2.4, price: 1.2 } },
  'steel-25': { label: 'Steel 25 mm, galvanised', od: 25, wall: 1.6, kind: 'steel', perM: 4.5, R: 75, bend: 5.5, coupler: { len: 42, wall: 2.6, price: 1.6 } },
  'steel-32': { label: 'Steel 32 mm, galvanised', od: 32, wall: 1.8, kind: 'steel', perM: 6, R: 96, bend: 8, coupler: { len: 48, wall: 2.8, price: 2.4 } },
  'emt-050': { label: 'EMT 1/2 in', od: 17.93, wall: 1.07, kind: 'emt', perM: 3, R: 102, bend: 3, coupler: { len: 43, wall: 1.6, price: 0.9 } },
  'emt-075': { label: 'EMT 3/4 in', od: 23.42, wall: 1.24, kind: 'emt', perM: 4.6, R: 114, bend: 4.5, coupler: { len: 51, wall: 1.7, price: 1.3 } },
  'emt-100': { label: 'EMT 1 in', od: 29.54, wall: 1.45, kind: 'emt', perM: 7.2, R: 146, bend: 7, coupler: { len: 57, wall: 1.8, price: 2.2 } },
}

const SYSTEM_PARAM: ParamSpec = {
  key: 'system', label: 'System', type: 'enum', default: 'pvc-20', group: 'Conduit',
  options: Object.entries(CONDUIT).map(([value, v]) => ({ value, label: v.label })),
}

const conduitOf = (p: Params) => CONDUIT[str(p, 'system', 'pvc-20')] ?? CONDUIT['pvc-20']
const conduitMat = (kind: string): Material => (kind === 'pvc' ? PVC_WHITE : kind === 'steel' ? GALV : EMT_STEEL)
const conduitDensity = (kind: string): number => (kind === 'pvc' ? 1.4 : 7.85)

/** How many singles fit at 40% fill: 2.5 mm² 6491X in metric, 12 AWG THHN in EMT. */
function conduitFill(c: (typeof CONDUIT)[string]): string {
  const id = c.od - 2 * c.wall
  const wire = c.kind === 'emt' ? 3.3 : 3.8
  const n = Math.floor((0.4 * id * id) / (wire * wire))
  return c.kind === 'emt' ? `about ${n} × 12 AWG THHN at 40% fill` : `about ${n} × 2.5 mm² singles at 40% fill`
}

const conduit: PartDef = {
  id: 'conduit',
  name: 'Conduit',
  category: 'mains',
  blurb: 'Rigid PVC, steel or EMT tube that cables are drawn into',
  tags: ['conduit', 'electrical conduit', 'pvc conduit', 'steel conduit', 'emt', 'galvanised conduit', 'containment', 'cable protection', 'pipe', 'tube', 'thin wall conduit', '20mm', '25mm', '32mm'],
  doc: { description: 'Rigid conduit in 3 m (or 10 ft) lengths, fixed with saddles and joined with couplers and bends. Cables are drawn in afterwards, so the bore and the number of bends decide what will go through.' },
  price: (p) => (num(p, 'length', 3000) / 1000) * conduitOf(p).perM,
  params: [SYSTEM_PARAM, { key: 'length', label: 'Length', type: 'number', unit: 'mm', default: 3000, min: 100, max: 6000, step: 50, group: 'Conduit' }],
  solids: (p) => {
    const c = conduitOf(p)
    return [
      {
        kind: 'extrude', mat: conduitMat(c.kind), profile: annulus(c.od / 2, c.od / 2 - c.wall, 0, 0, 32),
        depth: num(p, 'length', 3000), rot: [0, 90, 0], at: [0, c.od / 2, 0],
      },
    ]
  },
  ports: (p) => {
    const c = conduitOf(p)
    const L = num(p, 'length', 3000)
    return [
      mech('end-a', 'End A', [-L / 2, c.od / 2, 0], [-1, 0, 0], { type: 'stud', size: c.od }),
      mech('end-b', 'End B', [L / 2, c.od / 2, 0], [1, 0, 0], { type: 'stud', size: c.od }),
      face('surface', 'Against the surface', [0, 0, 0], DOWN),
    ]
  },
  readouts: (p) => {
    const c = conduitOf(p)
    const id = c.od - 2 * c.wall
    return [
      { label: 'Bore', value: `${id.toFixed(1)} mm inside, ${c.od} mm outside` },
      { label: 'Holds', value: `${conduitFill(c)}, fewer with bends` },
      { label: 'Mass', value: `${(((Math.PI / 4) * (c.od ** 2 - id ** 2) * conduitDensity(c.kind)) / 1000).toFixed(2)} kg/m` },
      { label: 'Fix it', value: c.kind === 'pvc' ? 'Saddles every 0.8 to 1 m; allow for expansion on long runs' : 'Saddles or strut clamps every 1.5 to 3 m' },
    ]
  },
}

function bendGeom(p: Params) {
  const c = conduitOf(p)
  const socketed = c.kind !== 'emt'
  const r = c.od / 2
  const s = socketed ? Math.round(c.od * 1.5) : 38
  const rS = socketed ? r + 2.2 : r
  const off = (c.R - s) / 2
  const P = (x: number, z: number): Vec3 => [x - off, rS, z - off]
  return { c, socketed, r, s, rS, P }
}

const conduitBend: PartDef = {
  id: 'conduit-bend',
  name: 'Conduit bend',
  category: 'mains',
  blurb: '90° bend or elbow, socketed or plain',
  tags: ['conduit bend', 'conduit elbow', 'elbow', 'bend', 'normal bend', 'conduit', 'sweep', '90 degree bend', 'emt elbow', 'pvc bend', 'fitting'],
  doc: { description: 'A factory 90° bend. PVC and steel normal bends have a socket each end for the conduit; an EMT elbow has plain ends that take a coupling.' },
  price: (p) => conduitOf(p).bend,
  mass: (p) => {
    const { c, socketed, s } = bendGeom(p)
    const id = c.od - 2 * c.wall
    let v = (Math.PI / 4) * (c.od ** 2 - id ** 2) * ((Math.PI * c.R) / 2 + (socketed ? 0 : 2 * s))
    if (socketed) v += 2 * s * (Math.PI / 4) * ((c.od + 4.4) ** 2 - c.od ** 2)
    return (v * conduitDensity(c.kind)) / 1000
  },
  params: [SYSTEM_PARAM],
  solids: (p) => {
    const { c, socketed, r, s, rS, P } = bendGeom(p)
    const mat = conduitMat(c.kind)
    const path: Vec3[] = []
    if (!socketed) path.push(P(c.R, -s))
    for (let i = 0; i <= 12; i++) {
      const a = (i / 12) * (Math.PI / 2)
      path.push(P(c.R * Math.cos(a), c.R * Math.sin(a)))
    }
    if (!socketed) path.push(P(-s, c.R))
    const out: Solid[] = [{ kind: 'tube', mat, r, seg: 20, path }]
    const bore = socketed ? r : r - c.wall
    const a = P(c.R, -s)
    const b = P(-s, c.R)
    if (socketed) {
      out.push({ kind: 'cyl', mat, r: rS, h: s, seg: 24, rot: [90, 0, 0], at: P(c.R, -s / 2) })
      out.push({ kind: 'cyl', mat, r: rS, h: s, seg: 24, rot: [0, 0, 90], at: P(-s / 2, c.R) })
    }
    out.push({ kind: 'cyl', mat: DARK, r: bore, h: 0.4, seg: 20, rot: [90, 0, 0], at: [a[0], a[1], a[2] - 0.25], noCollide: true })
    out.push({ kind: 'cyl', mat: DARK, r: bore, h: 0.4, seg: 20, rot: [0, 0, 90], at: [b[0] - 0.25, b[1], b[2]], noCollide: true })
    return out
  },
  ports: (p) => {
    const { c, socketed, s, P } = bendGeom(p)
    const mate: Mate = socketed ? { type: 'hole', size: c.od } : { type: 'stud', size: c.od }
    return [
      mech('a', socketed ? 'Socket A' : 'End A', P(c.R, -s), [0, 0, -1], mate),
      mech('b', socketed ? 'Socket B' : 'End B', P(-s, c.R), [-1, 0, 0], mate),
    ]
  },
  readouts: (p) => {
    const { c, s } = bendGeom(p)
    return [
      { label: 'Centreline radius', value: `${c.R} mm` },
      { label: 'Each end is', value: `${c.R + s} mm from the corner` },
      { label: 'Between draw-in points', value: 'No more than the equivalent of two to four 90° bends' },
    ]
  },
}

const couplerGeom = (p: Params) => {
  const c = conduitOf(p)
  return { c, len: c.coupler.len, ro: c.od / 2 + c.coupler.wall }
}

const conduitCoupler: PartDef = {
  id: 'conduit-coupler',
  name: 'Conduit coupler',
  category: 'mains',
  blurb: 'Joins two lengths of conduit end to end',
  tags: ['conduit coupler', 'conduit coupling', 'coupler', 'coupling', 'conduit', 'emt coupling', 'set screw coupling', 'socket', 'joiner', 'fitting'],
  doc: { description: 'A sleeve that joins two lengths of conduit: solvent-welded on PVC, threaded on steel, and held by set screws on EMT.' },
  price: (p) => conduitOf(p).coupler.price,
  mass: (p) => {
    const { c, len, ro } = couplerGeom(p)
    return ((Math.PI / 4) * ((2 * ro) ** 2 - c.od ** 2) * len * conduitDensity(c.kind)) / 1000
  },
  params: [SYSTEM_PARAM],
  solids: (p) => {
    const { c, len, ro } = couplerGeom(p)
    const mat = conduitMat(c.kind)
    const out: Solid[] = [
      { kind: 'cyl', mat, r: ro, h: len, seg: 28, rot: [0, 0, 90], at: [0, ro, 0], chamfer: 0.5 },
      { kind: 'cyl', mat: DARK, r: c.od / 2, h: 0.4, seg: 24, rot: [0, 0, 90], at: [-len / 2 - 0.2, ro, 0], noCollide: true },
      { kind: 'cyl', mat: DARK, r: c.od / 2, h: 0.4, seg: 24, rot: [0, 0, 90], at: [len / 2 + 0.2, ro, 0], noCollide: true },
    ]
    if (c.kind === 'emt') {
      for (const x of [-len / 4, len / 4]) out.push({ kind: 'cyl', mat: 'steel-zinc', r: 2.6, h: 4, seg: 12, at: [x, 2 * ro + 1.5, 0] })
    }
    return out
  },
  ports: (p) => {
    const { c, len, ro } = couplerGeom(p)
    return [
      mech('a', 'Socket A', [-len / 2, ro, 0], [-1, 0, 0], { type: 'hole', size: c.od }),
      mech('b', 'Socket B', [len / 2, ro, 0], [1, 0, 0], { type: 'hole', size: c.od }),
    ]
  },
  readouts: (p) => {
    const { c, len } = couplerGeom(p)
    return [
      { label: 'Takes', value: `${c.od} mm conduit, ${(len / 2).toFixed(0)} mm into each end` },
      { label: 'Joint', value: c.kind === 'pvc' ? 'Solvent cement' : c.kind === 'steel' ? 'Threaded, also the earth path' : 'Two set screws, also the earth path' },
    ]
  },
}

const JB_SIZES: Record<string, { w: number; h: number; d: number; label: string; us?: boolean }> = {
  '75x75x50': { w: 75, h: 75, d: 50, label: '75 × 75 × 50' },
  '100x100x50': { w: 100, h: 100, d: 50, label: '100 × 100 × 50' },
  '150x150x75': { w: 150, h: 150, d: 75, label: '150 × 150 × 75' },
  '225x225x100': { w: 225, h: 225, d: 100, label: '225 × 225 × 100' },
  'us-4sq': { w: 102, h: 102, d: 38, label: '4 in square, 1-1/2 in deep', us: true },
  'us-4-11': { w: 119, h: 119, d: 54, label: '4-11/16 in square, 2-1/8 in deep', us: true },
}

const JB_PRICE: Record<string, [number, number]> = {
  '75x75x50': [4, 6], '100x100x50': [5.5, 8], '150x150x75': [10, 14], '225x225x100': [22, 28], 'us-4sq': [3, 3.5], 'us-4-11': [5, 6.5],
}

function jbGeom(p: Params) {
  const key = str(p, 'size', '100x100x50')
  const s = JB_SIZES[key] ?? JB_SIZES['100x100x50']
  const steel = str(p, 'material', 'pvc') === 'steel'
  return { key, s, steel, t: steel ? 1 : 2.5, lid: steel ? 1.5 : 4 }
}

const junctionBox: PartDef = {
  id: 'box-junction',
  name: 'Junction box',
  category: 'mains',
  blurb: 'Surface adaptable box with an L, N, E terminal block',
  tags: ['junction box', 'junction', 'adaptable box', 'box', 'jb', 'electrical box', 'enclosure', 'terminal box', 'pull box', 'connection box', 'joint box', 'ip65', 'knockout box'],
  doc: { description: 'A surface box with a screwed lid where cables are joined. This one carries a 32 A terminal block for live, neutral and earth, three cables to each; the PVC version is gasketed to IP65.' },
  price: (p) => {
    const { key, steel } = jbGeom(p)
    return (JB_PRICE[key] ?? JB_PRICE['100x100x50'])[steel ? 1 : 0] + 3
  },
  mass: (p) => {
    const { s, steel, t } = jbGeom(p)
    const area = 2 * (s.w * s.h + s.w * s.d + s.h * s.d)
    return (area * t * (steel ? 7.85 : 1.4)) / 1000 + 25
  },
  params: [
    { key: 'size', label: 'Size', type: 'enum', default: '100x100x50', group: 'Box', options: Object.entries(JB_SIZES).map(([value, v]) => ({ value, label: v.label })) },
    { key: 'material', label: 'Material', type: 'enum', default: 'pvc', group: 'Box', options: [{ value: 'pvc', label: 'PVC, IP65 with gasket' }, { value: 'steel', label: 'Galvanised steel, knockouts' }] },
  ],
  solids: (p) => {
    const { s, steel, lid } = jbGeom(p)
    const body: Material = steel ? GALV : PVC_GREY
    const out: Solid[] = [
      { kind: 'box', mat: body, size: [s.w, s.d - lid, s.h], at: [0, (s.d - lid) / 2, 0], bevel: steel ? 0.5 : 2 },
      { kind: 'box', mat: body, size: [s.w, lid, s.h], at: [0, s.d - lid / 2, 0], bevel: steel ? 0.4 : 1.5 },
    ]
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      out.push({ kind: 'cyl', mat: 'stainless-304', r: 2.6, h: 0.6, seg: 12, at: [x * (s.w / 2 - 7), s.d + 0.3, z * (s.h / 2 - 7)], noCollide: true })
    }
    const per = s.w >= 150 ? 2 : 1
    const ky = (s.d - lid) / 2
    for (let i = 0; i < per; i++) {
      const u = per === 1 ? 0 : (i - 0.5) * (s.w / 2)
      const sides: [Vec3, Vec3][] = [
        [[u, ky, s.h / 2 + 0.2], [90, 0, 0]], [[u, ky, -s.h / 2 - 0.2], [90, 0, 0]],
        [[s.w / 2 + 0.2, ky, u], [0, 0, 90]], [[-s.w / 2 - 0.2, ky, u], [0, 0, 90]],
      ]
      for (const [at, rot] of sides) {
        out.push({ kind: 'cyl', mat: steel ? DARK : EPDM, r: 10, h: steel ? 0.4 : 1.6, seg: 20, rot, at, noCollide: true })
      }
    }
    return out
  },
  ports: (p) => {
    const { s, lid } = jbGeom(p)
    const ky = (s.d - lid) / 2
    const per = s.w >= 150 ? 2 : 1
    const out: Port[] = [face('base', 'Base, to the surface', [0, 0, 0], DOWN), face('lid', 'Lid', [0, s.d, 0], UP)]
    for (let i = 0; i < per; i++) {
      const u = per === 1 ? 0 : (i - 0.5) * (s.w / 2)
      const n = per === 1 ? '' : String(i + 1)
      out.push(mech(`entry-front${n}`, 'Cable entry, 20 mm', [u, ky, s.h / 2], [0, 0, 1], { type: 'hole', size: 20 }))
      out.push(mech(`entry-back${n}`, 'Cable entry, 20 mm', [u, ky, -s.h / 2], [0, 0, -1], { type: 'hole', size: 20 }))
      out.push(mech(`entry-right${n}`, 'Cable entry, 20 mm', [s.w / 2, ky, u], [1, 0, 0], { type: 'hole', size: 20 }))
      out.push(mech(`entry-left${n}`, 'Cable entry, 20 mm', [-s.w / 2, ky, u], [-1, 0, 0], { type: 'hole', size: 20 }))
    }
    let k = 0
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      out.push(mech(`fix-${++k}`, 'Fixing hole', [x * (s.w / 2 - 10), 0, z * (s.h / 2 - 10)], DOWN, { type: 'hole', size: 4.5 }, 'fix'))
    }
    const terms: [string, string, 'passive' | 'gnd'][] = [['l', 'L', 'passive'], ['n', 'N', 'passive'], ['e', 'E', 'gnd']]
    terms.forEach(([id, name, role], col) => {
      for (let i = 1; i <= 3; i++) {
        out.push({
          id: `${id}${i}`, label: `${name}, cable ${i}`, kind: 'electrical',
          pos: [(col - 1) * 12, s.d * 0.45, (i - 2) * 8], dir: UP, role, imax: 32, groupId: id,
        })
      }
    })
    return out
  },
  readouts: (p) => {
    const { s, t } = jbGeom(p)
    const vol = ((s.w - 2 * t) * (s.h - 2 * t) * (s.d - 2 * t)) / 1000
    const cuin = vol / 16.387
    return [
      { label: 'Inside', value: `${s.w - 2 * t} × ${s.h - 2 * t} × ${s.d - 2 * t} mm, ${Math.round(vol)} cm³` },
      ...(s.us ? [{ label: 'Box fill (NEC 314.16)', value: `${cuin.toFixed(1)} cu in, ${Math.floor(cuin / 2.25)} × 12 AWG conductors` }] : []),
      { label: 'Terminals', value: 'L, N and E, 32 A, three cables each' },
      { label: 'Rating', value: str(p, 'material', 'pvc') === 'steel' ? 'IP4X; earth the box itself' : 'IP65 with the gasket and sealed glands' },
    ]
  },
}

const BACKBOX: Record<string, { label: string; w: [number, number]; h: number; round?: boolean; lugs: number; lugSize: number; vertical: boolean }> = {
  uk: { label: 'UK, BS 4662', w: [75, 146], h: 75, lugs: 60.3, lugSize: 3.5, vertical: true },
  eu: { label: 'Europe, 68 mm round', w: [68, 139], h: 68, round: true, lugs: 60, lugSize: 3, vertical: false },
  us: { label: 'US device box', w: [57, 102], h: 95, lugs: 83.3, lugSize: 3.5, vertical: true },
}

function backBoxGeom(p: Params) {
  const style = str(p, 'style', 'uk')
  const b = BACKBOX[style] ?? BACKBOX.uk
  const two = str(p, 'gangs', '1') === '2'
  const dry = str(p, 'type', 'masonry') === 'drylining'
  const steel = style === 'uk' && !dry
  return { style, b, two, dry, steel, W: b.w[two ? 1 : 0], H: b.h, dep: num(p, 'depth', 35), t: steel ? 1 : 2.2 }
}

/** Where the accessory screws go, relative to the box centre. */
function backBoxLugs(g: ReturnType<typeof backBoxGeom>): [number, number][] {
  const { b, two } = g
  if (b.vertical && !(two && g.style === 'uk')) {
    const xs = two ? [-23, 23] : [0]
    return xs.flatMap((x) => [[x, -b.lugs / 2], [x, b.lugs / 2]] as [number, number][])
  }
  if (g.style === 'uk') return [[-60.3, 0], [60.3, 0]]
  // Round boxes: each has its own pair of device screws either side.
  const cxs = two ? [-35.5, 35.5] : [0]
  return cxs.flatMap((cx) => [[cx - b.lugs / 2, 0], [cx + b.lugs / 2, 0]] as [number, number][])
}

const backBox: PartDef = {
  id: 'box-back',
  name: 'Flush back box',
  category: 'mains',
  blurb: 'The box in the wall behind a socket or switch',
  tags: [
    'back box', 'flush box', 'pattress', 'socket box', 'switch box', 'dry lining box', 'flush mounting box', 'device box', 'gang box',
    'electrical box', 'wall box', 'outlet box', 'hollow wall box', 'box',
  ],
  doc: { description: 'A box set into the wall so a socket or switch sits flush. A masonry box is chased into brick or block and screwed in; a dry-lining box clamps to plasterboard with spring wings.' },
  price: (p) => {
    const { style, two, dry, dep } = backBoxGeom(p)
    const base = style === 'uk' ? (dry ? 1 : 1.2) : style === 'eu' ? 0.4 : 0.8
    return (base + Math.max(0, dep - 25) * 0.02) * (two ? 1.8 : 1)
  },
  mass: (p) => {
    const { W, H, dep, t, steel } = backBoxGeom(p)
    return ((2 * (W + H) * dep + W * H) * t * (steel ? 7.85 : 1.4)) / 1000
  },
  params: [
    { key: 'style', label: 'Standard', type: 'enum', default: 'uk', group: 'Box', options: Object.entries(BACKBOX).map(([value, v]) => ({ value, label: v.label })) },
    { key: 'gangs', label: 'Gangs', type: 'enum', default: '1', group: 'Box', options: [{ value: '1', label: 'Single' }, { value: '2', label: 'Double' }] },
    { key: 'depth', label: 'Depth', type: 'number', unit: 'mm', default: 35, min: 25, max: 70, step: 1, group: 'Box' },
    { key: 'type', label: 'Wall', type: 'enum', default: 'masonry', group: 'Box', options: [{ value: 'masonry', label: 'Masonry, flush' }, { value: 'drylining', label: 'Dry lining, spring wings' }] },
  ],
  solids: (p) => {
    const g = backBoxGeom(p)
    const { b, two, dry, steel, W, H, dep, t } = g
    const mat: Material = steel ? GALV : PVC_GREY
    const out: Solid[] = []
    if (b.round) {
      for (const cx of two ? [-35.5, 35.5] : [0]) {
        out.push({ kind: 'cyl', mat, r: 34, h: dep, seg: 36, capped: false, rot: [90, 0, 0], at: [cx, 34, -dep / 2] })
        out.push({ kind: 'cyl', mat, r: 34, h: t, seg: 36, rot: [90, 0, 0], at: [cx, 34, -dep + t / 2] })
      }
    } else {
      out.push({ kind: 'box', mat, size: [W, H, t], at: [0, H / 2, -dep + t / 2] })
      for (const s of [-1, 1]) {
        out.push({ kind: 'box', mat, size: [t, H, dep], at: [s * (W / 2 - t / 2), H / 2, -dep / 2] })
        out.push({ kind: 'box', mat, size: [W, t, dep], at: [0, s > 0 ? H - t / 2 : t / 2, -dep / 2] })
      }
      out.push({ kind: 'cyl', mat: DARK, r: 10, h: 0.4, seg: 18, at: [0, H + 0.2, -dep / 2], noCollide: true })
      out.push({ kind: 'cyl', mat: DARK, r: 10, h: 0.4, seg: 18, at: [0, -0.2, -dep / 2], noCollide: true })
    }
    for (const [x, y] of backBoxLugs(g)) {
      out.push({ kind: 'box', mat, size: [9, 9, 6], at: [x * 0.98, H / 2 + y * 0.98, -4] })
      out.push({ kind: 'cyl', mat: DARK, r: b.lugSize / 2, h: 0.4, seg: 10, rot: [90, 0, 0], at: [x, H / 2 + y, -0.8], noCollide: true })
    }
    if (dry) {
      const half = b.round ? (two ? 35.5 + 34 : 34) : W / 2
      for (const s of [-1, 1]) out.push({ kind: 'box', mat: PVC_GREY, size: [7, 22, 3], at: [s * (half + 3.5), H / 2, -15], bevel: 0.5 })
    }
    return out
  },
  ports: (p) => {
    const g = backBoxGeom(p)
    const { b, H, dep } = g
    return [
      face('face', 'Accessory face', [0, H / 2, 0], [0, 0, 1]),
      face('back', 'Back', [0, H / 2, -dep], [0, 0, -1]),
      ...backBoxLugs(g).map(([x, y], i) => mech(`lug-${i + 1}`, 'Accessory screw', [x, H / 2 + y, 0], [0, 0, 1], { type: 'thread', size: b.lugSize }, 'lug')),
      mech('entry-top', 'Cable entry, top', [0, H, -dep / 2], UP, { type: 'hole', size: 20 }),
      mech('entry-bottom', 'Cable entry, bottom', [0, 0, -dep / 2], DOWN, { type: 'hole', size: 20 }),
    ]
  },
  readouts: (p) => {
    const { style, b, two, dry, W, H, dep, t } = backBoxGeom(p)
    const vol = b.round ? (two ? 2 : 1) * Math.PI * 32 * 32 * (dep - t) / 1000 : ((W - 2 * t) * (H - 2 * t) * (dep - t)) / 1000
    const cut =
      style === 'eu' ? (two ? 'Two 68 mm holes at 71 mm centres' : '68 mm hole saw')
      : dry ? `${W - 6} × ${H - 6} mm hole in the board`
      : `Chase ${W + 5} × ${H + 5} mm, ${dep + 3} mm deep`
    return [
      { label: 'Cut-out', value: cut },
      { label: 'Screw centres', value: style === 'us' ? '83.3 mm (3-9/32 in), #6-32' : style === 'eu' ? '60 mm' : `${two ? 120.6 : 60.3} mm, M3.5` },
      { label: 'Volume', value: `${Math.round(vol)} cm³${style === 'us' ? `, ${(vol / 16.387).toFixed(1)} cu in` : ''}` },
      ...(dry ? [{ label: 'Board', value: '9.5 to 20 mm plasterboard; the wings clamp behind it' }] : []),
    ]
  },
}

/* ------------------------------------------------------------------ */
/* Consumer unit                                                       */
/* ------------------------------------------------------------------ */

/*
 * Region, voltage and the region parameter, copied from setup.ts exactly so
 * a consumer unit offers the same countries and voltages as the socket it
 * ultimately feeds.
 */
const REGION_STANDARD: Record<string, string> = {
  uk: 'bs1363',
  eu: 'schuko',
  us: 'nema5-15',
  au: 'as3112',
  jp: 'nema1-15',
  cn: 'gb2099',
  in: 'bs546',
  ch: 'sev1011',
  it: 'cei23-50',
  br: 'nbr14136',
}

const REGIONS: Record<string, { v: number; label: string; amps: number; standard: string }> =
  Object.fromEntries(
    Object.entries(REGION_STANDARD).map(([code, standard]) => {
      const w = WALL[standard]
      return [code, { v: w.v ?? 230, label: w.label, amps: w.amps, standard }]
    }),
  )

const REGION_PARAM = {
  key: 'region', label: 'Region', type: 'enum' as const, default: 'uk', group: 'Mains',
  options: Object.entries(REGIONS).map(([value, r]) => ({ value, label: r.label })),
}

const volts = (p: Params): number => (REGIONS[str(p, 'region', 'uk')] ?? REGIONS.uk).v

const BREAKER_RATINGS = [6, 10, 13, 15, 16, 20, 25, 30, 32, 40, 45, 50, 63]
const CU_MAX_WAYS = 40

const cuWays = (p: Params): number => parseInt(str(p, 'ways', '10'), 10) || 10

/** The breakers fitted, in way order, from the ratings typed in. Ways past the list are spare. */
function cuFitted(p: Params): number[] {
  return str(p, 'ratings', '')
    .split(/[^0-9]+/)
    .map(Number)
    .filter((v) => BREAKER_RATINGS.includes(v))
    .slice(0, cuWays(p))
}

interface CuSlot { kind: 'main' | 'rcd' | 'mcb' | 'blank'; mods: number; way?: number; x: number; y: number }

/** Where every device in the unit sits, and the size of the enclosure round them. */
function cuLayout(p: Params): { W: number; H: number; D: number; Dc: number; slots: CuSlot[]; us: boolean } {
  const ways = cuWays(p)
  const fitted = cuFitted(p).length
  if (str(p, 'region', 'uk') === 'us') {
    // A North American panel: two columns of plug-on breakers under a main.
    const H = 330 + Math.ceil(ways / 2) * 25.4
    const slots: CuSlot[] = [{ kind: 'main', mods: 2, x: 0, y: H - 75 }]
    for (let i = 0; i < ways; i++) {
      slots.push({
        kind: i < fitted ? 'mcb' : 'blank', mods: 1, way: i < fitted ? i + 1 : undefined,
        x: i % 2 === 0 ? -52 : 52, y: H - 140 - Math.floor(i / 2) * 25.4,
      })
    }
    return { W: 362, H, D: 95, Dc: 75, slots, us: true }
  }
  // DIN-rail modules, 18 mm each, in rows of up to 22.
  const prot = str(p, 'protection', 'dual-rcd')
  const seq: { kind: CuSlot['kind']; mods: number; way?: number }[] = [{ kind: 'main', mods: 2 }]
  const way = (i: number) => (i < fitted ? { kind: 'mcb' as const, mods: 1, way: i + 1 } : { kind: 'blank' as const, mods: 1 })
  if (prot === 'dual-rcd') {
    const half = Math.ceil(ways / 2)
    seq.push({ kind: 'rcd', mods: 2 })
    for (let i = 0; i < half; i++) seq.push(way(i))
    seq.push({ kind: 'rcd', mods: 2 })
    for (let i = half; i < ways; i++) seq.push(way(i))
  } else {
    for (let i = 0; i < ways; i++) seq.push(way(i))
  }
  const total = seq.reduce((s, d) => s + d.mods, 0)
  const perRow = Math.ceil(total / Math.ceil(total / 22))
  const placed: { d: (typeof seq)[number]; row: number; col: number }[] = []
  let row = 0
  let col = 0
  let cols = 0
  for (const d of seq) {
    if (col > 0 && col + d.mods > perRow) {
      row++
      col = 0
    }
    placed.push({ d, row, col })
    col += d.mods
    cols = Math.max(cols, col)
  }
  const rows = row + 1
  const W = cols * 18 + 80
  const H = 100 + 150 * rows
  const slots = placed.map(({ d, row: r, col: c }) => ({
    ...d, x: -cols * 9 + (c + d.mods / 2) * 18, y: H - 90 - r * 150,
  }))
  return { W, H, D: 110, Dc: 90, slots, us: false }
}

const consumerUnit: PartDef = {
  id: 'consumer-unit',
  name: 'Consumer unit',
  category: 'mains',
  blurb: 'Main switch, RCDs and a breaker for every circuit',
  tags: [
    'consumer unit', 'breaker panel', 'load centre', 'load center', 'distribution board', 'fuse box', 'fuse board', 'panelboard',
    'breaker box', 'electrical panel', 'consumer', 'panel', 'breaker', 'db', 'mcb', 'rcd', 'rcbo', 'main switch', 'mains',
  ],
  doc: {
    description:
      'The board where the supply enters a building and splits into final circuits, each behind its own breaker. It is the source for everything downstream: it supplies the region voltage through the external loop impedance Ze, with earth bonded to neutral as at the supply head.',
  },
  price: (p) => {
    const fitted = cuFitted(p).length
    const ways = cuWays(p)
    const prot = str(p, 'protection', 'dual-rcd')
    if (str(p, 'region', 'uk') === 'us') return 90 + ways * 2.5 + fitted * (prot === 'rcbo' ? 45 : 8)
    return 63 + ways * 4 + (prot === 'dual-rcd' ? 70 : 0) + fitted * (prot === 'rcbo' ? 32 : 6)
  },
  mass: (p) => {
    const fitted = cuFitted(p).length
    if (str(p, 'region', 'uk') === 'us') return 6500 + fitted * 150
    return 2500 + cuWays(p) * 60 + fitted * 110 + (str(p, 'protection', 'dual-rcd') === 'dual-rcd' ? 440 : 0)
  },
  params: [
    REGION_PARAM,
    {
      key: 'ways', label: 'Ways', type: 'enum', default: '10', group: 'Board', help: 'Outgoing circuits the board has room for. On a US panel, spaces.',
      options: ['4', '6', '8', '10', '12', '16', '20', '24', '30', '40'].map((v) => ({ value: v, label: `${v} way` })),
    },
    {
      key: 'ratings', label: 'Breakers fitted', type: 'text', default: '32 32 20 16 6 6', group: 'Board',
      help: 'One rating in amps per way, in order. Ways past the end of the list are spare.',
    },
    {
      key: 'protection', label: 'Protection', type: 'enum', default: 'dual-rcd', group: 'Board',
      options: [
        { value: 'dual-rcd', label: 'Split load, two RCDs' },
        { value: 'rcbo', label: 'RCBO on every way' },
        { value: 'mcb', label: 'Breakers only' },
      ],
    },
    { key: 'main', label: 'Main switch', type: 'enum', default: '100', group: 'Board', options: ['63', '80', '100', '125'].map((v) => ({ value: v, label: `${v} A` })) },
    { key: 'on', label: 'Main switch on', type: 'bool', default: true, group: 'Board' },
    {
      key: 'ze', label: 'Ze, external loop', type: 'number', unit: 'Ω', default: 0.35, min: 0.05, max: 2, step: 0.05, group: 'Mains',
      help: 'The supply\'s own loop impedance at the board: 0.35 Ω is the usual limit for a PME (TN-C-S) supply, 0.8 Ω for TN-S.',
    },
  ],
  solids: (p) => {
    const { W, H, Dc, slots, us } = cuLayout(p)
    const on = bool(p, 'on', true)
    const out: Solid[] = [{ kind: 'box', mat: ENAMEL, size: [W, H, Dc], at: [0, H / 2, Dc / 2], bevel: 3 }]
    if (us) {
      out.push({ kind: 'box', mat: { color: '#5A5F66', rough: 0.6, density: 0.01 }, size: [W - 120, H - 150, 1], at: [0, (H - 150) / 2 + 40, Dc + 0.5], noCollide: true })
    } else {
      for (const y of [...new Set(slots.map((s) => s.y))]) {
        out.push({ kind: 'box', mat: DARK, size: [W - 72, 50, 1], at: [0, y, Dc + 0.5], noCollide: true })
      }
    }
    for (const s of slots) {
      if (us) {
        if (s.kind === 'main') {
          out.push({ kind: 'box', mat: BLACK_DEVICE, size: [110, 50, 14], at: [0, s.y, Dc + 7], bevel: 1 })
          out.push({ kind: 'box', mat: BLACK_DEVICE, size: [40, 12, 10], at: [0, s.y + (on ? 8 : -8), Dc + 19], bevel: 1 })
        } else if (s.kind === 'mcb') {
          out.push({ kind: 'box', mat: BLACK_DEVICE, size: [96, 24, 12], at: [s.x, s.y, Dc + 6], bevel: 1 })
          out.push({ kind: 'box', mat: BLACK_DEVICE, size: [12, 10, 8], at: [s.x + (s.x < 0 ? 18 : -18), s.y, Dc + 16], bevel: 1 })
        } else {
          out.push({ kind: 'box', mat: ENAMEL, size: [96, 24, 2], at: [s.x, s.y, Dc + 1] })
        }
        continue
      }
      const w = s.mods * 18 - 0.6
      if (s.kind === 'blank') {
        out.push({ kind: 'box', mat: { color: '#DAD8D2', rough: 0.6, density: 1.4 }, size: [w, 46, 3], at: [s.x, s.y, Dc + 1.5] })
        continue
      }
      out.push({ kind: 'box', mat: DEVICE, size: [w, 46, 12], at: [s.x, s.y, Dc + 6], bevel: 0.8 })
      if (s.kind === 'main') {
        out.push({ kind: 'box', mat: { color: '#C8322A', rough: 0.4, density: 1.2 }, size: [14, 13, 7], at: [s.x, s.y + (on ? 7 : -7), Dc + 15.5], bevel: 1 })
      } else if (s.kind === 'rcd') {
        out.push({ kind: 'box', mat: { color: '#4A5866', rough: 0.45, density: 1.2 }, size: [14, 11, 7], at: [s.x - 3, s.y + (on ? 7 : -7), Dc + 15.5], bevel: 1 })
        out.push({ kind: 'cyl', mat: { color: '#E2B93B', rough: 0.4, density: 1.2 }, r: 2.5, h: 2, seg: 12, rot: [90, 0, 0], at: [s.x + 5, s.y - 14, Dc + 13] })
      } else {
        out.push({ kind: 'box', mat: BLACK_DEVICE, size: [8, 12, 7], at: [s.x, s.y + (on ? 6 : -6), Dc + 15.5], bevel: 1 })
      }
    }
    return out
  },
  ports: (p) => {
    const { W, H, Dc, slots, us } = cuLayout(p)
    const ratings = cuFitted(p)
    const ways = cuWays(p)
    const barX = (i: number) => -W / 2 + 60 + ((i - 1) * (W - 100)) / Math.max(1, ways)
    const out: Port[] = [
      { id: 'n', label: 'Neutral bar', kind: 'electrical', pos: [-W / 2 + 40, 30, 30], dir: DOWN, role: 'passive', imax: 100, groupId: 'nbar' },
      { id: 'e', label: 'Earth bar', kind: 'electrical', pos: [-W / 2 + 40, 14, 30], dir: DOWN, role: 'gnd', imax: 100, groupId: 'ebar' },
    ]
    for (const s of slots) {
      if (!s.way) continue
      const i = s.way
      const r = ratings[i - 1]
      out.push({
        id: `l${i}`, label: `Way ${i}, ${r} A live out`, kind: 'electrical',
        pos: us ? [s.x + (s.x < 0 ? -50 : 50), s.y, 40] : [s.x, s.y - 32, Dc - 20],
        dir: us ? [s.x < 0 ? -1 : 1, 0, 0] : DOWN, role: 'passive', imax: r,
      })
      out.push({ id: `n${i}`, label: `Way ${i} neutral`, kind: 'electrical', pos: [barX(i), 30, 30], dir: DOWN, role: 'passive', imax: r, groupId: 'nbar' })
      out.push({ id: `e${i}`, label: `Way ${i} earth`, kind: 'electrical', pos: [barX(i), 14, 30], dir: DOWN, role: 'gnd', imax: r, groupId: 'ebar' })
    }
    out.push(face('wall', 'Back, to the wall', [0, H / 2, 0], [0, 0, -1]))
    out.push(mech('entry-top', 'Cable entry, top', [0, H, Dc / 2], UP, { type: 'hole', size: 32 }))
    out.push(mech('entry-bottom', 'Cable entry, bottom', [0, 0, Dc / 2], DOWN, { type: 'hole', size: 32 }))
    return out
  },
  electrical: {
    devices: (p) => {
      const on = bool(p, 'on', true)
      const out: DeviceModel[] = [
        { type: 'vsource', v: volts(p), a: '#bus', b: 'n', rint: num(p, 'ze', 0.35) },
        { type: 'short', a: 'e', b: 'n' },
      ]
      cuFitted(p).forEach((_, i) => out.push({ type: 'switch', a: '#bus', b: `l${i + 1}`, closed: on, ron: 0.004, roff: 1e9 }))
      return out
    },
    supplies: Array.from({ length: CU_MAX_WAYS }, (_, i) => `l${i + 1}`),
    limits: { imax: 100, vmax: 500 },
  },
  readouts: (p) => {
    const r = REGIONS[str(p, 'region', 'uk')] ?? REGIONS.uk
    const us = str(p, 'region', 'uk') === 'us'
    const fitted = cuFitted(p)
    const ways = cuWays(p)
    const main = parseInt(str(p, 'main', '100'), 10) || 100
    const prot = str(p, 'protection', 'dual-rcd')
    const ze = num(p, 'ze', 0.35)
    const sum = fitted.reduce((a, b) => a + b, 0)
    const protection = us
      ? prot === 'rcbo' ? 'GFCI / AFCI breakers throughout' : 'Standard breakers; GFCI and AFCI where code requires'
      : prot === 'dual-rcd' ? 'Two 63 A 30 mA RCDs, each covering half the ways'
      : prot === 'rcbo' ? 'An RCBO on every way, so one fault trips one circuit'
      : 'Breakers only, no RCD: an old arrangement, not compliant for new socket circuits'
    return [
      { label: 'Supply', value: us ? `120/240 V split phase, ${main} A main breaker` : `${r.v} V, ${main} A main switch` },
      { label: 'Ways', value: `${fitted.length} fitted of ${ways}, ${ways - fitted.length} spare` },
      { label: 'Breakers', value: fitted.length ? fitted.map((a) => `${a} A`).join(', ') : 'none fitted' },
      { label: 'Protection', value: protection },
      { label: 'Fault current at the board, about', value: `${(r.v / Math.max(ze, 0.01) / 1000).toFixed(2)} kA from Ze ${ze.toFixed(2)} Ω` },
      { label: 'Breakers add up to', value: `${sum} A against a ${main} A main; diversity makes that normal` },
    ]
  },
}

const SWITCH_STYLE: Record<string, { label: string; plate: [number, number][]; h: number; t: number; rocker: [number, number]; body: number; lugs: [number, number][]; amps: number; rating: string }> = {
  uk: { label: 'UK, 86 mm plate', plate: [[86, 86], [86, 86]], h: 86, t: 9, rocker: [18, 28], body: 16, lugs: [[0, -30.15], [0, 30.15]], amps: 10, rating: '10 AX, 250 V' },
  eu: { label: 'Europe, 80 mm frame', plate: [[80, 80], [80, 80]], h: 80, t: 11, rocker: [26, 55], body: 28, lugs: [[-30, 0], [30, 0]], amps: 10, rating: '10 AX, 250 V' },
  us: { label: 'US, decorator plate', plate: [[70, 114], [117, 114]], h: 114, t: 6, rocker: [33, 67], body: 30, lugs: [[0, -41.65], [0, 41.65]], amps: 15, rating: '15 A, 120/277 V' },
}

function switchGeom(p: Params) {
  const st = SWITCH_STYLE[str(p, 'style', 'uk')] ?? SWITCH_STYLE.uk
  const two = str(p, 'gangs', '1') === '2'
  const [W, H] = st.plate[two ? 1 : 0]
  const us = str(p, 'style', 'uk') === 'us'
  const gx = two ? (us ? [-23, 23] : [-st.rocker[0] / 2 - 2, st.rocker[0] / 2 + 2]) : [0]
  // A US two-gang plate covers two devices, each on its own pair of screws.
  const lugs: [number, number][] = us && two ? gx.flatMap((x) => st.lugs.map(([, y]) => [x, y] as [number, number])) : st.lugs
  return { st, two, W, H, gx, lugs, twoWay: str(p, 'ways', '2') === '2' }
}

const lightSwitch: PartDef = {
  id: 'switch-light',
  name: 'Light switch',
  category: 'lighting',
  blurb: 'One or two gangs, one-way or two-way, on a wall plate',
  tags: [
    'light switch', 'switch', 'light', 'wall switch', 'rocker switch', 'one way switch', 'two way switch', 'single pole', '3-way',
    'gang', 'plate switch', 'lighting', 'mains',
  ],
  doc: { description: 'A plate switch that breaks the live to a lighting circuit. A two-way switch has COM, L1 and L2, so two of them control one light from both ends of a stair; wired COM and L1 only, it is a one-way switch.' },
  price: (p) => {
    const { two, twoWay } = switchGeom(p)
    const style = str(p, 'style', 'uk')
    const base = style === 'us' ? (twoWay ? 5 : 3) : style === 'eu' ? 6 : 4
    return two ? base * 1.6 : base
  },
  params: [
    { key: 'style', label: 'Style', type: 'enum', default: 'uk', group: 'Switch', options: Object.entries(SWITCH_STYLE).map(([value, v]) => ({ value, label: v.label })) },
    { key: 'gangs', label: 'Gangs', type: 'enum', default: '1', group: 'Switch', options: [{ value: '1', label: '1 gang' }, { value: '2', label: '2 gang' }] },
    { key: 'ways', label: 'Ways', type: 'enum', default: '2', group: 'Switch', options: [{ value: '1', label: 'One way (single pole)' }, { value: '2', label: 'Two way (US 3-way)' }] },
    { key: 'on', label: 'Gang 1 on', type: 'bool', default: true, group: 'Control' },
    { key: 'on2', label: 'Gang 2 on', type: 'bool', default: true, group: 'Control', showIf: (p) => p.gangs === '2' },
  ],
  solids: (p) => {
    const { st, W, H, gx } = switchGeom(p)
    const ons = [bool(p, 'on', true), bool(p, 'on2', true)]
    const out: Solid[] = [
      { kind: 'box', mat: { color: '#F2F1ED', rough: 0.45, density: 1.4 }, size: [W, H, st.t], at: [0, H / 2, st.t / 2], bevel: 2.5 },
      { kind: 'box', mat: { color: '#C9C7C2', rough: 0.6, density: 1.4 }, size: [Math.min(W - 20, 52 * gx.length), Math.min(H - 20, 56), st.body], at: [0, H / 2, -st.body / 2] },
    ]
    gx.forEach((x, i) => {
      out.push({
        kind: 'box', mat: { color: '#FAF9F6', rough: 0.4, density: 1.4 }, size: [st.rocker[0], st.rocker[1], 5],
        at: [x, H / 2, st.t + 1.5], rot: [ons[i] ? 6 : -6, 0, 0], bevel: 1,
      })
    })
    return out
  },
  ports: (p) => {
    const { st, H, gx, lugs, twoWay } = switchGeom(p)
    const out: Port[] = []
    gx.forEach((x, i) => {
      const sfx = i === 0 ? '' : '-b'
      const g = i === 0 ? '' : ' (gang 2)'
      const term = (id: string, label: string, dx: number): Port => ({
        id: id + sfx, label: label + g, kind: 'electrical', pos: [x + dx, H / 2 + 12, -st.body - 1], dir: [0, 0, -1], role: 'passive', imax: st.amps,
      })
      out.push(term('com', 'COM', 0), term('l1', 'L1', -8))
      if (twoWay) out.push(term('l2', 'L2', 8))
    })
    out.push({ id: 'e', label: 'Earth', kind: 'electrical', pos: [0, H / 2 - 16, -st.body - 1], dir: [0, 0, -1], role: 'gnd', imax: st.amps })
    out.push(face('box', 'Onto the back box', [0, H / 2, 0], [0, 0, -1]))
    lugs.forEach(([x, y], i) => out.push(mech(`lug-${i + 1}`, 'Fixing screw', [x, H / 2 + y, 0], [0, 0, -1], { type: 'hole', size: 3.5 }, 'lug')))
    return out
  },
  electrical: {
    devices: (p) => {
      const { gx, twoWay } = switchGeom(p)
      const ons = [bool(p, 'on', true), bool(p, 'on2', true)]
      const out: DeviceModel[] = []
      gx.forEach((_, i) => {
        const sfx = i === 0 ? '' : '-b'
        out.push({ type: 'switch', a: `com${sfx}`, b: `l1${sfx}`, closed: ons[i], ron: 0.01, roff: 1e9 })
        if (twoWay) out.push({ type: 'switch', a: `com${sfx}`, b: `l2${sfx}`, closed: !ons[i], ron: 0.01, roff: 1e9 })
      })
      return out
    },
    limits: { imax: 16, vmax: 277 },
  },
  readouts: (p) => {
    const { st, two, twoWay } = switchGeom(p)
    const style = str(p, 'style', 'uk')
    const box = style === 'uk' ? `${two ? '1-gang (both rockers on one plate)' : '1-gang'} box, 16 mm deep or more` : style === 'eu' ? '68 mm round box, 40 mm deep or more' : `${two ? '2' : 'single'}-gang device box`
    return [
      { label: 'Rating', value: st.rating },
      { label: 'Terminals', value: twoWay ? 'COM, L1, L2 per gang: COM to L1 when on, COM to L2 when off' : 'COM and L1 per gang' },
      { label: 'Fits', value: box },
      { label: 'Switches', value: 'The live only; the neutral never passes through it' },
    ]
  },
}

const TRAY_WIDTHS = ['50', '100', '150', '200', '300', '400', '500', '600']

function trayGeom(p: Params) {
  const W = parseFloat(str(p, 'width', '300')) || 300
  const H = parseFloat(str(p, 'height', '54')) || 54
  const L = num(p, 'length', 3000)
  const r = H >= 105 ? 2.5 : H >= 54 ? 2.25 : 2
  const zs: number[] = []
  for (let z = -W / 2; z <= W / 2 + 0.1; z += 50) zs.push(z)
  const sideYs = [H - r, ...(H >= 105 ? [H / 3, (2 * H) / 3] : H >= 54 ? [H / 2] : [])]
  const xs: number[] = []
  for (let x = -L / 2 + 50; x < L / 2; x += 100) xs.push(x)
  return { W, H, L, r, zs, sideYs, xs }
}

const basketTray: PartDef = {
  id: 'tray-basket',
  name: 'Cable tray, wire basket',
  category: 'mains',
  blurb: 'Welded steel mesh tray for cable runs',
  tags: ['cable tray', 'wire basket', 'basket tray', 'tray', 'cable basket', 'wire mesh tray', 'mesh tray', 'cablofil', 'containment', 'cable support', 'cable management'],
  doc: { description: 'Welded wire mesh, 50 × 100 mm, formed into an open tray. Cables lie in it and stay ventilated; it is cut and bent on site, and hangs from strut, cantilever arms or rod.' },
  price: (p) => {
    const { W, L } = trayGeom(p)
    return (L / 1000) * (5 + W * 0.035) * fin(p).k
  },
  mass: (p) => {
    const { W, H, L, r, zs, sideYs, xs } = trayGeom(p)
    const wire = (zs.length + 2 * sideYs.length) * L + xs.length * (W + 2 * H)
    return wire * Math.PI * r * r * 7.85e-3
  },
  params: [
    { key: 'width', label: 'Width', type: 'enum', default: '300', group: 'Tray', options: TRAY_WIDTHS.map((v) => ({ value: v, label: `${v} mm` })) },
    { key: 'height', label: 'Side height', type: 'enum', default: '54', group: 'Tray', options: ['30', '54', '105'].map((v) => ({ value: v, label: `${v} mm` })) },
    { key: 'length', label: 'Length', type: 'number', unit: 'mm', default: 3000, min: 500, max: 3000, step: 50, group: 'Tray' },
    finishParam(['zinc', 'hdg', 'a4'], 'zinc'),
  ],
  solids: (p) => {
    const { W, H, L, r, zs, sideYs, xs } = trayGeom(p)
    const mat = fin(p).mat
    const out: Solid[] = []
    for (const z of zs) out.push({ kind: 'cyl', mat, r, h: L, seg: 8, rot: [0, 0, 90], at: [0, r, z] })
    for (const s of [-1, 1]) for (const y of sideYs) out.push({ kind: 'cyl', mat, r, h: L, seg: 8, rot: [0, 0, 90], at: [0, y, s * (W / 2)] })
    for (const x of xs) {
      out.push({ kind: 'tube', mat, r, seg: 8, path: [[x, H - r, -W / 2], [x, r, -W / 2], [x, r, W / 2], [x, H - r, W / 2]] })
    }
    return out
  },
  ports: (p) => {
    const { W, H, L, r } = trayGeom(p)
    return [
      face('floor', 'Underside, onto the support', [0, 0, 0], DOWN),
      face('inside', 'Inside floor', [0, 2 * r, 0], UP),
      face('end-a', 'End A', [-L / 2, H / 2, 0], [-1, 0, 0]),
      face('end-b', 'End B', [L / 2, H / 2, 0], [1, 0, 0]),
      face('side-a', 'Side', [0, H / 2, W / 2], [0, 0, 1]),
      face('side-b', 'Side', [0, H / 2, -W / 2], [0, 0, -1]),
    ]
  },
  readouts: (p) => {
    const { W, H } = trayGeom(p)
    const usable = W * (H - 5) * 0.5
    return [
      { label: 'Section', value: `${W} × ${H} mm` },
      { label: 'Usable at 50% fill', value: `${Math.round(usable)} mm², about ${Math.floor(usable / 133)} × 13 mm cables (3-core 2.5 mm² SWA)` },
      { label: 'Supports', value: `Every 1.5 m; up to about ${Math.round(10 + W * 0.09)} kg/m of cable at that spacing` },
    ]
  },
}

/* ================================================================== */
/* Mounting: tubes, bars and poles                                     */
/* ================================================================== */

const DEG = Math.PI / 180

function barGeom(p: Params) {
  const W = num(p, 'width', 760)
  const D = parseFloat(str(p, 'clamp', '31.8')) || 31.8
  const riser = str(p, 'style', 'riser') === 'riser'
  const rr = D / 2
  const rg = 11.1
  const cy = rr
  const rise = riser ? 30 : 0
  const start = riser ? 215 : 200
  const reach = Math.max(20, W / 2 - start)
  const back = reach * Math.tan(9 * DEG)
  const up = reach * Math.tan(5 * DEG)
  /** The 22.2 mm sections, right hand side, mirrored for the left. */
  const half: Vec3[] = riser
    ? [[110, cy, 0], [135, cy, 0], [185, cy + rise, -2], [start, cy + rise, -4], [W / 2, cy + rise + up, -4 - back]]
    : [[110, cy, 0], [start, cy, 0], [W / 2, cy + up, -back]]
  /** A point on the grip run, `d` mm in from the bar end. */
  const inFromEnd = (d: number): Vec3 => {
    const a = half[half.length - 2]
    const b = half[half.length - 1]
    const f = Math.max(0, Math.min(1, 1 - d / Math.max(1, b[0] - a[0])))
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]
  }
  return { W, D, riser, rr, rg, cy, rise, half, inFromEnd }
}

const mirror = (v: Vec3): Vec3 => [-v[0], v[1], v[2]]

const handlebar: PartDef = {
  id: 'handlebar-bike',
  name: 'Bicycle handlebar',
  category: 'structural',
  blurb: 'Flat or riser bar, 31.8 mm clamp and 22.2 mm grips',
  tags: [
    'handlebar', 'bike handlebar', 'bicycle handlebar', 'bike', 'bicycle', 'handle bar', 'flat bar', 'riser bar', 'mtb', 'mountain bike',
    'cycle', 'bar', '31.8', '22.2',
  ],
  doc: { description: 'An aluminium bicycle bar: 31.8 mm where the stem clamps it, tapering to 22.2 mm for grips, brake levers and bar-mounted accessories, with 9° of backsweep and 5° of upsweep.' },
  price: (p) => (str(p, 'style', 'riser') === 'riser' ? 40 : 30),
  mass: (p) => num(p, 'width', 760) * 0.37 + (str(p, 'style', 'riser') === 'riser' ? 30 : 0),
  params: [
    { key: 'style', label: 'Shape', type: 'enum', default: 'riser', group: 'Bar', options: [{ value: 'flat', label: 'Flat' }, { value: 'riser', label: 'Riser, 30 mm rise' }] },
    { key: 'width', label: 'Width', type: 'number', unit: 'mm', default: 760, min: 680, max: 800, step: 10, group: 'Bar' },
    { key: 'clamp', label: 'Clamp diameter', type: 'enum', default: '31.8', group: 'Bar', options: ['25.4', '31.8', '35'].map((v) => ({ value: v, label: `${v} mm` })) },
  ],
  solids: (p) => {
    const { rr, rg, cy, half } = barGeom(p)
    return [
      { kind: 'cyl', mat: BAR_ALU, r: rr, h: 100, seg: 28, rot: [0, 0, 90], at: [0, cy, 0] },
      { kind: 'cyl', mat: BAR_ALU, r: rr, r2: rg, h: 60, seg: 24, rot: [0, 0, -90], at: [80, cy, 0] },
      { kind: 'cyl', mat: BAR_ALU, r: rr, r2: rg, h: 60, seg: 24, rot: [0, 0, 90], at: [-80, cy, 0] },
      { kind: 'tube', mat: BAR_ALU, r: rg, seg: 20, path: half },
      { kind: 'tube', mat: BAR_ALU, r: rg, seg: 20, path: half.map(mirror) },
    ]
  },
  ports: (p) => {
    const { D, rr, cy, half, inFromEnd } = barGeom(p)
    const end = half[half.length - 1]
    const lever = inFromEnd(150)
    return [
      mech('stem', `${D} mm stem clamp`, [0, cy, 0], [0, 0, -1], { type: 'stud', size: D }),
      mech('bar-l', `${D} mm, beside the stem`, [-38, cy + rr, 0], UP, { type: 'stud', size: D }, 'bar-centre'),
      mech('bar-r', `${D} mm, beside the stem`, [38, cy + rr, 0], UP, { type: 'stud', size: D }, 'bar-centre'),
      mech('lever-l', '22.2 mm, lever and accessories', mirror([lever[0], lever[1] + 11.1, lever[2]]), UP, { type: 'stud', size: 22.2 }),
      mech('lever-r', '22.2 mm, lever and accessories', [lever[0], lever[1] + 11.1, lever[2]], UP, { type: 'stud', size: 22.2 }),
      mech('grip-l', 'Left grip', mirror(end), [-1, 0, 0], { type: 'stud', size: 22.2 }),
      mech('grip-r', 'Right grip', end, [1, 0, 0], { type: 'stud', size: 22.2 }),
    ]
  },
  readouts: (p) => {
    const { W, D, riser } = barGeom(p)
    return [
      { label: 'Width', value: `${W} mm end to end` },
      { label: 'Clamp', value: `${D} mm over the centre 100 mm` },
      { label: 'Grips', value: '22.2 mm' },
      { label: 'Shape', value: `${riser ? '30 mm rise, ' : 'Flat, '}9° back, 5° up` },
      { label: 'Room for accessories', value: `about ${Math.round(W / 2 - 260)} mm of 22.2 mm bar each side between the taper and the lever, 25 mm of ${D} mm beside the stem` },
    ]
  },
}

function barClampGeom(p: Params) {
  const bar = num(p, 'bar', 31.8)
  const ri = bar / 2
  const ro = ri + 4
  const cy = ro
  const top = cy + ro + 8
  return { bar, ri, ro, cy, top, mount: str(p, 'mount', 'quarter-20') }
}

const barClamp: PartDef = {
  id: 'clamp-handlebar',
  name: 'Handlebar clamp mount',
  category: 'fastener',
  blurb: 'Bar clamp for 22.2 to 31.8 mm tube with a 1/4-20 or M5 face',
  tags: [
    'handlebar clamp', 'bar mount', 'handlebar mount', 'tube clamp', 'bar clamp', 'clamp', 'handlebar', 'bike mount', 'camera clamp',
    'light mount', 'rod clamp', '1/4-20', 'quarter 20', 'm5', 'bike', 'bicycle', '22.2', '31.8',
  ],
  doc: { description: 'A hinged aluminium clamp that closes round a bar or tube with one screw and gives a flat face on top with a 1/4"-20 thread, a 1/4"-20 stud or two M5 holes. Rubber shims take it down from 31.8 to 22.2 mm.' },
  price: (p) => (str(p, 'mount', 'quarter-20') === 'stud' ? 15 : 14),
  params: [
    { key: 'bar', label: 'Bar diameter', type: 'number', unit: 'mm', default: 31.8, min: 22.2, max: 31.8, step: 0.1, group: 'Clamp' },
    {
      key: 'mount', label: 'Top face', type: 'enum', default: 'quarter-20', group: 'Clamp',
      options: [{ value: 'quarter-20', label: '1/4"-20 thread' }, { value: 'stud', label: '1/4"-20 stud' }, { value: 'm5', label: 'Two M5, 16 mm apart' }],
    },
  ],
  solids: (p) => {
    const { ri, ro, cy, top, mount } = barClampGeom(p)
    const out: Solid[] = [
      ringX(ro, ri, 20, cy, BAR_ALU, 0, 36),
      { kind: 'box', mat: BAR_ALU, size: [20, 9, 24], at: [0, top - 4.5, 0], bevel: 1 },
      { kind: 'box', mat: BAR_ALU, size: [20, 12, 9], at: [0, cy, ro + 3.5], bevel: 1 },
      { kind: 'cyl', mat: 'stainless-304', r: 2, h: 16, seg: 10, at: [0, cy, ro + 3.5] },
      { kind: 'cyl', mat: 'stainless-304', r: 3.5, h: 3, seg: 14, at: [0, cy + 9.5, ro + 3.5] },
      { kind: 'cyl', mat: BAR_ALU, r: 3, h: 20, seg: 12, rot: [0, 0, 90], at: [0, cy, -(ro + 1.5)] },
    ]
    if (mount === 'stud') out.push({ kind: 'cyl', mat: 'stainless-304', r: 3.175, h: 9, seg: 14, at: [0, top + 4.5, 0] })
    else if (mount === 'm5') for (const z of [-8, 8]) out.push({ kind: 'cyl', mat: DARK, r: 2.5, h: 0.4, seg: 12, at: [0, top + 0.1, z], noCollide: true })
    else out.push({ kind: 'cyl', mat: DARK, r: 3.2, h: 0.4, seg: 14, at: [0, top + 0.1, 0], noCollide: true })
    return out
  },
  ports: (p) => {
    const { bar, cy, top, mount } = barClampGeom(p)
    const out: Port[] = [mech('bar', `${bar} mm bar`, [0, cy, 0], [1, 0, 0], { type: 'hole', size: bar }), face('top', 'Mounting face', [0, top, 0], UP)]
    if (mount === 'stud') out.push(mech('mount', '1/4"-20 stud', [0, top + 9, 0], UP, { type: 'stud', size: 6.35 }))
    else if (mount === 'm5') out.push(mech('mount-a', 'M5 thread', [0, top, -8], UP, { type: 'thread', size: 5 }), mech('mount-b', 'M5 thread', [0, top, 8], UP, { type: 'thread', size: 5 }))
    else out.push(mech('mount', '1/4"-20 thread', [0, top, 0], UP, { type: 'thread', size: 6.35 }))
    return out
  },
  readouts: (p) => {
    const { bar } = barClampGeom(p)
    return [
      { label: 'Fits', value: `${bar} mm; the shims cover 22.2 to 31.8` },
      { label: 'Clamp screw', value: 'M4, 2 to 3 Nm; no more than 5 Nm on a carbon bar' },
      { label: 'Top face', value: str(p, 'mount', 'quarter-20') === 'm5' ? 'Two M5 threads' : '1/4"-20, the camera and light standard' },
    ]
  },
}

function couplerGeom2(p: Params) {
  const od = parseFloat(str(p, 'tube', '48.3')) || 48.3
  const ri = od / 2 + 0.3
  const ro = ri + 4.5
  const c1 = ro
  const c2 = 2 * ro + 6 + ro
  const swivel = str(p, 'type', 'double') === 'swivel'
  return { od, ri, ro, c1, c2, swivel }
}

const scaffoldClamp: PartDef = {
  id: 'clamp-scaffold',
  name: 'Scaffold tube clamp',
  category: 'fastener',
  blurb: 'Two-part coupler joining 48.3 mm tubes, fixed or swivel',
  tags: [
    'scaffold clamp', 'scaffold coupler', 'tube clamp', 'double coupler', 'swivel coupler', 'right angle coupler', 'coupler', 'scaffold',
    'scaffold fitting', 'tube fitting', 'tube to tube', 'two part clamp', 'cross clamp', 'clamp', '48.3',
  ],
  doc: { description: 'Two clamps on one body, each a hinged strap closed by a T-bolt, that join two tubes crossing at a right angle (double) or at any angle (swivel). Made to EN 74 for 48.3 mm tube.' },
  price: (p) => {
    const { od, swivel } = couplerGeom2(p)
    return (swivel ? 7 : 5) * (od > 50 ? 1.8 : 1)
  },
  mass: (p) => {
    const { od, swivel } = couplerGeom2(p)
    return (swivel ? 1250 : 1100) * (od > 50 ? 1.5 : 1)
  },
  params: [
    { key: 'type', label: 'Type', type: 'enum', default: 'double', group: 'Coupler', options: [{ value: 'double', label: 'Double, right angle' }, { value: 'swivel', label: 'Swivel, any angle' }] },
    { key: 'tube', label: 'Tube OD', type: 'enum', default: '48.3', group: 'Coupler', options: [{ value: '48.3', label: '48.3 mm, scaffold' }, { value: '60.3', label: '60.3 mm' }] },
  ],
  solids: (p) => {
    const { ri, ro, c1, c2, swivel } = couplerGeom2(p)
    const mat = 'steel-zinc'
    const ear = (x: number, y: number, z: number, alongZ: boolean): Solid[] => [
      { kind: 'box', mat, size: alongZ ? [12, 14, 45] : [45, 14, 12], at: [x, y, z] },
      { kind: 'cyl', mat, r: 5.5, h: 30, seg: 12, at: [x, y + 8, z] },
      { kind: 'cyl', mat, r: hexR(21), h: 11, seg: 6, at: [x, y + 12.5, z], chamfer: 0.8 },
    ]
    const upper: Solid[] = [
      { kind: 'extrude', mat, profile: annulus(ro, ri, 0, c2, 36), depth: 45 },
      ...ear(ro + 4, c2, 0, true),
    ]
    return [
      ringX(ro, ri, 45, c1, mat, 0, 36),
      ...ear(0, c1, ro + 4, false),
      swivel
        ? { kind: 'cyl', mat, r: 9, h: 10, seg: 18, at: [0, 2 * ro + 3, 0] }
        : { kind: 'box', mat, size: [36, 10, 36], at: [0, 2 * ro + 3, 0] },
      swivel ? { kind: 'group', mat, rot: [0, 30, 0], children: upper } : { kind: 'group', mat, children: upper },
    ]
  },
  ports: (p) => {
    const { od, c1, c2, swivel } = couplerGeom2(p)
    return [
      mech('tube-a', `${od} mm tube`, [0, c1, 0], [1, 0, 0], { type: 'hole', size: od }),
      mech('tube-b', `${od} mm tube`, [0, c2, 0], swivel ? [Math.sin(30 * DEG), 0, Math.cos(30 * DEG)] : [0, 0, 1], { type: 'hole', size: od }),
    ]
  },
  readouts: (p) => {
    const { od, swivel } = couplerGeom2(p)
    return [
      { label: 'Tube', value: `${od} mm OD` },
      { label: 'Safe working load', value: od > 50 ? 'Rated by the maker, about 6 kN' : swivel ? '5.25 kN slip (EN 74 / BS 1139)' : '6.25 kN slip (EN 74 / BS 1139)' },
      { label: 'Tighten', value: '21/22 mm spanner, 50 Nm' },
    ]
  },
}

function poleGeom(p: Params) {
  const D = num(p, 'pole', 76)
  const R = D / 2
  return { D, R, zc: -14 - R, band: str(p, 'fix', 'u-bolt') === 'band', ys: [40, 160] }
}

const poleMount: PartDef = {
  id: 'mount-pole',
  name: 'Pole mount bracket',
  category: 'fastener',
  blurb: 'Plate that clamps to a 50 to 115 mm pole with U-bolts or bands',
  tags: [
    'pole mount', 'pole bracket', 'pole clamp', 'mast bracket', 'mast clamp', 'post mount', 'mount', 'bracket', 'u-bolt', 'banding',
    'cctv bracket', 'antenna mount', 'sign bracket', 'lamp post', 'column',
  ],
  doc: { description: 'A galvanised plate on a V saddle that clamps to a vertical pole, giving a flat face with four holes for a camera, antenna, enclosure or sign. It is held by two U-bolts or by two stainless bands.' },
  price: (p) => (poleGeom(p).band ? 32 : 28) * (str(p, 'finish', 'hdg') === 'a4' ? 2.5 : 1),
  mass: (p) => {
    const { R, band } = poleGeom(p)
    return 1450 + (band ? 60 : 2 * (Math.PI * (R + 4) + 2 * (R + 4)) * Math.PI * 16 * 7.85e-3)
  },
  params: [
    { key: 'pole', label: 'Pole diameter', type: 'number', unit: 'mm', default: 76, min: 50, max: 115, step: 1, group: 'Mount' },
    { key: 'fix', label: 'Fixing', type: 'enum', default: 'u-bolt', group: 'Mount', options: [{ value: 'u-bolt', label: 'Two M8 U-bolts' }, { value: 'band', label: 'Two stainless bands' }] },
    finishParam(['hdg', 'a4'], 'hdg'),
  ],
  solids: (p) => {
    const { R, zc, band, ys } = poleGeom(p)
    const mat = fin(p, 'hdg').mat
    const out: Solid[] = [
      { kind: 'box', mat, size: [100, 200, 4], at: [0, 100, 2], bevel: 0.6 },
      { kind: 'box', mat, size: [50, 200, 10], at: [0, 100, -5] },
    ]
    for (const x of [-35, 35]) for (const y of [30, 170]) {
      out.push({ kind: 'cyl', mat: DARK, r: 4.5, h: 4.4, seg: 14, rot: [90, 0, 0], at: [x, y, 2], noCollide: true })
    }
    for (const y of ys) {
      out.push({ kind: 'box', mat, size: [150, 40, 4], at: [0, y, -12] })
      if (band) {
        out.push({ kind: 'cyl', mat: 'stainless-304', r: R + 0.8, h: 19, seg: 40, capped: false, at: [0, y, zc] })
        out.push({ kind: 'box', mat: 'stainless-304', size: [14, 19, 6], at: [0, y, zc - R - 3] })
        continue
      }
      const rc = R + 4
      const path: Vec3[] = [[-rc, y, -2], [-rc, y, zc]]
      for (let i = 1; i < 16; i++) {
        const a = Math.PI + (Math.PI * i) / 16
        path.push([rc * Math.cos(a), y, zc + rc * Math.sin(a)])
      }
      path.push([rc, y, zc], [rc, y, -2])
      out.push({ kind: 'tube', mat: 'steel-zinc', r: 4, seg: 10, path })
      for (const x of [-rc, rc]) out.push({ kind: 'cyl', mat: 'steel-zinc', r: hexR(13), h: 6.5, seg: 6, rot: [90, 0, 0], at: [x, y, -6.75] })
    }
    return out
  },
  ports: (p) => {
    const { D, zc } = poleGeom(p)
    const out: Port[] = [
      mech('pole', `${D} mm pole`, [0, 100, zc], UP, { type: 'hole', size: D }),
      face('face', 'Mounting plate', [0, 100, 4], [0, 0, 1]),
    ]
    let i = 0
    for (const x of [-35, 35]) for (const y of [30, 170]) out.push(mech(`hole-${++i}`, 'Plate hole, M8', [x, y, 4], [0, 0, 1], { type: 'hole', size: 9 }, 'plate'))
    return out
  },
  readouts: (p) => {
    const { D, band } = poleGeom(p)
    return [
      { label: 'Pole', value: `${D} mm; the saddle takes 50 to 115` },
      { label: 'Fixing', value: band ? 'Two 19 mm stainless bands, tensioned with a banding tool' : 'Two M8 U-bolts, 15 Nm, nuts on the front' },
      { label: 'Plate', value: '100 × 200 mm, four 9 mm holes at 70 × 140' },
    ]
  },
}

const UBOLT_PIPES: [string, string][] = [
  ['21.3', '1/2 in'], ['26.9', '3/4 in'], ['33.7', '1 in'], ['42.4', '1-1/4 in'], ['48.3', '1-1/2 in'],
  ['60.3', '2 in'], ['76.1', '2-1/2 in'], ['88.9', '3 in'], ['114.3', '4 in'],
]

function uboltGeom(p: Params) {
  const od = parseFloat(str(p, 'pipe', '48.3')) || 48.3
  const d = mOf(str(p, 'thread', 'M10'))
  const ri = od / 2 + 1
  const Rc = ri + d / 2
  const yc = od / 2 + 45
  return { od, d, ri, Rc, yc, plate: bool(p, 'plate', true) }
}

const uBolt: PartDef = {
  id: 'u-bolt',
  name: 'U-bolt',
  category: 'fastener',
  blurb: 'Bent threaded rod that clamps a pipe or pole to a support',
  tags: ['u-bolt', 'u bolt', 'ubolt', 'pipe u-bolt', 'u clamp', 'pipe clamp', 'pole clamp', 'pipe support', 'bolt', 'galvanised', 'm6', 'm8', 'm10', 'm12'],
  doc: { description: 'A rod bent round a pipe size and threaded on both legs, with a crosspiece plate and nuts. It holds a pipe or pole against a support; snug it only where the pipe has to slide.' },
  price: (p) => {
    const { od, d } = uboltGeom(p)
    return (({ 6: 1, 8: 1.6, 10: 2.4, 12: 3.5 } as Record<number, number>)[d] ?? 2.4) + od * 0.012 * fin(p).k
  },
  params: [
    { key: 'pipe', label: 'Pipe OD', type: 'enum', default: '48.3', group: 'U-bolt', options: UBOLT_PIPES.map(([v, n]) => ({ value: v, label: `${v} mm (${n})` })) },
    { key: 'thread', label: 'Thread', type: 'enum', default: 'M10', group: 'U-bolt', options: ['M6', 'M8', 'M10', 'M12'].map((v) => ({ value: v, label: v })) },
    { key: 'plate', label: 'Crosspiece plate', type: 'bool', default: true, group: 'U-bolt' },
    finishParam(['zinc', 'hdg', 'a4'], 'zinc'),
  ],
  solids: (p) => {
    const { d, Rc, yc, plate } = uboltGeom(p)
    const mat = fin(p).mat
    const path: Vec3[] = [[-Rc, 0, 0], [-Rc, yc, 0]]
    for (let i = 1; i < 16; i++) {
      const a = Math.PI - (Math.PI * i) / 16
      path.push([Rc * Math.cos(a), yc + Rc * Math.sin(a), 0])
    }
    path.push([Rc, yc, 0], [Rc, 0, 0])
    const out: Solid[] = [{ kind: 'tube', mat, r: d / 2, seg: 14, path }]
    if (plate) {
      out.push({ kind: 'box', mat, size: [2 * Rc + 3 * d + 10, 6, 3 * d], at: [0, 19, 0], bevel: 0.5 })
      for (const x of [-Rc, Rc]) out.push(nut(d, 16 - d * 0.8, mat, x), nut(d, 22, mat, x))
    } else {
      for (const x of [-Rc, Rc]) out.push(nut(d, 4, mat, x))
    }
    return out
  },
  ports: (p) => {
    const { od, d, Rc, yc, plate } = uboltGeom(p)
    const out: Port[] = [
      mech('pipe', `${od} mm pipe`, [0, yc, 0], [0, 0, 1], { type: 'hole', size: od }),
      mech('leg-a', `M${d} leg`, [-Rc, 0, 0], DOWN, { type: 'stud', size: d }),
      mech('leg-b', `M${d} leg`, [Rc, 0, 0], DOWN, { type: 'stud', size: d }),
    ]
    if (plate) out.push(face('plate', 'Under the plate', [0, 16, 0], DOWN))
    return out
  },
  readouts: (p) => {
    const { od, d, ri, yc } = uboltGeom(p)
    return [
      { label: 'Fits', value: `${od} mm OD pipe` },
      { label: 'Inside', value: `${Math.round(2 * ri)} mm wide, ${Math.round(yc + ri)} mm to the crown` },
      { label: 'Thread', value: `M${d}, about 45 mm on each leg` },
      { label: 'Working tension, about', value: `${((2 * (AS[d] ?? 58) * 80) / 1000).toFixed(1)} kN on both legs, grade 4.6` },
      { label: 'Nut torque, about', value: `${({ 6: 6, 8: 15, 10: 30, 12: 50 } as Record<number, number>)[d] ?? 30} Nm, or snug where the pipe must slide` },
    ]
  },
}

function pclipGeom(p: Params) {
  const D = num(p, 'dia', 20)
  const bw = parseFloat(str(p, 'band', '15')) || 15
  const t = D <= 20 ? 0.8 : 1
  const rub = 1.5
  const r1 = D / 2
  const r2 = r1 + rub
  const r3 = r2 + t
  const hole = str(p, 'hole', 'M6') === 'M5' ? 5.3 : 6.4
  const tabL = 14 + (hole > 6 ? 2 : 0)
  return { D, bw, t, rub, r1, r2, r3, hole, tabL, tabT: 2 * t + rub, hx: r3 + tabL - 7 }
}

const pClip: PartDef = {
  id: 'p-clip',
  name: 'P-clip',
  category: 'fastener',
  blurb: 'Rubber-cushioned loop clamp for a pipe, tube or cable bundle',
  tags: ['p-clip', 'p clip', 'cushioned clip', 'cushion clamp', 'loop clamp', 'rubber lined clip', 'cable clamp', 'cable clip', 'pipe clip', 'adel clamp', 'tube clamp', 'clip', 'clamp'],
  doc: { description: 'A steel band formed into a loop with an EPDM lining, closed by one screw through its doubled tab. It holds a pipe, tube or loom to a surface and keeps it from chafing or rattling.' },
  price: (p) => (0.3 + pclipGeom(p).D * 0.006) * fin(p).k,
  params: [
    { key: 'dia', label: 'Clamp diameter', type: 'number', unit: 'mm', default: 20, min: 6, max: 50, step: 1, group: 'Clip' },
    { key: 'band', label: 'Band width', type: 'enum', default: '15', group: 'Clip', options: ['12', '15', '20'].map((v) => ({ value: v, label: `${v} mm` })) },
    { key: 'hole', label: 'Fixing', type: 'enum', default: 'M6', group: 'Clip', options: [{ value: 'M5', label: 'M5 (5.3 mm hole)' }, { value: 'M6', label: 'M6 (6.4 mm hole)' }] },
    finishParam(['zinc', 'a2', 'a4'], 'zinc'),
  ],
  solids: (p) => {
    const { bw, r1, r2, r3, hole, tabL, tabT, hx } = pclipGeom(p)
    const mat = fin(p).mat
    return [
      { kind: 'extrude', mat: EPDM, profile: annulus(r2, r1, 0, r3, 32), depth: bw + 1 },
      { kind: 'extrude', mat, profile: annulus(r3, r2, 0, r3, 32), depth: bw },
      // The doubled tab leaves the loop tangentially, clear of the bore.
      { kind: 'box', mat, size: [r3 + tabL - r1 * 0.7, tabT, bw], at: [(r3 + tabL + r1 * 0.7) / 2, tabT / 2, 0], bevel: 0.3 },
      { kind: 'cyl', mat: DARK, r: hole / 2, h: tabT + 0.4, seg: 14, at: [hx, tabT / 2, 0], noCollide: true },
    ]
  },
  ports: (p) => {
    const { D, r3, hole, hx } = pclipGeom(p)
    return [
      mech('bore', `${D} mm bore`, [0, r3, 0], [0, 0, 1], { type: 'hole', size: D }),
      mech('fix', 'Fixing hole', [hx, 0, 0], DOWN, { type: 'hole', size: hole }),
    ]
  },
  readouts: (p) => {
    const { D, hole } = pclipGeom(p)
    return [
      { label: 'Holds', value: `${D} mm, about ${D - 2} to ${D + 1} mm with the lining` },
      { label: 'Fixing', value: `${hole > 6 ? 'M6' : 'M5'} screw or bolt through the tab` },
      { label: 'Lining', value: 'EPDM, -40 to 120 °C' },
    ]
  },
}

const HOSE_RANGES = ['8-12', '10-16', '12-22', '16-27', '20-32', '25-40', '30-45', '40-60', '50-70', '60-80', '70-90', '80-100', '90-110', '100-120']

const HOSE_GRADES: Record<string, { label: string; band: MatRef; body: MatRef; price: number }> = {
  w1: { label: 'W1, zinc-plated steel', band: 'steel-zinc', body: 'steel-zinc', price: 0.5 },
  w2: { label: 'W2, stainless band', band: 'stainless-304', body: 'steel-zinc', price: 0.8 },
  w4: { label: 'W4, all stainless 304', band: 'stainless-304', body: 'stainless-304', price: 1.2 },
  w5: { label: 'W5, all stainless 316', band: SS316, body: SS316, price: 1.9 },
}

function hoseGeom(p: Params) {
  const [lo, hi] = str(p, 'range', '20-32').split('-').map(Number)
  const bw = parseFloat(str(p, 'band', '9')) || 9
  const t = bw >= 12 ? 0.8 : 0.6
  const ri = (hi || 32) / 2
  const ro = ri + t
  return { lo: lo || 20, hi: hi || 32, bw, t, ri, ro, cy: ro, g: HOSE_GRADES[str(p, 'grade', 'w2')] ?? HOSE_GRADES.w2, af: bw >= 12 ? 8 : 7 }
}

const hoseClamp: PartDef = {
  id: 'clamp-hose',
  name: 'Hose clamp',
  category: 'fastener',
  blurb: 'Worm-drive band clamp for hose and duct',
  tags: ['hose clamp', 'jubilee clip', 'hose clip', 'worm drive clamp', 'worm drive clip', 'jubilee', 'band clamp', 'clamp', 'clip', 'hose', 'din 3017', 'w2', 'w4', 'stainless'],
  doc: { description: 'A perforated band closed by a captive worm screw, to DIN 3017. Each size covers a range; it seals best with the fitted hose diameter in the middle of that range.' },
  price: (p) => {
    const { hi, g } = hoseGeom(p)
    return g.price * (1 + hi / 120)
  },
  params: [
    { key: 'range', label: 'Range', type: 'enum', default: '20-32', group: 'Clamp', options: HOSE_RANGES.map((v) => ({ value: v, label: v.replace('-', ' to ') + ' mm' })) },
    { key: 'band', label: 'Band', type: 'enum', default: '9', group: 'Clamp', options: [{ value: '9', label: '9 mm' }, { value: '12', label: '12 mm, heavy' }] },
    { key: 'grade', label: 'Grade', type: 'enum', default: 'w2', group: 'Clamp', options: Object.entries(HOSE_GRADES).map(([value, v]) => ({ value, label: v.label })) },
  ],
  solids: (p) => {
    const { bw, ri, ro, cy, g, af } = hoseGeom(p)
    const sy = cy + ro + 5
    return [
      ringX(ro, ri, bw, cy, g.band, 0, 40),
      { kind: 'box', mat: g.body, size: [bw + 3, 7, 14], at: [0, cy + ro + 3, 0], bevel: 0.6 },
      { kind: 'cyl', mat: g.body, r: 2.6, h: 16, seg: 12, rot: [90, 0, 0], at: [0, sy, 0] },
      { kind: 'cyl', mat: g.body, r: hexR(af), h: 4.5, seg: 6, rot: [90, 0, 0], at: [0, sy, 9.5] },
      { kind: 'box', mat: DARK, size: [0.8, af * 0.9, 0.3], at: [0, sy, 11.85], noCollide: true },
    ]
  },
  ports: (p) => {
    const { hi, cy } = hoseGeom(p)
    return [mech('bore', `Up to ${hi} mm`, [0, cy, 0], [1, 0, 0], { type: 'hole', size: hi })]
  },
  readouts: (p) => {
    const { lo, hi, bw, g, af } = hoseGeom(p)
    return [
      { label: 'Range', value: `${lo} to ${hi} mm` },
      { label: 'Band', value: `${bw} mm, ${g.label}` },
      { label: 'Tighten', value: `about ${bw >= 12 ? 6 : 4} Nm, ${af} mm hex or a flat blade` },
      { label: 'Choose', value: 'The size whose range puts the fitted hose in the middle, not at an end' },
    ]
  },
}

const RUBBER_RANGES = ['15-19', '20-23', '25-28', '32-35', '40-43', '48-51', '53-58', '60-64', '75-80', '87-92', '108-114']

function rubberClampGeom(p: Params) {
  const [lo, hi] = str(p, 'range', '25-28').split('-').map(Number)
  const H = hi || 28
  const R = H / 2
  const t = H <= 64 ? 1.5 : 2
  const w = H <= 64 ? 20 : 25
  const r2 = R + 3.5
  const r3 = r2 + t
  return { lo: lo || 25, hi: H, R, t, w, r2, r3, cy: r3, top: 2 * r3 + 11, combi: str(p, 'boss', 'combi') === 'combi' }
}

const rubberPipeClamp: PartDef = {
  id: 'clamp-pipe-rubber',
  name: 'Rubber-lined pipe clamp',
  category: 'fastener',
  blurb: 'Two-screw pipe ring with an EPDM lining and a threaded boss',
  tags: [
    'pipe clamp', 'rubber lined pipe clamp', 'rubber lined clamp', 'pipe clip', 'pipe ring', 'pipe bracket', 'pipe support', 'two screw clamp',
    'clamp', 'epdm', 'plumbing', 'hvac', 'm8', 'm10',
  ],
  doc: { description: 'A split steel ring lined with EPDM, closed by two screws, with a threaded boss that takes a drop rod or a strut bolt. The lining stops pipe noise and vibration travelling into the structure.' },
  price: (p) => (1.6 + rubberClampGeom(p).hi * 0.03) * fin(p).k,
  params: [
    { key: 'range', label: 'Pipe OD', type: 'enum', default: '25-28', group: 'Clamp', options: RUBBER_RANGES.map((v) => ({ value: v, label: v.replace('-', ' to ') + ' mm' })) },
    { key: 'boss', label: 'Boss', type: 'enum', default: 'combi', group: 'Clamp', options: [{ value: 'm8', label: 'M8' }, { value: 'combi', label: 'M8 / M10 combination' }] },
    finishParam(['zinc', 'a2'], 'zinc'),
  ],
  solids: (p) => {
    const { R, t, w, r2, r3, cy } = rubberClampGeom(p)
    const mat = fin(p).mat
    const out: Solid[] = [
      ringX(r2, R, w + 2, cy, EPDM, 0, 36),
      ringX(r3, r2, w, cy, mat, 0, 36),
      { kind: 'cyl', mat, r: 7, h: 12, seg: 6, at: [0, cy + r3 + 5, 0] },
      { kind: 'cyl', mat: DARK, r: 4, h: 0.4, seg: 14, at: [0, cy + r3 + 11.1, 0], noCollide: true },
    ]
    for (const s of [-1, 1]) {
      out.push({ kind: 'box', mat, size: [w, 2 * t + 1, 12], at: [0, cy, s * (r3 + 5)] })
      out.push({ kind: 'cyl', mat: 'steel-zinc', r: 2.5, h: 14, seg: 10, at: [0, cy, s * (r3 + 7)] })
      out.push({ kind: 'cyl', mat: 'steel-zinc', r: 4.5, h: 3, seg: 14, at: [0, cy + 8.5, s * (r3 + 7)] })
    }
    return out
  },
  ports: (p) => {
    const { hi, cy, top, combi } = rubberClampGeom(p)
    const out: Port[] = [mech('bore', `Up to ${hi} mm pipe`, [0, cy, 0], [1, 0, 0], { type: 'hole', size: hi })]
    if (combi) {
      out.push(mech('boss', 'M10 boss', [0, top, 0], UP, { type: 'thread', size: 10 }))
      out.push(mech('boss-m8', 'M8 inside the boss', [0, top, 0], UP, { type: 'thread', size: 8 }))
    } else {
      out.push(mech('boss', 'M8 boss', [0, top, 0], UP, { type: 'thread', size: 8 }))
    }
    return out
  },
  readouts: (p) => {
    const { lo, hi, combi } = rubberClampGeom(p)
    return [
      { label: 'Range', value: `${lo} to ${hi} mm OD` },
      { label: 'Boss', value: combi ? 'M8 / M10 combination' : 'M8' },
      { label: 'Hanging load, about', value: `${hi <= 35 ? 1.0 : hi <= 64 ? 1.5 : 2.0} kN on a short drop rod` },
      { label: 'Lining', value: 'EPDM; damps pipe noise and takes up small movement' },
    ]
  },
}

registerParts([
  timberJoist, joistHanger, osbSheet, plasterboard,
  wedgeAnchor, sleeveAnchor, dropInAnchor, wallPlug, cavityAnchor,
  strutChannel, channelNut, beamClamp, strutPipeClamp, cantileverArm,
  conduit, conduitBend, conduitCoupler, junctionBox, backBox, consumerUnit, lightSwitch, basketTray,
  handlebar, barClamp, scaffoldClamp, poleMount, uBolt, pClip, hoseClamp, rubberPipeClamp,
])
