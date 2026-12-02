import type { Doc } from '@/state/doc'
import type { Params, Vec3 } from '@/parts/kernel/types'
import { defaultParams, requirePart } from '@/parts/kernel/registry'
import { Builder } from './builds'

/**
 * A hidden sound pod for a build-your-own astromech toy.
 *
 * A plate sticks to the underside of the droid's body. A printed tray holding
 * an ESP32, an I2S amplifier, a down-firing speaker and one lithium cell snaps
 * to it on four magnets, so nothing on the droid is cut or drilled and the pod
 * pulls off to charge. It is drawn twice over: the plate where it lives, under
 * the droid, and the tray on the bench beside it with the top open, because a
 * thing designed to be hidden cannot be looked at where it goes.
 *
 * Written as a list rather than as calls, so the same design can be loaded as
 * a starter or placed one part at a time through the assistant's tools.
 */

/** The pod, outside. The droid's measured body is 130 mm across. */
const POD = { width: 116, depth: 74, height: 32, wall: 2, corner: 16 }
/** Where the open tray sits on the bench. */
const X = 70
const FLOOR = POD.wall

export interface PodPart {
  key: string
  partId: string
  label: string
  pos: Vec3
  rot?: Vec3
  params?: Params
}

export const POD_PARTS: PodPart[] = [
  { key: 'droid', partId: 'toy-astromech', label: 'R4 droid', pos: [-150, 0, 0], params: { dome: 'r4', height: 265, body: 130, gap: 46, shell: '#C9CCD1' } },
  { key: 'plate', partId: 'printed-enclosure', label: 'Mount plate', pos: [-150, 44, -14], params: { ...POD, piece: 'plate', magnets: 8, tint: '#8E949C' } },
  { key: 'tray', partId: 'printed-enclosure', label: 'Sound pod', pos: [X, 0, 0], params: { ...POD, piece: 'tray', grille: 38, grilleX: -34, magnets: 8, tint: '#8E949C' } },
  { key: 'spk', partId: 'speaker-cone', label: 'Speaker', pos: [X - 34, FLOOR + 14.4, 0], rot: [180, 0, 0], params: { diameter: 40, impedance: '4', power: 3 } },
  { key: 'cell', partId: 'battery-lipo-cell', label: 'LiPo cell', pos: [X + 12, FLOOR, -15], rot: [0, 180, 0], params: { capacity: '1000', charge: 85 } },
  { key: 'esp', partId: 'esp-board', label: 'ESP32', pos: [X + 12, FLOOR + 6.5, -15], rot: [0, 90, 0], params: { board: 'doit-30', power: 'vin' } },
  { key: 'chg', partId: 'charger-tp4056', label: 'USB-C charger', pos: [X + 24, FLOOR, 25], params: { current: 0.5, protection: true, connector: 'usb-c' } },
  { key: 'amp', partId: 'amp-i2s-max98357', label: 'I2S amp', pos: [X - 2, FLOOR, 23], rot: [0, 180, 0], params: { volume: 60, playing: true } },
  { key: 'boost', partId: 'boost-converter', label: '5 V boost', pos: [X + 12, FLOOR + 17, -15], params: { vout: 5, imax: 1, efficiency: 90 } },
  { key: 'sd', partId: 'sd-card-module', label: 'microSD', pos: [X - 34, FLOOR + 17.5, 0], params: { size: 'micro', inserted: true, capacity: '8' } },
  { key: 'sw', partId: 'switch-slide', label: 'Power switch', pos: [X + 49, FLOOR + 4, 2], rot: [0, 90, 0], params: { position: 'a' } },
]

const RED = '#E34B4B'
const BLK = '#1C1F24'
const ORG = '#E3A64B'
const YEL = '#E3D14B'
const GRN = '#3DD68C'
const BLU = '#4B8BE3'
const WHT = '#D8DADD'

/** `esp:gnd` is resolved to whichever ground pin the chosen board has. */
export const POD_WIRES: [string, string, string][] = [
  // Cell to charger, charger through the switch to the boost.
  ['cell:p', 'chg:bp', RED],
  ['cell:n', 'chg:bn', BLK],
  ['chg:outp', 'sw:com', RED],
  ['sw:p1', 'boost:inp', RED],
  ['chg:outn', 'boost:inn', BLK],
  // 5 V to everything.
  ['boost:outp', 'esp:vin', RED],
  ['boost:outn', 'esp:gnd', BLK],
  ['boost:outp', 'amp:vin', RED],
  ['boost:outn', 'amp:gnd', BLK],
  ['boost:outp', 'sd:vcc', RED],
  ['boost:outn', 'sd:gnd', BLK],
  // Sound, digitally: three wires.
  ['esp:io26', 'amp:bclk', YEL],
  ['esp:io25', 'amp:lrc', ORG],
  ['esp:io22', 'amp:din', GRN],
  // The card with the sounds on it.
  ['esp:io18', 'sd:sck', YEL],
  ['esp:io19', 'sd:miso', BLU],
  ['esp:io23', 'sd:mosi', GRN],
  ['esp:io5', 'sd:cs', WHT],
  // Amp to speaker. Bridge-tied: neither of these is ground.
  ['amp:outp', 'spk:p', RED],
  ['amp:outn', 'spk:n', BLK],
]

/** Turn `esp:gnd` into a real port id for the part as it is configured. */
export function podPort(key: string, port: string): string {
  if (key !== 'esp' || port !== 'gnd') return port
  const part = POD_PARTS.find((x) => x.key === 'esp')!
  const def = requirePart(part.partId)
  const ports = def.ports({ ...defaultParams(def), ...part.params })
  return ports.find((x) => x.role === 'gnd')?.id ?? 'gnd'
}

export function droidSoundPod(): Doc {
  const b = new Builder('Hidden sound pod for an R4 droid')
  const ids: Record<string, string> = {}
  for (const part of POD_PARTS) ids[part.key] = b.add(part.partId, part.pos, part.params, part.rot, part.label)
  for (const [from, to, color] of POD_WIRES) {
    const [fk, fp] = from.split(':')
    const [tk, tp] = to.split(':')
    b.wire([ids[fk], podPort(fk, fp)], [ids[tk], podPort(tk, tp)], color)
  }
  return b.doc
}
