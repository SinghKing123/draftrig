import type { Doc } from '@/state/doc'
import type { Vec3 } from '@/parts/kernel/types'
import { defaultParams, requirePart } from '@/parts/kernel/registry'
import { Builder } from './builds'

/**
 * Two small setups made of real products and the leads that feed them.
 *
 * Both are the same question in different rooms: here are the things, here is
 * the socket, does it carry them. The kitchen one does not, on purpose.
 */

const LINES: [string, string][] = [['l', '#8B5A2B'], ['n', '#3B6FD4'], ['e', '#3DAA5C']]

/** A captive lead straight into one face of a socket: 14 AWG, as a heating appliance has. */
function plug(b: Builder, dev: string, socket: string, face: 'a' | 'b'): void {
  for (const [line, color] of LINES) b.wire([dev, line], [socket, `${face}${line}`], color, 2.08)
}

/** A power cord between an appliance inlet and one face of a socket. */
function cord(b: Builder, dev: string, socket: string, face: 'a' | 'b', wall: string, name: string, rear: number): void {
  const at = (id: string): Vec3 => b.doc.instances[id].pos
  const a = at(dev)
  const c = at(socket)
  const mid: Vec3 = [(a[0] + c[0]) / 2, 20, Math.min(a[2], c[2]) - 60]
  const id = b.add('cable-power-cord', mid, { plug: wall, end: 'iec-c14', length: 1500 }, [0, 0, 0], name)
  for (const [line, color] of LINES) {
    /* Up behind the desk, as it has to be: the top is in the way of anything more direct. */
    b.wireVia([id, `b_${line}`], [dev, line], [[a[0], 60, rear], [a[0], a[1] + 60, rear]], color, 0.75)
    b.wire([id, `a_${line}`], [socket, `${face}${line}`], color, 0.75)
  }
}

/** The first port of a part whose id starts a given way, for parts that number them. */
function port(defId: string, starts: string): string | null {
  const def = requirePart(defId)
  return def.ports(defaultParams(def)).find((p) => p.id.startsWith(starts))?.id ?? null
}

/* ------------------------------------------------------------------ */

/**
 * A run of worktop with four appliances and one double socket too few.
 *
 * The air fryer and the kettle share a socket. Each is fine alone; together
 * they ask a 15 A outlet for 25 A, which is the breaker tripping every time
 * someone makes tea while dinner is on.
 */
export function kitchenCounter(): Doc {
  const b = new Builder('Kitchen counter')
  const W = 1800
  const D = 620
  const TOP = 900
  const T = 38

  // The carcass: two ends, a back, three doors, and the worktop over them.
  b.add('panel-sheet', [0, TOP - T, 0], { material: 'oak', width: W, depth: D, thickness: T, corner: 4 }, [0, 0, 0], 'Worktop')
  for (const s of [-1, 1]) {
    b.add('panel-sheet', [s * (W / 2 - 29), (TOP - T) / 2, -10], { material: 'mdf', width: TOP - T, depth: D - 60, thickness: 18 }, [0, 0, 90], s < 0 ? 'End panel, left' : 'End panel, right')
  }
  b.add('panel-sheet', [0, (TOP - T) / 2, -D / 2 + 29], { material: 'mdf', width: W - 76, depth: TOP - T, thickness: 18 }, [90, 0, 0], 'Back panel')
  for (let i = 0; i < 3; i++) {
    b.add('panel-sheet', [(i - 1) * 582, 100 + (TOP - T - 110) / 2, D / 2 - 40], { material: 'mdf', width: 576, depth: TOP - T - 110, thickness: 18, corner: 2 }, [90, 0, 0], `Door ${i + 1}`)
  }
  // The wall behind, tiled to socket height.
  b.add('panel-sheet', [0, TOP + 300, -D / 2 - 6], { material: 'abs-black', width: W, depth: 600, thickness: 10 }, [90, 0, 0], 'Splashback')

  const left = b.add('outlet-mains', [-380, TOP + 190, -D / 2 + 1], { region: 'us', ways: '2', switched: false }, [0, 0, 0], 'Socket, left')
  const right = b.add('outlet-mains', [420, TOP + 190, -D / 2 + 1], { region: 'us', ways: '2', switched: false }, [0, 0, 0], 'Socket, right')

  const fryer = b.add('appliance-kitchen', [-600, TOP, -40], { region: 'us', kind: 'air-fryer', model: 'cosori-pro-le-5qt', watts: 1500, on: true }, [0, 0, 0], 'Air fryer')
  const kettle = b.add('appliance-kitchen', [-230, TOP, -60], { region: 'us', kind: 'kettle', tint: '#D9DBDE', on: true }, [0, 0, 0], 'Kettle')
  const toaster = b.add('appliance-kitchen', [170, TOP, -70], { region: 'us', kind: 'toaster', tint: '#C9302C', on: false }, [0, 0, 0], 'Toaster')
  const micro = b.add('appliance-kitchen', [606, TOP, -60], { region: 'us', kind: 'microwave', tint: '#B9BDC3', on: true }, [0, 0, 0], 'Microwave')

  plug(b, fryer, left, 'a')
  plug(b, kettle, left, 'b')
  plug(b, toaster, right, 'a')
  plug(b, micro, right, 'b')
  return b.doc
}

/* ------------------------------------------------------------------ */

/** An Xbox Series X and a monitor on a desk, each on its own cord to one double socket. */
export function consoleDesk(): Doc {
  const b = new Builder('Xbox desk')
  const DH = 740
  const DD = 700

  b.add('desk', [0, 0, 0], { width: 1400, depth: DD, height: DH, top: 'oak', frame: 'sit-stand' }, [0, 0, 0], 'Desk')
  const wall = b.add('outlet-mains', [450, 320, -DD / 2 - 40], { region: 'us', ways: '2', switched: false }, [0, 0, 0], 'Wall socket')
  const mon = b.add('monitor-desk', [-80, DH, -DD / 2 + 190], { diagonal: '27', hz: '144', stand: true }, [0, 0, 0], 'Monitor')
  // 150 mm clear of the wall behind it: the console breathes out of its top and in at the back.
  const xbox = b.add('console-game', [500, DH, -DD / 2 + 230], { region: 'us', model: 'microsoft-xbox-series-x', peak: 315, style: 'tower', on: true, load: 70 }, [0, 0, 0], 'Xbox Series X')
  b.add('gamepad', [-60, DH, 180], {}, [0, 12, 0], 'Controller')
  b.add('headset', [-420, DH, 120], {}, [0, -20, 0], 'Headset')

  cord(b, xbox, wall, 'a', 'nema5-15', 'Xbox cord', -DD / 2 - 70)
  cord(b, mon, wall, 'b', 'nema5-15', 'Monitor cord', -DD / 2 - 70)
  const out = port('console-game', 'hdmi')
  const into = port('monitor-desk', 'hdmi')
  if (out && into) b.wire([xbox, out], [mon, into], '#1C1F24', 0.2)
  return b.doc
}
