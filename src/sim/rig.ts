import * as THREE from 'three'
import type { Doc } from '@/state/doc'
import { getPart } from '@/parts/kernel/registry'
import { buildPart, instanceMatrix } from '@/parts/kernel/build'
import { cue } from './lap'

/**
 * Finding the motion platform in a build.
 *
 * Nothing marks a part as moving. A platform is a hexapod frame that actuators
 * push on, and what moves with it is whatever is resting on it, worked out
 * from what touches what. So a cockpit someone builds themselves moves too.
 */

export interface Leg {
  id: string
  /** Where it pivots on the base, and the far end it pushes with. */
  foot: THREE.Vector3
  rod: THREE.Vector3
  shut: number
  stroke: number
}

export interface Rig {
  platform: string
  /** Everything carried, the platform included. */
  riders: Set<string>
  legs: Leg[]
  /** Where every part sits with the machine at rest. */
  home: Map<string, THREE.Matrix4>
  /** The point the driver is turned about. */
  pivot: THREE.Vector3
  /** Which way round the driver sits. */
  facing: THREE.Quaternion
  /** The controller that decides whether it runs. */
  controller: string | null
}

/** Rod eye to joint pad, at most, mm. */
const NEAR = 130
/** Closer than this is touching, mm. */
const TOUCH = 4

export function findRig(doc: Doc): Rig | null {
  const home = new Map<string, THREE.Matrix4>()
  const frames: string[] = []
  const legs: Leg[] = []
  for (const id of doc.order) {
    const inst = doc.instances[id]
    if (!inst) continue
    if (inst.defId === 'frame-hexapod') frames.push(id)
    else if (inst.defId === 'actuator-servo') {
      const ports = getPart(inst.defId)!.ports(inst.params)
      const m = instanceMatrix(inst.pos, inst.rot)
      const at = (pid: string) => new THREE.Vector3(...ports.find((p) => p.id === pid)!.pos).applyMatrix4(m)
      const stroke = Number(inst.params.stroke) || 200
      legs.push({ id, foot: at('foot'), rod: at('rod'), stroke, shut: stroke + 205 })
    }
  }
  if (!frames.length || legs.length < 3) return null

  for (const platform of frames) {
    const inst = doc.instances[platform]
    const m = instanceMatrix(inst.pos, inst.rot)
    const pads = getPart(inst.defId)!.ports(inst.params).map((p) => new THREE.Vector3(...p.pos).applyMatrix4(m))
    const mine = legs.filter((l) => pads.some((p) => p.distanceTo(l.rod) < NEAR))
    if (mine.length < 3) continue

    const boxes = new Map<string, THREE.Box3>()
    for (const id of doc.order) {
      const it = doc.instances[id]
      const def = it && getPart(it.defId)
      if (!def) continue
      const at = instanceMatrix(it.pos, it.rot)
      home.set(id, at)
      const box = buildPart(def, it.params).bbox.clone().applyMatrix4(at)
      /* What stands on the floor stays there, and a leg is neither one thing nor the other. */
      if (it.defId !== 'actuator-servo' && box.min.y > 5) boxes.set(id, box)
    }
    const riders = new Set([platform])
    const queue = [platform]
    while (queue.length) {
      const here = boxes.get(queue.pop()!)?.clone().expandByScalar(TOUCH)
      if (!here) continue
      for (const [id, box] of boxes) {
        if (riders.has(id) || !here.intersectsBox(box)) continue
        riders.add(id)
        queue.push(id)
      }
    }
    const seat = [...riders].find((id) => doc.instances[id].defId === 'seat-racing') ?? platform
    const facing = new THREE.Quaternion().setFromRotationMatrix(home.get(seat)!)
    const pivot = new THREE.Vector3(0, 200, 0).applyMatrix4(m)
    const controller = doc.order.find((id) => doc.instances[id]?.defId === 'controller-motion') ?? null
    return { platform, riders, legs: mine, home, pivot, facing, controller }
  }
  return null
}

/**
 * Where the platform has gone at a moment of the lap: the move that takes every
 * part on it from its place at rest. `k` is how much of the pose to make, 0 to 1.
 */
export function carried(rig: Rig, t: number, k: number): THREE.Matrix4 {
  const c = cue(t)
  const r = (Math.PI / 180) * k
  const turn = new THREE.Quaternion()
    .setFromEuler(new THREE.Euler(c.pitch * r, c.yaw * r, c.roll * r))
    .premultiply(rig.facing)
    .multiply(rig.facing.clone().invert())
  const to = new THREE.Vector3(c.sway * k, c.heave * k, c.surge * k).applyQuaternion(rig.facing).add(rig.pivot)
  return new THREE.Matrix4()
    .compose(to, turn, new THREE.Vector3(1, 1, 1))
    .multiply(new THREE.Matrix4().makeTranslation(-rig.pivot.x, -rig.pivot.y, -rig.pivot.z))
}

/** Is the controller powered, and the stop loop closed? Read from the solved circuit. */
export function rigLive(rig: Rig, nodeV: Record<string, number>): boolean {
  if (!rig.controller) return false
  const v = (port: string) => nodeV[`${rig.controller}:${port}`] ?? 0
  return v('v24') - v('gnd') > 18 && v('stop') - v('gnd') > 12
}
