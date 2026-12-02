import type { Params, PartDef, Solid, Vec3 } from '../kernel/types'
import { registerParts } from '../kernel/registry'
import { GENERIC, dictates, effective, productOf, productOptions, productSize, productsFor } from '../products'
import { bool, num, str } from './_helpers'
import { REGION_PARAM, amps, load, mainsPorts, regionStandard, volts } from './setup'

/**
 * The things on a kitchen worktop that have a plug.
 *
 * One part, because electrically they are one thing: a heating element or a
 * compressor on a captive lead, and the only questions a layout asks of any of
 * them are how much worktop it takes, how much room it wants above and behind,
 * and what it does to the socket it shares. A kettle and an air fryer on the
 * same double socket is the kitchen's version of the heater on the extension
 * lead, and it is the reason these are here.
 *
 * Pick a kind and it takes a typical size and rating. Pick a model and it
 * takes that product's real ones.
 */

interface Kind {
  label: string
  /** Width, height, depth in mm. */
  size: Vec3
  watts: number
  price: number
  /** Kilograms. */
  mass: number
  /** Fraction of the time the element is on once it is up to temperature. */
  duty: number
  /** Free space it wants, mm: above, behind. */
  clear: [number, number]
}

const KINDS: Record<string, Kind> = {
  'air-fryer': { label: 'Air fryer', size: [270, 320, 340], watts: 1500, price: 90, mass: 4.8, duty: 0.6, clear: [130, 130] },
  kettle: { label: 'Kettle', size: [220, 250, 160], watts: 1500, price: 35, mass: 1.1, duty: 1, clear: [200, 20] },
  toaster: { label: 'Toaster', size: [280, 190, 180], watts: 900, price: 30, mass: 1.6, duty: 1, clear: [300, 50] },
  microwave: { label: 'Microwave', size: [490, 280, 380], watts: 1100, price: 110, mass: 12, duty: 1, clear: [200, 100] },
  coffee: { label: 'Coffee machine', size: [230, 320, 400], watts: 1350, price: 160, mass: 4.5, duty: 0.3, clear: [150, 30] },
  fridge: { label: 'Fridge freezer', size: [600, 1800, 650], watts: 120, price: 650, mass: 65, duty: 0.35, clear: [50, 50] },
}

const kindOf = (p: Params): Kind => KINDS[str(p, 'kind', 'air-fryer')] ?? KINDS['air-fryer']

/** The body, width by height by depth: the chosen model's, else what was typed, else typical for the kind. */
function body(p: Params): Vec3 {
  const real = productSize(p)
  if (real) return real
  const k = kindOf(p)
  return [num(p, 'width', 0) || k.size[0], num(p, 'height', 0) || k.size[1], num(p, 'depth', 0) || k.size[2]]
}

const rated = (p: Params): number => num(effective(p), 'watts', 0) || kindOf(p).watts
const drawing = (p: Params): number => (bool(p, 'on', true) ? rated(p) : 0.5)

const appliance: PartDef = {
  id: 'appliance-kitchen',
  name: 'Kitchen appliance',
  category: 'mains',
  blurb: 'Air fryer, kettle, toaster, microwave, coffee machine or fridge, at its real size and rating',
  tags: [
    'air fryer', 'airfryer', 'fryer', 'kettle', 'toaster', 'microwave', 'coffee machine', 'espresso', 'fridge', 'refrigerator', 'freezer',
    'kitchen', 'appliance', 'worktop', 'counter', 'countertop', 'ninja', 'cosori', 'philips', 'instant', 'mains', 'cooking',
  ],
  doc: {
    price: 90,
    description:
      'A countertop appliance on its own lead. Choose what it is and it takes a typical size and wattage; choose a model and it takes that product\'s real figures. The heating ones each draw most of what a socket circuit can give, so two of them on one double socket is the thing to check before planning a worktop around them.',
  },
  params: [
    REGION_PARAM,
    { key: 'kind', label: 'Appliance', type: 'enum', default: 'air-fryer', group: 'Appliance', options: Object.entries(KINDS).map(([value, k]) => ({ value, label: k.label })) },
    { key: 'model', label: 'Model', type: 'enum', default: GENERIC, group: 'Appliance', options: productOptions('appliance-kitchen'), showIf: () => productsFor('appliance-kitchen').length > 0 },
    { key: 'watts', label: 'Rating', type: 'number', unit: 'W', default: 0, min: 0, max: 3200, step: 50, group: 'Appliance', help: '0 uses the typical rating for this kind of appliance.', showIf: (p) => !dictates(p, 'watts') },
    { key: 'width', label: 'Width', type: 'number', unit: 'mm', default: 0, min: 0, max: 1200, step: 5, group: 'Size', help: '0 uses the typical size.', showIf: (p) => !productOf(p) },
    { key: 'height', label: 'Height', type: 'number', unit: 'mm', default: 0, min: 0, max: 2200, step: 5, group: 'Size', showIf: (p) => !productOf(p) },
    { key: 'depth', label: 'Depth', type: 'number', unit: 'mm', default: 0, min: 0, max: 1000, step: 5, group: 'Size', showIf: (p) => !productOf(p) },
    { key: 'tint', label: 'Colour', type: 'color', default: '#2B2D31', group: 'Appliance' },
    { key: 'on', label: 'Running', type: 'bool', default: true, group: 'Control' },
  ],
  solids: (p) => {
    const [W, H, D] = body(p)
    const kind = str(p, 'kind', 'air-fryer')
    const shell = { color: str(p, 'tint', '#2B2D31'), rough: 0.42, clearcoat: 0.3, density: 1.1 }
    const dark = { color: '#141518', rough: 0.35, clearcoat: 0.5, density: 1.2 }
    const steel = { color: '#B9BDC3', metal: 0.9, rough: 0.3, density: 2 }
    const on = bool(p, 'on', true)
    const lit = on
      ? { color: '#1B2A22', rough: 0.3, density: 1.2, emissive: '#5BFFB0', emissiveIntensity: 1 }
      : { color: '#1A1C1E', rough: 0.4, density: 1.2 }
    const out: Solid[] = []
    if (kind === 'kettle') {
      const r = Math.min(W, D) / 2
      out.push({ kind: 'cyl', mat: dark, r: r * 0.95, h: H * 0.08, seg: 32, at: [0, H * 0.04, 0] })
      out.push({ kind: 'cyl', mat: steel, r: r * 0.92, r2: r * 0.74, h: H * 0.82, seg: 32, at: [0, H * 0.08 + H * 0.41, 0] })
      out.push({ kind: 'cyl', mat: dark, r: r * 0.74, r2: r * 0.6, h: H * 0.1, seg: 32, at: [0, H * 0.95, 0] })
      out.push({ kind: 'box', mat: dark, size: [W * 0.12, H * 0.6, D * 0.14], at: [r + W * 0.04, H * 0.52, 0], bevel: 4 })
      out.push({ kind: 'box', mat: steel, size: [W * 0.14, H * 0.07, D * 0.2], at: [-r * 0.78, H * 0.86, 0], rot: [0, 0, 24] })
    } else if (kind === 'fridge') {
      out.push({ kind: 'box', mat: shell, size: [W, H, D - 30], at: [0, H / 2, -15], bevel: 4 })
      out.push({ kind: 'box', mat: shell, size: [W - 4, H * 0.62 - 4, 30], at: [0, H * 0.38 + H * 0.31, D / 2 - 15], bevel: 3 })
      out.push({ kind: 'box', mat: shell, size: [W - 4, H * 0.38 - 6, 30], at: [0, H * 0.19, D / 2 - 15], bevel: 3 })
      out.push({ kind: 'box', mat: steel, size: [14, H * 0.3, 18], at: [-W / 2 + 40, H * 0.58, D / 2 + 8], bevel: 3 })
      out.push({ kind: 'box', mat: steel, size: [14, H * 0.18, 18], at: [-W / 2 + 40, H * 0.26, D / 2 + 8], bevel: 3 })
    } else if (kind === 'microwave') {
      out.push({ kind: 'box', mat: shell, size: [W, H - 12, D], at: [0, 12 + (H - 12) / 2, 0], bevel: 6 })
      out.push({ kind: 'box', mat: dark, size: [W * 0.66, H * 0.72, 4], at: [-W * 0.13, 12 + (H - 12) / 2, D / 2 + 1], noCollide: true })
      out.push({ kind: 'box', mat: lit, size: [W * 0.16, H * 0.14, 3], at: [W * 0.38, H * 0.74, D / 2 + 1], noCollide: true })
      out.push({ kind: 'cyl', mat: steel, r: W * 0.045, h: 10, seg: 20, at: [W * 0.38, H * 0.36, D / 2 + 4], rot: [90, 0, 0] })
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push({ kind: 'cyl', mat: dark, r: 10, h: 12, seg: 12, at: [sx * (W / 2 - 30), 6, sz * (D / 2 - 30)] })
    } else if (kind === 'toaster') {
      out.push({ kind: 'box', mat: shell, size: [W, H, D], at: [0, H / 2, 0], bevel: Math.min(24, D * 0.2) })
      for (const sz of [-1, 1]) out.push({ kind: 'box', mat: dark, size: [W * 0.62, 3, D * 0.16], at: [0, H + 0.6, sz * D * 0.2], noCollide: true })
      out.push({ kind: 'box', mat: dark, size: [10, 22, 26], at: [W / 2 + 4, H * 0.62, 0], bevel: 3 })
    } else if (kind === 'coffee') {
      out.push({ kind: 'box', mat: shell, size: [W, H, D * 0.5], at: [0, H / 2, -D * 0.25], bevel: 8 })
      out.push({ kind: 'box', mat: shell, size: [W, H * 0.3, D * 0.5], at: [0, H * 0.85, D * 0.25], bevel: 8 })
      out.push({ kind: 'box', mat: steel, size: [W * 0.9, H * 0.07, D * 0.48], at: [0, H * 0.035, D * 0.25], bevel: 2 })
      out.push({ kind: 'cyl', mat: steel, r: W * 0.12, h: H * 0.08, seg: 20, at: [0, H * 0.66, D * 0.25] })
      out.push({ kind: 'box', mat: lit, size: [W * 0.5, H * 0.08, 3], at: [0, H * 0.86, D * 0.5 + 1], noCollide: true })
    } else {
      // Air fryer: a rounded tower, a drawer with a handle, a panel on the slope above it.
      const r = Math.min(W, D) * 0.22
      out.push({ kind: 'box', mat: shell, size: [W, H, D], at: [0, H / 2, 0], bevel: r })
      out.push({ kind: 'box', mat: dark, size: [W * 0.8, H * 0.46, 6], at: [0, H * 0.3, D / 2 + 1], bevel: 2, noCollide: true })
      out.push({ kind: 'box', mat: shell, size: [W * 0.22, H * 0.09, D * 0.2], at: [0, H * 0.34, D / 2 + D * 0.1], bevel: 6 })
      out.push({ kind: 'box', mat: lit, size: [W * 0.5, H * 0.13, 3], at: [0, H * 0.76, D / 2 - 2], rot: [-18, 0, 0], noCollide: true })
      out.push({ kind: 'box', mat: dark, size: [W * 0.6, H * 0.3, 3], at: [0, H * 0.6, -D / 2 - 1], noCollide: true })
    }
    return out
  },
  ports: (p) => {
    const [W, , D] = body(p)
    return [
      // A captive lead with the wall plug the region uses: it goes straight into a socket.
      ...mainsPorts([W / 2 - 30, 30, -D / 2 - 8], [0, 0, -1], '', [12, 0, 0], regionStandard(p), 'plug'),
      { id: 'base', label: 'Underside', kind: 'mechanical', pos: [0, 0, 0], dir: [0, -1, 0], mate: { type: 'face' } },
    ]
  },
  electrical: load((p) => drawing(p)),
  mass: (p) => (productOf(p)?.mass ?? kindOf(p).mass) * 1000,
  price: (p) => productOf(p)?.price ?? kindOf(p).price,
  readouts: (p) => {
    const k = kindOf(p)
    const prod = productOf(p)
    const [W, H, D] = body(p)
    const w = rated(p)
    const limit = volts(p) > 200 ? 13 : 15
    return [
      ...(prod ? [{ label: 'Model', value: `${prod.make} ${prod.model}` }] : []),
      { label: 'Size', value: `${W} × ${H} × ${D} mm` },
      { label: 'Rated', value: `${w} W, ${amps(p, w)}` },
      { label: `Of a ${limit} A socket`, value: `${(((w / volts(p)) / limit) * 100).toFixed(0)} % by itself` },
      { label: 'Room it wants', value: `${k.clear[0]} mm above, ${k.clear[1]} mm behind` },
      ...(k.duty < 1 ? [{ label: 'Averages', value: `about ${Math.round(w * k.duty)} W once up to temperature` }] : []),
    ]
  },
}

registerParts([appliance])
