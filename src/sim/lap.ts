/**
 * The lap a motion simulator drives.
 *
 * One road, used three times: the screens draw it, the wheel steers it and the
 * platform leans with it. They agree because they read the same curve, which
 * is the thing a real rig spends its effort on.
 */

/** Amplitude and length in metres, phase in radians. Together they are the road's centre line. */
export const BENDS: [number, number, number][] = [[58, 137, 0], [13, 55, 1.3]]
/** Metres a second. */
export const PACE = 52

export interface Road { x: number; heading: number; bend: number }

/** How far over the road is after `s` metres, which way it points, and how tightly it turns (right is positive). */
export function road(s: number): Road {
  const r: Road = { x: 0, heading: 0, bend: 0 }
  for (const [a, l, p] of BENDS) {
    r.x += a * Math.sin(s / l + p)
    r.heading += (a / l) * Math.cos(s / l + p)
    r.bend -= (a / (l * l)) * Math.sin(s / l + p)
  }
  return r
}

/** Millimetres and degrees, in the driver's frame: +z ahead, +y up, +x to the left. */
export interface Cue { surge: number; sway: number; heave: number; pitch: number; roll: number; yaw: number; steer: number }

const soft = (v: number, limit: number): number => limit * Math.tanh(v / limit)

/**
 * What the driver is made to feel at a moment of the lap.
 *
 * A platform cannot pull 1 g sideways for a whole corner, so it leans and lets
 * gravity do it. Braking is the nose going down, for the same reason.
 */
export function cue(t: number): Cue {
  const here = road(t * PACE).bend
  const soon = road((t + 0.7) * PACE).bend
  const side = (here * PACE * PACE) / 9.81
  const brake = (Math.abs(soon) - Math.abs(here)) * 1500
  const rough = Math.sin(t * 41) * 1.6 + Math.sin(t * 67 + 1) * 1.1 + Math.sin(t * 9.3) * 2.5
  return {
    roll: soft(-side * 5.5, 7),
    pitch: soft(brake, 5) + rough * 0.05,
    yaw: soft(-side * 3, 4),
    sway: soft(side * 18, 26),
    surge: soft(-brake * 4, 22),
    heave: rough * 1.6,
    steer: soft(-here * 12000, 110),
  }
}
