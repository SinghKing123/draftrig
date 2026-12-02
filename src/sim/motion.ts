import * as THREE from 'three'
import { HI_Z, registerBehaviour, slot, type BehaviourContext } from './behaviour/index'
import type { Doc } from '@/state/doc'
import type { Params, Vec3 } from '@/parts/kernel/types'
import { getPart } from '@/parts/kernel/registry'
import { instanceMatrix } from '@/parts/kernel/build'

/**
 * Rotating things: a shaft, what is on it, and the circuit that turns it.
 *
 * One degree of freedom per shaft. A motor is a winding resistance in series
 * with a back-EMF that follows its speed; the torque it makes is its current
 * times the same constant. That torque works against friction, whatever load
 * is asked for, and the air a propeller moves, and what is left over
 * accelerates the inertia on the shaft. The electrical side is the ordinary
 * circuit solver, so a motor that is held still really does pull its stall
 * current from the battery, and a pack that sags really does slow it down.
 *
 * What is on a shaft is found by where it is: a propeller or a wheel whose
 * axis lies along a motor's, close to the end of it, turns with that motor.
 */

const num = (p: Params, k: string, d: number): number => {
  const v = Number(p[k])
  return Number.isFinite(v) ? v : d
}

const RHO = 1.225 // air, kg/m³

/** What a part adds to the shaft it is on. SI throughout. */
export interface ShaftLoad {
  /** kg·m² */
  J: number
  /** Torque absorbed, N·m per (rad/s)². */
  kq: number
  /** Thrust made, N per (rad/s)². */
  kth: number
}

/** What a shaft is doing now. */
export interface Motion {
  /** rad/s, signed. */
  omega: number
  /** N·m at the shaft. */
  torque: number
  /** N along the shaft, from a propeller. */
  thrust: number
  /** A through the winding. */
  amps: number
  /** W leaving the shaft. */
  watts: number
  /** Seconds it has been held still with current in it. */
  stalled: number
  /** 0..1, where a speed controller is in charge. */
  throttle?: number
}

const still = (): Motion => ({ omega: 0, torque: 0, thrust: 0, amps: 0, watts: 0, stalled: 0 })

/**
 * A propeller, from its diameter and pitch.
 *
 * Static thrust and power coefficients rise with pitch over diameter. These
 * two lines are fitted to published bench figures for common two-blade props
 * and are good to a fifth or so, which is as well as a bench test repeats.
 */
export function propLoad(p: Params): ShaftLoad {
  const dia = num(p, 'dia', 10)
  const D = dia * 0.0254
  const pd = num(p, 'pitch', 4.5) / dia
  const three = String(p.blades ?? '2') === '3' ? 1.3 : 1
  const ct = (0.2 * pd + 0.02) * three
  const cp = (0.09 * pd + 0.005) * three
  const mass = 0.012 * Math.pow(dia / 10, 2.5) * three
  return {
    J: (mass * D * D) / 12,
    kq: (cp * RHO * Math.pow(D, 5)) / (8 * Math.PI ** 3),
    kth: (ct * RHO * Math.pow(D, 4)) / (4 * Math.PI ** 2),
  }
}

/** A wheel turning in the air: inertia and nothing else. */
export function wheelLoad(p: Params): ShaftLoad {
  const r = num(p, 'diameter', 65) / 2000
  const w = num(p, 'width', 26) / 1000
  const mass = Math.PI * r * r * w * 600
  return { J: 0.4 * mass * r * r, kq: 0, kth: 0 }
}

export function loadOf(defId: string, p: Params): ShaftLoad | null {
  if (defId === 'propeller') return propLoad(p)
  if (defId === 'wheel') return wheelLoad(p)
  return null
}

/** Constants of a brushed motor, from what its label says. */
export function dcMotor(p: Params): { ke: number; R: number; stallTorque: number; stallAmps: number; rotorJ: number; friction: number } {
  const v = Math.max(num(p, 'vnom', 6), 0.1)
  const rpm = Math.max(num(p, 'rpm', 9000), 1)
  const R = Math.max(num(p, 'rwind', 3.2), 0.01)
  const ke = (v * 60) / (2 * Math.PI * rpm) // V·s/rad, and N·m/A
  const stallAmps = v / R
  const stallTorque = ke * stallAmps
  // Unloaded, a small motor reaches speed in a few hundredths of a second.
  return { ke, R, stallTorque, stallAmps, rotorJ: (0.03 * ke * ke) / R, friction: 0.04 * stallTorque }
}

/** One step of a shaft: torque in, speed out. Coulomb friction holds it at rest. */
function turn(m: Motion, drive: number, resist: number, load: ShaftLoad | undefined, J: number, dt: number): void {
  const drag = (load?.kq ?? 0) * m.omega * Math.abs(m.omega)
  const net = drive - drag
  if (dt > 0) {
    if (m.omega === 0 && Math.abs(net) <= resist) {
      // held
    } else {
      const dir = m.omega !== 0 ? Math.sign(m.omega) : Math.sign(net)
      const next = m.omega + ((net - dir * resist) / (J + (load?.J ?? 0))) * dt
      m.omega = m.omega !== 0 && Math.sign(next) !== Math.sign(m.omega) && Math.abs(net) <= resist ? 0 : next
    }
  }
  m.torque = drive
  m.thrust = (load?.kth ?? 0) * m.omega * m.omega
  m.watts = drive * m.omega
}

/* ------------------------------------------------------------------ */
/* Brushed motor                                                       */
/* ------------------------------------------------------------------ */

registerBehaviour('motor-dc', (c: BehaviourContext) => {
  const m = slot<Motion>(c.state, 'motion', still)
  const load = c.state.load as ShaftLoad | undefined
  const k = dcMotor(c.params)
  const emf = k.ke * m.omega
  const amps = (c.read('p') - emf) / k.R
  m.amps = amps
  const brake = Math.max(num(c.params, 'load', 0), 0) / 1000
  turn(m, k.ke * amps, k.friction + brake, load, k.rotorJ, c.dt)
  m.stalled = m.omega === 0 && Math.abs(amps) > 0.5 * k.stallAmps ? m.stalled + c.dt : 0
  // The winding itself is an ordinary resistor in the netlist, so a motor
  // that nothing is stepping still reads as its stall load. What is added
  // here is the back-EMF, as the current source that goes with it.
  c.drive('p', ((k.ke * m.omega) / k.R) * HI_Z, HI_Z)
})

/* ------------------------------------------------------------------ */
/* Speed controller and the brushless motor it runs                    */
/* ------------------------------------------------------------------ */

/** Set by the engine: the motor this controller's three leads go to. */
export interface EscMotor {
  kv: number
  load?: ShaftLoad
}

interface Pulse { high: boolean; roseAt: number; period: number; width: number; lastEdge: number }

const PHASE_R = 0.18 // two windings in series

registerBehaviour('esc', (c: BehaviourContext) => {
  const m = slot<Motion>(c.state, 'motion', still)
  const s = slot<Pulse>(c.state, 'pulse', () => ({ high: false, roseAt: -1, period: 0, width: 0, lastEdge: -1 }))
  c.hiZ('sig')
  const v = c.read('bp')

  // The throttle line: servo pulses if that is what arrives, duty otherwise.
  const high = c.read('sig') > 1.5
  if (high !== s.high) {
    if (high) {
      if (s.roseAt >= 0) s.period = c.t - s.roseAt
      s.roseAt = c.t
    } else if (s.roseAt >= 0) s.width = c.t - s.roseAt
    s.high = high
    s.lastEdge = c.t
  }
  let throttle = Math.min(Math.max(num(c.params, 'throttle', 0) / 100, 0), 1)
  if (s.lastEdge >= 0 && c.t - s.lastEdge < 0.06 && s.period > 0) {
    const servo = s.period > 0.004 && s.width > 0.0007 && s.width < 0.0023
    throttle = Math.min(Math.max(servo ? (s.width - 0.001) / 0.001 : s.width / s.period, 0), 1)
  }
  if (v < 5) throttle = 0 // under-voltage cut-off
  m.throttle = throttle

  const motor = c.state.motor as EscMotor | undefined
  if (!motor) {
    m.omega = 0
    m.amps = 0
    c.hiZ('bp')
    return
  }
  const ke = 60 / (2 * Math.PI * Math.max(motor.kv, 1))
  // No braking: with the throttle shut the rotor coasts.
  const amps = Math.max((throttle * v - ke * m.omega) / PHASE_R, 0)
  m.amps = amps
  turn(m, ke * amps, ke * 0.4, motor.load, (0.015 * ke * ke) / PHASE_R, c.dt)
  const fromPack = throttle * amps
  if (fromPack > 1e-4 && v > 0.1) c.drive('bp', 0, v / fromPack)
  else c.hiZ('bp')
})

/* ------------------------------------------------------------------ */
/* What is on which shaft                                              */
/* ------------------------------------------------------------------ */

/** A shaft the simulation turns, and everything that turns with it. */
export interface Drive {
  /** The part whose behaviour holds the motion. */
  source: string
  /** The motor itself, where it is not the source. */
  motor: string
  /** Parts that turn, with the sense each turns in. */
  turns: { id: string; sense: 1 | -1 }[]
}

interface Axis { at: THREE.Vector3; dir: THREE.Vector3 }

function axisOf(doc: Doc, id: string): Axis | null {
  const inst = doc.instances[id]
  const def = inst && getPart(inst.defId)
  const spin = def?.spin?.(inst.params)
  if (!inst || !spin) return null
  const m = instanceMatrix(inst.pos, inst.rot)
  return {
    at: new THREE.Vector3(...(spin.at as Vec3)).applyMatrix4(m),
    dir: new THREE.Vector3(...(spin.axis as Vec3)).transformDirection(m),
  }
}

/** Is `load` on the shaft of `motor`: same line, and near the end it comes out of. */
function onShaft(motor: Axis, load: Axis): 1 | -1 | 0 {
  const dot = motor.dir.dot(load.dir)
  if (Math.abs(dot) < 0.95) return 0
  const d = load.at.clone().sub(motor.at)
  const along = d.dot(motor.dir)
  const off = d.clone().addScaledVector(motor.dir, -along).length()
  if (off > 8 || Math.abs(along) > 120) return 0
  return dot > 0 ? 1 : -1
}

/**
 * Work out what turns with what, and tell each motor's behaviour what it is
 * carrying. Called whenever the build changes.
 */
export function bindMotion(doc: Doc, state: Map<string, Record<string, unknown>>): Drive[] {
  const slotOf = (id: string): Record<string, unknown> => {
    let s = state.get(id)
    if (!s) state.set(id, (s = {}))
    return s
  }
  const loads = doc.order.filter((id) => loadOf(doc.instances[id]?.defId ?? '', {}) !== null)
  const taken = new Set<string>()
  const carried = (motorId: string): { load: ShaftLoad | undefined; turns: Drive['turns'] } => {
    const axis = axisOf(doc, motorId)
    const turns: Drive['turns'] = [{ id: motorId, sense: 1 }]
    let sum: ShaftLoad | undefined
    if (axis) {
      for (const id of loads) {
        if (taken.has(id)) continue
        const la = axisOf(doc, id)
        const sense = la ? onShaft(axis, la) : 0
        if (!sense) continue
        const one = loadOf(doc.instances[id].defId, doc.instances[id].params)
        if (!one) continue
        taken.add(id)
        turns.push({ id, sense })
        sum = { J: (sum?.J ?? 0) + one.J, kq: (sum?.kq ?? 0) + one.kq, kth: (sum?.kth ?? 0) + one.kth }
      }
    }
    return { load: sum, turns }
  }

  const drives: Drive[] = []
  for (const id of doc.order) {
    const inst = doc.instances[id]
    if (!inst) continue
    if (inst.defId === 'motor-dc') {
      const { load, turns } = carried(id)
      slotOf(id).load = load
      drives.push({ source: id, motor: id, turns })
    } else if (inst.defId === 'esc-brushless') {
      // The motor on the other end of any of the three phase leads.
      let motorId: string | null = null
      for (const cid of doc.connectionOrder) {
        const c = doc.connections[cid]
        if (!c) continue
        const other = c.a.instanceId === id && /^m[abc]$/.test(c.a.portId) ? c.b.instanceId : c.b.instanceId === id && /^m[abc]$/.test(c.b.portId) ? c.a.instanceId : null
        if (other && doc.instances[other]?.defId === 'motor-brushless') {
          motorId = other
          break
        }
      }
      const s = slotOf(id)
      if (!motorId) {
        s.motor = undefined
        continue
      }
      const { load, turns } = carried(motorId)
      s.motor = { kv: num(doc.instances[motorId].params, 'kv', 920), load } satisfies EscMotor
      drives.push({ source: id, motor: motorId, turns })
    }
  }
  return drives
}
