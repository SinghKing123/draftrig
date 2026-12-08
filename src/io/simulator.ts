import type { Doc } from '@/state/doc'
import type { Params, Vec3 } from '@/parts/kernel/types'
import { JOINT_HEIGHT, actuatorShut, hexJoints, hexTop } from '@/parts/catalog/motionrig'
import { BLACK, Builder, ORANGE, RED, YELLOW } from './builds'
import { RAD, angles, axes, col, cross, dot, inside, nest, rotation, scale, sub, times, unit, type Frame } from './frame'

/**
 * A six-axis motion simulator.
 *
 * A racing cockpit on a Stewart platform: six servo actuators between a base
 * and a moving frame, standing in triangles, so the length of each leg decides
 * where the driver is and which way up. Nothing here is placed by eye. The
 * legs are solved from where their joints are, the rods come out by what is
 * left over, and asking for a pose the actuators cannot reach is an error.
 */

/* ------------------------------------------------------------------ */
/* The machine                                                          */
/* ------------------------------------------------------------------ */

/** Frames that stand on the floor are this far off it, and the cables go underneath. */
const LIFT = 40

const BASE_R = 680
const TOP_R = 520
const SPREAD = 22
const SECTION = 50
const STROKE = 200
/** Half out, so it can go as far down as up. */
const HOME = actuatorShut(STROKE) + STROKE / 2

/** Where the platform has been sent: degrees, and millimetres from the middle of its travel. */
export interface Pose { pitch?: number; roll?: number; yaw?: number; heave?: number; surge?: number; sway?: number }

export function motionSimulator(pose: Pose = {}): Doc {
  const b = new Builder('Motion simulator')
  /* The driver faces +z in here. The whole room is then turned, so the usual
     view is the side of the car with the screens lit. */
  const room: Frame = { at: [0, 0, 0], turn: rotation([0, -90, 0]) }
  const put = (f: Frame, defId: string, at: Vec3, params: Params = {}, rot: Vec3 = [0, 0, 0], name?: string): string =>
    b.add(defId, inside(f, at), params, angles(times(f.turn, rotation(rot))), name)
  const run = (a: [string, string], c: [string, string], via: Vec3[], color: string, gauge: number): void => b.wireVia(a, c, via, color, gauge)

  /* ---- legs: two rings of joints, and what is between them ---- */
  const low = hexTop(SECTION, true) + JOINT_HEIGHT
  const foot = hexJoints(BASE_R, SPREAD).map(([x, z]): Vec3 => [x, low, z])
  /* The top ring is the same shape turned half round, so every joint sits over the gap between two pairs. */
  const ring = hexJoints(TOP_R, SPREAD).map(([x, z]): Vec3 => [-x, 0, -z])
  /** Each foot's nearest joint on the top ring, round the circle. */
  const mate = foot.map((f) => ring.reduce((best, r) => (Math.hypot(r[0] - f[0], r[2] - f[2]) < Math.hypot(best[0] - f[0], best[2] - f[2]) ? r : best)))
  const reach = Math.hypot(mate[0][0] - foot[0][0], mate[0][2] - foot[0][2])
  const rise = low + Math.sqrt(HOME * HOME - reach * reach)

  const deck: Frame = nest(room, [pose.sway ?? 0, rise + JOINT_HEIGHT + (pose.heave ?? 0), pose.surge ?? 0], [pose.pitch ?? 0, pose.yaw ?? 0, pose.roll ?? 0])

  put(room, 'frame-hexapod', [0, 0, 0], { radius: BASE_R, spread: SPREAD, section: SECTION, feet: true }, [0, 0, 0], 'Base frame')
  put(deck, 'frame-hexapod', [0, 0, 0], { radius: TOP_R, spread: SPREAD, section: SECTION, feet: false, color: '#B3202A' }, [0, 180, 0], 'Platform')

  const legs = foot.map((f, i) => {
    const from = inside(room, f)
    const to = inside(deck, [mate[i][0], -JOINT_HEIGHT, mate[i][2]])
    const span = sub(to, from)
    const length = Math.hypot(...span)
    const out = length - actuatorShut(STROKE)
    if (out < 0 || out > STROKE) throw new Error(`leg ${i + 1} would need to be ${Math.round(length)} mm`)
    const y = unit(span)
    /* The motor hangs on the outside, away from the other leg of the pair. */
    const away = unit([from[0], 0, from[2]])
    const z = unit(sub(away, scale(y, dot(away, y))))
    const x = cross(y, z)
    const flat = unit([x[0], 0, x[2]])
    const up: Vec3 = [0, 1, 0]
    b.add('joint-universal', [from[0], from[1] - JOINT_HEIGHT, from[2]], {}, angles(axes(flat, up, cross(flat, up))), `Lower joint ${i + 1}`)
    const down = scale(col(deck.turn, 1), -1)
    const across = unit(sub(flat, scale(down, dot(flat, down))))
    b.add('joint-universal', sub(to, scale(down, JOINT_HEIGHT)), {}, angles(axes(across, down, cross(across, down))), `Upper joint ${i + 1}`)
    return b.add('actuator-servo', from, { stroke: STROKE, extension: Math.round(out * 10) / 10, screw: '1610', motor: '750' }, angles(axes(x, y, z)), `Actuator ${i + 1}`)
  })

  /* ---- the cockpit, on the platform ---- */
  const rail = SECTION + 6
  const top = rail + 40
  const bar = { size: '4040', finish: 'alu-anod-black' }
  for (const s of [-1, 1]) {
    put(deck, 'extrusion-tslot', [s * 190, rail, 115], { ...bar, length: 1310 }, [0, 90, 0], s < 0 ? 'Rail, right' : 'Rail, left')
    put(deck, 'extrusion-tslot', [s * 230 + 20, rail + 185, 452], { ...bar, length: 370 }, [0, 0, 90], s < 0 ? 'Wheel post, right' : 'Wheel post, left')
  }
  for (const z of [-520, 440, 750]) put(deck, 'extrusion-tslot', [0, rail, z], { ...bar, length: 340 }, [0, 0, 0], 'Cross member')

  put(deck, 'seat-racing', [0, top, -190], {}, [0, 0, 0], 'Racing seat')
  const shelf: Frame = nest(deck, [0, rail + 374, 452], [12, 0, 0])
  put(shelf, 'panel-sheet', [0, 0, 0], { material: 'alu-5052', width: 520, depth: 170, thickness: 8, corner: 8 }, [0, 0, 0], 'Wheel deck')
  const wheel: Frame = nest(shelf, [0, 8, 0], [0, 180, 0])
  const base = put(wheel, 'wheelbase-direct', [0, 0, 60], { torque: '12' }, [0, 0, 0], 'Wheel base')
  put(wheel, 'wheel-rim', [0, 69, 216], {}, [0, 0, 0], 'Steering wheel')
  put(deck, 'panel-sheet', [0, top, 620], { material: 'steel-zinc', width: 420, depth: 310, thickness: 6 }, [0, 0, 0], 'Pedal deck')
  const pedals = put(deck, 'pedals-sim', [0, top + 6, 620], {}, [0, 0, 0], 'Pedals')

  /* The stop stands on the floor, in reach of the seat and clear of the legs. */
  put(room, 'extrusion-tslot', [-760 + 20, 420, 220], { ...bar, length: 840 }, [0, 0, 90], 'Stop post')
  const stop = put(room, 'button-estop', [-760, 840, 220], {}, [0, 90, 0], 'Emergency stop')

  /* ---- three screens on their own stand, clear of everything that moves ---- */
  const SCREEN_Y = 1030
  const FRONT = 900
  put(room, 'extrusion-tslot', [0, SCREEN_Y + 200, FRONT + 42], { ...bar, length: 769 }, [0, 0, 0], 'Screen bar')
  for (const s of [-1, 1]) {
    put(room, 'extrusion-tslot', [s * 340 + 20, LIFT + 40 + (SCREEN_Y + 180 - LIFT) / 2, FRONT + 82], { ...bar, length: SCREEN_Y + 180 - LIFT }, [0, 0, 90], 'Screen post')
    put(room, 'extrusion-tslot', [s * 340, LIFT, FRONT + 105], { ...bar, length: 560 }, [0, 90, 0], 'Screen foot')
    for (const z of [-250, 250]) put(room, 'foot-levelling', [s * 340, 0, FRONT + 105 + z], { height: LIFT }, [0, 0, 0], 'Levelling foot')
  }
  const HALF = 361
  const FOLD = 50
  /* The side screens hang on arms off the ends of the bar, turned the way they are. */
  for (const s of [-1, 1]) {
    const [cos, sin] = [Math.cos(FOLD * RAD), Math.sin(FOLD * RAD)]
    const along = 208
    put(room, 'extrusion-tslot', [s * (HALF + along * cos + 42 * sin), SCREEN_Y + 200, FRONT - along * sin + 42 * cos], { ...bar, length: 420 }, [0, s * FOLD, 0], 'Screen arm')
  }
  const panel = { diagonal: '32', hz: '144', stand: false, on: true, region: 'uk', picture: 'race' }
  const screen = (side: number, name: string): string =>
    put(
      room, 'monitor-desk',
      [side * (HALF + HALF * Math.cos(FOLD * RAD)) * Math.abs(side), SCREEN_Y, FRONT - (side ? HALF * Math.sin(FOLD * RAD) : 0)],
      { ...panel, fold: -side * FOLD }, [0, 180 + side * FOLD, 0], name,
    )
  const screens = [screen(0, 'Screen, centre'), screen(1, 'Screen, left'), screen(-1, 'Screen, right')]
  const pc = put(room, 'pc-tower', [-492, 0, 1290], { region: 'uk', load: 70 }, [0, 180, 0], 'Sim PC')
  const lead = put(room, 'extension-lead', [60, 26, 1300], { region: 'uk', ways: '4', length: 2000 }, [0, 180, 0], 'Extension lead')

  /* ---- the drives, on a panel behind the driver ---- */
  const CAB: Vec3 = [-690, 0, -1350]
  const cab: Frame = nest(room, CAB, [0, 90, 0])
  put(cab, 'panel-sheet', [0, 520, 0], { material: 'steel-zinc', width: 780, depth: 740, thickness: 4, corner: 6 }, [90, 0, 0], 'Drive panel')
  for (const s of [-1, 1]) {
    put(cab, 'extrusion-tslot', [s * 330 + 20, LIFT + 465, -24], { ...bar, length: 850 }, [0, 0, 90], 'Panel post')
    put(cab, 'extrusion-tslot', [s * 330, LIFT, -24], { ...bar, length: 420 }, [0, 90, 0], 'Panel foot')
    for (const z of [-180, 180]) put(cab, 'foot-levelling', [s * 330, 0, -24 + z], { height: LIFT }, [0, 0, 0], 'Levelling foot')
  }
  const onPanel = 4
  const supply = put(cab, 'outlet-mains', [-300, 790, onPanel], { region: 'uk', ways: '2', switched: false }, [0, 0, 0], 'Supply, 230 V')
  const breaker = put(cab, 'breaker-mcb', [-170, 790, onPanel], { rating: '16', curve: 'C' }, [0, 0, 0], 'Breaker, 16 A')
  const psu = put(cab, 'psu-din-24v', [-80, 790, onPanel], {}, [0, 0, 0], '24 V supply')
  const brain = put(cab, 'controller-motion', [170, 740, onPanel], {}, [0, 0, 0], 'Motion controller')
  const drives = legs.map((_, i) => put(cab, 'drive-servo', [-270 + i * 108, 420, onPanel], { watts: '750', load: 20 }, [0, 0, 0], `Drive ${i + 1}`))

  /* ---- mains ---- */
  const MAINS: [string, string][] = [['l', '#8B5A2B'], ['n', '#3B6FD4'], ['e', '#3DAA5C']]
  b.wire([supply, 'al'], [breaker, 'l'], MAINS[0][1], 2.5)
  MAINS.forEach(([line, color], k) => {
    const from: [string, string] = line === 'l' ? [breaker, 'out'] : [supply, `a${line}`]
    run(from, [drives[0], line], [inside(cab, [-270, 650 - k * 12, 185])], color, 2.5)
    for (let i = 1; i < 6; i++) run([drives[i - 1], line], [drives[i], line], [inside(cab, [-270 + i * 108 - 54, 545 + k * 8, 180])], color, 1.5)
    b.wire([drives[0], line], [psu, line], color, 0.75)
  })

  /* ---- control ---- */
  b.wire([psu, 'p'], [brain, 'v24'], RED, 0.5)
  b.wire([psu, 'm'], [brain, 'gnd'], BLACK, 0.5)
  legs.forEach((_, i) => {
    const x = -270 + i * 108
    run([brain, `s${i + 1}`], [drives[i], 'step'], [inside(cab, [x, 640, 170])], YELLOW, 0.2)
    run([brain, `d${i + 1}`], [drives[i], 'dir'], [inside(cab, [x + 8, 630, 170])], ORANGE, 0.2)
  })

  /* ---- everything on the floor goes round the outside of the base ---- */
  const START = Math.atan2(CAB[2], CAB[0]) / RAD
  const around = (to: Vec3, lane: number): Vec3[] => {
    const at = Math.atan2(to[2], to[0]) / RAD
    const turn = ((at - START + 540) % 360) - 180
    const steps = Math.max(1, Math.ceil(Math.abs(turn) / 24))
    return Array.from({ length: steps + 1 }, (_, k): Vec3 => {
      const a = (START + (turn * k) / steps) * RAD
      return [Math.cos(a) * lane, 8, Math.sin(a) * lane]
    })
  }
  const beside = (x: number): Vec3[] => [inside(cab, [x, 690, 90]), inside(cab, [x, 60, 235]), inside(cab, [x * 0.9, 8, 262])]
  const offPanel = (x: number): Vec3[] => [inside(cab, [x, 330, 210]), inside(cab, [x, 60, 235]), inside(cab, [x * 0.9, 8, 260])]

  legs.forEach((leg, i) => {
    const under = Math.hypot(foot[i][0], foot[i][2]) / 840
    const path = [...around(foot[i], 1002 + (i % 3) * 14), [foot[i][0] / under, 8, foot[i][2] / under] as Vec3]
    const x = -270 + i * 108
    const cable: [string, string][] = [['u', '#2A2D33'], ['v', '#3A3E45'], ['w', '#24272C'], ['pe', '#3DAA5C'], ['enc', '#2E5FA8']]
    cable.forEach(([port, color], k) => {
      const own = path.map(([px, py, pz]) => inside(room, [px * (1 + (k - 2) * 0.004), py + (k % 2) * 5, pz * (1 + (k - 2) * 0.004)]))
      run([drives[i], port], [leg, port], [...offPanel(x + (k - 2) * 7), ...own], color, port === 'enc' ? 0.5 : 1.5)
    })
  })

  /* The stop loop: 24 V out to the button and back, closed while it is safe to move. */
  const toStop = around([-760, 0, 220], 1046)
  run([psu, 'p'], [stop, 'a'], [...beside(404), ...toStop.map((p) => inside(room, p)), inside(room, [-830, 60, 220])], RED, 0.5)
  run([stop, 'b'], [brain, 'stop'], [inside(room, [-836, 60, 228]), ...[...toStop].reverse().map((p) => inside(room, [p[0] * 1.008, p[1] + 6, p[2] * 1.008])), ...beside(414).reverse()], ORANGE, 0.5)

  /* ---- the computer, the screens and what is on the deck ---- */
  /** Across the floor and up the back of a screen post, for what hangs on it. */
  const down = (i: number, by: number): Vec3[] => {
    const s = [1, 1, -1][i]
    const x = s * (i ? 270 : 236) + by
    const up: Vec3[] = [inside(room, [x, 24, FRONT + 250]), inside(room, [x, 500, FRONT + 170]), inside(room, [x, SCREEN_Y - 60, FRONT + 170])]
    /* The side screens hang past the post, so theirs go round behind it. */
    return i ? [...up, inside(room, [s * 420 + by, SCREEN_Y - 40, FRONT + 160])] : up
  }
  const back = around([60, 0, 1300], 1062).map((p) => inside(room, p))
  for (const [k, [line, color]] of MAINS.entries()) {
    run([supply, `b${line}`], [lead, line], [inside(cab, [-430 - k * 6, 700, 60]), inside(cab, [-430 - k * 6, 60, 230]), ...back], color, 1.5)
    b.wire([lead, `1${line}`], [pc, line], color, 0.75)
    screens.forEach((dev, i) => run([lead, `${i + 2}${line}`], [dev, line], down(i, k * 7), color, 0.75))
  }
  screens.forEach((s, i) => run([pc, ['dp1', 'dp2', 'hdmi'][i]], [s, i < 2 ? 'dp' : 'hdmi'], [inside(room, [i < 2 ? 280 : -250, 10, FRONT + 560]), ...down(i, 24)], '#1C1F24', 1))
  b.wire([pedals, 'usb'], [base, 'pedals'], '#1C1F24', 0.8)
  b.wire([base, 'usb'], [pc, 'usb1'], '#1C1F24', 0.8)
  b.wireVia([brain, 'usb'], [pc, 'usb2'], [...[inside(cab, [430, 700, 60]), inside(cab, [430, 60, 230])], ...around([-460, 0, 1290], 1078).map((p) => inside(room, p))], '#1C1F24', 0.8)

  return b.doc
}
