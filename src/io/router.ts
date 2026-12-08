import type { Doc } from '@/state/doc'
import type { Params, Vec3 } from '@/parts/kernel/types'
import { AXIS_HEIGHT, CUTTER, GRIP, SPINDLE_BACK, axisAt } from '@/parts/catalog/cnc'
import { BLACK, Builder, ORANGE, RED, YELLOW } from './builds'
import { angles, axes, inside, nest, rotation, times, type Frame, type Mat } from './frame'

/**
 * A CNC router that takes a 1200 × 900 sheet.
 *
 * Built from the floor up: a welded-looking bench of 40 mm extrusion, two long
 * axes on top of it, a gantry standing on their carriages, and the Z hanging
 * off the gantry's. Every height below comes from the one before it, so the
 * cutter ends up in the surface of the sheet because the sums say so.
 */

const LIFT = 40
const BAR = { size: '4040', finish: 'alu-anod-black' }

/** Between the middles of the two long axes, and along them. */
const SPAN = 1240
const LONG = 1500
/** The top of the bench. */
const BENCH = 720
const SHEET = 18

export function router(): Doc {
  const b = new Builder('CNC router')
  const room: Frame = { at: [0, 0, 0], turn: rotation([0, 0, 0]) }
  const put = (f: Frame, defId: string, at: Vec3, params: Params = {}, rot: Vec3 | Mat = [0, 0, 0], name?: string): string =>
    b.add(defId, inside(f, at), params, angles(times(f.turn, Array.isArray(rot[0]) ? (rot as Mat) : rotation(rot as Vec3))), name)
  const run = (a: [string, string], c: [string, string], via: Vec3[], color: string, gauge: number): void => b.wireVia(a, c, via, color, gauge)

  /* ---- the bench ---- */
  const half = SPAN / 2
  for (const s of [-1, 1]) {
    put(room, 'extrusion-tslot', [s * half, BENCH - 40, 0], { ...BAR, length: LONG }, [0, 90, 0], 'Side beam')
    put(room, 'extrusion-tslot', [s * half, 200, 0], { ...BAR, length: LONG - 160 }, [0, 90, 0], 'Lower rail')
    for (const z of [-1, 1]) {
      put(room, 'extrusion-tslot', [s * half + 20, LIFT + (BENCH - 40 - LIFT) / 2, z * (LONG / 2 - 60)], { ...BAR, length: BENCH - 40 - LIFT }, [0, 0, 90], 'Leg')
      put(room, 'foot-levelling', [s * half, 0, z * (LONG / 2 - 60)], { height: LIFT }, [0, 0, 0], 'Levelling foot')
    }
  }
  for (const z of [-690, -230, 230, 690]) put(room, 'extrusion-tslot', [0, BENCH - 40, z], { ...BAR, length: SPAN - 40 }, [0, 0, 0], 'Cross member')
  for (const z of [-690, 690]) put(room, 'extrusion-tslot', [0, 240, z], { ...BAR, length: SPAN - 40 }, [0, 0, 0], 'Lower cross member')
  put(room, 'panel-sheet', [0, BENCH, 0], { material: 'mdf', width: 1020, depth: 1440, thickness: 25 }, [0, 0, 0], 'Spoilboard')
  const face = BENCH + 25 + SHEET
  put(room, 'panel-sheet', [0, BENCH + 25, 120], { material: 'plywood', width: 900, depth: 1150, thickness: SHEET }, [0, 0, 0], 'Birch ply, 18 mm')

  /* ---- the long axes: motors at the back ---- */
  const DOWN = 64
  const along = axes([0, 0, -1], [0, 1, 0], [1, 0, 0])
  const ys = [-1, 1].map((s) => put(room, 'axis-ballscrew', [s * half, BENCH, 0], { length: LONG - 60, carriage: 100 - DOWN, motor: '750' }, along, s < 0 ? 'Y axis, left' : 'Y axis, right'))
  /** Where the gantry stands, along the bench. */
  const gz = -axisAt(LONG - 60, 100 - DOWN)
  const deck = BENCH + AXIS_HEIGHT

  /* ---- the gantry: two plates on the carriages, and the X axis across their fronts ---- */
  /* The Z has to clear the sheet, and everything that holds it up follows from that. */
  const Z = 420
  const zMid = face + 28 + Z / 2
  const xHigh = zMid
  const TALL = xHigh + 95 - deck
  for (const s of [-1, 1]) {
    put(room, 'panel-sheet', [s * half + 8 * s * -1, deck + TALL / 2, gz], { material: 'alu-5052', width: TALL, depth: 180, thickness: 16, corner: 10 }, [0, 0, 90 * s], 'Gantry plate')
  }
  const front = gz + 90
  const ACROSS = 58
  const xs = put(room, 'axis-ballscrew', [0, xHigh, front], { length: SPAN + 60, carriage: ACROSS, motor: '750' }, axes([1, 0, 0], [0, 0, 1], [0, -1, 0]), 'X axis')
  const cx = axisAt(SPAN + 60, ACROSS)
  for (const y of [xHigh - 60, xHigh + 30]) put(room, 'extrusion-tslot', [0, y, gz], { ...BAR, length: SPAN - 48 }, [0, 0, 0], 'Gantry beam')

  /* ---- Z, standing on the X carriage, and the spindle on its ---- */
  const zBase = front + AXIS_HEIGHT
  const zFace = zBase + AXIS_HEIGHT
  /** The cutter touches the top of the sheet. */
  const nose = face + CUTTER
  const grip = nose + GRIP
  const travel = Z - 190 - 70
  const depth = Math.round(((grip - zMid + travel / 2) / travel) * 100)
  if (depth < 0 || depth > 100) throw new Error(`the Z would have to be at ${depth} %`)
  const zs = put(room, 'axis-ballscrew', [cx, zMid, zBase], { length: Z, carriage: depth, motor: '400' }, axes([0, 1, 0], [0, 0, 1], [1, 0, 0]), 'Z axis')
  const tool = put(room, 'spindle-cnc', [cx, nose, zFace + SPINDLE_BACK], { power: '2200' }, [0, 0, 0], 'Spindle, 2.2 kW')

  /* ---- what feeds it ---- */
  put(room, 'chain-cable', [half + 130, BENCH - 40, 0], { length: 1300, at: 50 + Math.round((gz / 1300) * 100), width: 50 }, [0, -90, 0], 'Y cable chain')
  put(room, 'extrusion-tslot', [half + 120, BENCH - 80, 0], { ...BAR, length: 1340 }, [0, 90, 0], 'Chain tray')
  for (const z of [-600, 600]) put(room, 'extrusion-tslot', [half + 60, BENCH - 80, z], { ...BAR, length: 80 }, [0, 0, 0], 'Tray bracket')

  /* ---- the drives, on a panel beside it ---- */
  const cab: Frame = nest(room, [half + 780, 0, -420], [0, 28, 0])
  put(cab, 'panel-sheet', [0, 560, 0], { material: 'steel-zinc', width: 780, depth: 700, thickness: 4, corner: 6 }, [90, 0, 0], 'Drive panel')
  for (const s of [-1, 1]) {
    put(cab, 'extrusion-tslot', [s * 330 + 20, LIFT + 465, -24], { ...BAR, length: 850 }, [0, 0, 90], 'Panel post')
    put(cab, 'extrusion-tslot', [s * 330, LIFT, -24], { ...BAR, length: 420 }, [0, 90, 0], 'Panel foot')
    for (const z of [-180, 180]) put(cab, 'foot-levelling', [s * 330, 0, -24 + z], { height: LIFT }, [0, 0, 0], 'Levelling foot')
  }
  const on = 4
  const supply = put(cab, 'outlet-mains', [-300, 810, on], { region: 'uk', ways: '2', switched: false }, [0, 0, 0], 'Supply, 230 V')
  const breaker = put(cab, 'breaker-mcb', [-180, 810, on], { rating: '20', curve: 'C' }, [0, 0, 0], 'Breaker, 20 A')
  const psu = put(cab, 'psu-din-24v', [-90, 810, on], {}, [0, 0, 0], '24 V supply')
  const brain = put(cab, 'controller-motion', [190, 760, on], {}, [0, 0, 0], 'Motion controller')
  const axesOf = [ys[0], ys[1], xs, zs]
  const drives = axesOf.map((_, i) => put(cab, 'drive-servo', [-300 + i * 100, 420, on], { watts: i === 3 ? '400' : '750', load: 25 }, [0, 0, 0], `Drive, ${['Y left', 'Y right', 'X', 'Z'][i]}`))
  const vfd = put(cab, 'inverter-spindle', [210, 420, on], { load: 35 }, [0, 0, 0], 'Spindle inverter')
  put(cab, 'extrusion-tslot', [470 + 20, 420, 120], { ...BAR, length: 840 }, [0, 0, 90], 'Stop post')
  const stop = put(cab, 'button-estop', [470, 840, 120], {}, [0, 0, 0], 'Emergency stop')

  /* ---- mains ---- */
  const MAINS: [string, string][] = [['l', '#8B5A2B'], ['n', '#3B6FD4'], ['e', '#3DAA5C']]
  b.wire([supply, 'al'], [breaker, 'l'], MAINS[0][1], 2.5)
  MAINS.forEach(([line, color], k) => {
    const from: [string, string] = line === 'l' ? [breaker, 'out'] : [supply, `a${line}`]
    run(from, [drives[0], line], [inside(cab, [-300, 670 - k * 12, 185])], color, 2.5)
    for (let i = 1; i < 4; i++) run([drives[i - 1], line], [drives[i], line], [inside(cab, [-300 + i * 100 - 50, 545 + k * 8, 180])], color, 1.5)
    run([drives[3], line], [vfd, line], [inside(cab, [85, 520 - k * 8, 190]), inside(cab, [140, 400 - k * 6, 190])], color, 1.5)
    b.wire([drives[0], line], [psu, line], color, 0.75)
  })

  /* ---- control ---- */
  b.wire([psu, 'p'], [brain, 'v24'], RED, 0.5)
  b.wire([psu, 'm'], [brain, 'gnd'], BLACK, 0.5)
  drives.forEach((d, i) => {
    const x = -300 + i * 100
    run([brain, `s${i + 1}`], [d, 'step'], [inside(cab, [x, 650, 170])], YELLOW, 0.2)
    run([brain, `d${i + 1}`], [d, 'dir'], [inside(cab, [x + 8, 640, 170])], ORANGE, 0.2)
  })
  run([psu, 'p'], [stop, 'a'], [inside(cab, [300, 900, 150]), inside(cab, [430, 900, 160])], RED, 0.5)
  run([stop, 'b'], [brain, 'stop'], [inside(cab, [440, 880, 170]), inside(cab, [300, 880, 160])], ORANGE, 0.5)

  /* ---- motor cables: off the panel, across the floor, up to the chain and out along it ---- */
  const off = (x: number): Vec3[] => [inside(cab, [x, 330, 220]), inside(cab, [x, 60, 240]), inside(cab, [x * 0.5 - 120, 8, 300])]
  const tray = half + 210
  const up = (k: number): Vec3[] => [[tray + k * 5, 8, 520], [tray + k * 5, BENCH - 60, 560], [half + 175 + k * 3, BENCH + 60, 500]]
  const phases: [string, string][] = [['u', '#2A2D33'], ['v', '#3A3E45'], ['w', '#24272C'], ['pe', '#3DAA5C'], ['enc', '#2E5FA8']]
  const back = -(LONG / 2 + 130)
  const route: Record<number, (k: number) => Vec3[]> = {
    0: (k) => [[half + 240, 8 + k * 2, -760], [half + 160, 8 + k * 2, back - 90], [-half, 8 + k * 2, back - 90 - k * 4], [-half + k * 4, BENCH + 60, back - 90], [-half + k * 4, BENCH + 170, back + 20]],
    1: (k) => [[half + 240, 8 + k * 2, -700], [half + 60 + k * 4, 8 + k * 2, back - 90], [half + k * 4, BENCH + 60, back - 90], [half + k * 4, BENCH + 170, back + 20]],
    2: (k) => [...up(k), [half + 190, BENCH + 70, gz + 60], [half + 260, xHigh + 40, front + 70], [half + 200 + k * 4, xHigh + 60, front + 180]],
    3: (k) => [...up(k + 5), [half + 200, BENCH + 70, gz + 40], [half + 150, xHigh + 260, gz + 10], [cx + 140, zMid + 420, gz + 40], [cx + 60, zMid + 460, zBase + 60]],
  }
  axesOf.forEach((motor, i) => {
    phases.forEach(([port, color], k) => {
      run([drives[i], port], [motor, port], [...off(-300 + i * 100 + (k - 2) * 7), ...route[i](k)], color, port === 'enc' ? 0.5 : 1.5)
    })
  })
  phases.slice(0, 4).forEach(([port, color], k) => {
    run([vfd, port], [tool, port], [inside(cab, [210 + k * 8, 330, 220]), inside(cab, [210 + k * 8, 60, 240]), inside(cab, [0, 8, 310]), ...up(k + 10), [half + 205, BENCH + 70, gz + 50], [half + 140, xHigh + 290, gz + 20], [cx + 150, zMid + 400, zFace], [cx + 30, nose + 360, zFace + SPINDLE_BACK + 20]], color, 2)
  })

  return b.doc
}
