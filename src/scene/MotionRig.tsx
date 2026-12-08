import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { useDoc } from '@/state/doc'
import { useSim } from '@/state/sim'
import { cue } from '@/sim/lap'
import { carried, findRig, rigLive, type Rig } from '@/sim/rig'
import { lapClock } from './racePicture'

/**
 * Moves a motion platform while the build is live.
 *
 * The platform is sent to a pose and everything else follows from the
 * geometry: each rod comes out by the distance left between its two joints,
 * and the cables bend between the end that moved and the end that did not.
 * The document is never touched. The parts are moved in the scene and put back.
 */

const DEG = Math.PI / 180
/** How much of a cable gives, from the end that moves, mm. */
const SLACK = 420

/** Seconds to start and to settle. */
const EASE = 1.4

export function MotionRig({ at }: { at?: number }) {
  const doc = useDoc((s) => s.doc)
  const rig = useMemo(() => findRig(doc), [doc])
  const scene = useThree((s) => s.scene)
  const invalidate = useThree((s) => s.invalidate)
  const amount = useRef(0)
  const time = useRef(0)
  const moved = useRef(false)

  /* A new build, or leaving: nothing is left half way through a corner. */
  useEffect(() => () => {
    if (rig && moved.current) place(scene, rig, 0, 0)
    moved.current = false
    amount.current = 0
  }, [rig, scene])

  useFrame((_, delta) => {
    if (!rig) return
    const dt = Math.min(delta, 0.05)
    if (at !== undefined) {
      lapClock.value = at
      place(scene, rig, at, 1)
      moved.current = true
      return
    }
    const sim = useSim.getState()
    const on = sim.running && rigLive(rig, sim.nodeV)
    amount.current = Math.max(0, Math.min(1, amount.current + (on ? dt : -dt) / EASE))
    if (amount.current === 0 && !moved.current) return
    time.current += dt * amount.current
    lapClock.value = time.current
    const k = amount.current * amount.current * (3 - 2 * amount.current)
    place(scene, rig, time.current, k)
    moved.current = amount.current > 0
    invalidate()
  })
  return null
}

const M = new THREE.Matrix4()
const N = new THREE.Matrix4()
const BLEND = new Float64Array(16)
const W = new THREE.Vector3()

function place(scene: THREE.Scene, rig: Rig, t: number, k: number): void {
  const c = cue(t)
  const D = carried(rig, t, k)

  /** How each part has moved from where it was put. */
  const shift = new Map<string, THREE.Matrix4>()
  for (const id of rig.riders) shift.set(id, D)
  const slide = new Map<string, number>()
  for (const leg of rig.legs) {
    const was = leg.rod.clone().sub(leg.foot)
    const now = leg.rod.clone().applyMatrix4(D).sub(leg.foot)
    const turn = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(was.clone().normalize(), now.clone().normalize()))
    shift.set(leg.id, new THREE.Matrix4().makeTranslation(leg.foot.x, leg.foot.y, leg.foot.z).multiply(turn).multiply(M.makeTranslation(-leg.foot.x, -leg.foot.y, -leg.foot.z)))
    slide.set(leg.id, now.length() - was.length())
  }

  const { connections, instances } = useDoc.getState().doc
  scene.traverse((o) => {
    const id = o.userData.instanceId as string | undefined
    if (id) {
      const by = shift.get(id)
      const home = rig.home.get(id)
      if (!by || !home) return
      N.multiplyMatrices(by, home)
      /* The rim turns in the driver's hands as well as riding along. */
      if (instances[id]?.defId === 'wheel-rim') N.multiply(M.makeRotationZ(c.steer * DEG * k))
      N.decompose(o.position, o.quaternion, W)
      const out = slide.get(id)
      if (out !== undefined) for (const child of o.children) if (child.userData.slides) child.position.y = out
      return
    }
    const wire = o.userData.connectionId ? connections[o.userData.connectionId as string] : undefined
    if (!wire) return
    const a = shift.get(wire.a.instanceId)
    const b = shift.get(wire.b.instanceId)
    const mesh = o as THREE.Mesh
    if ((a || b) && (mesh.material as THREE.Material).visible) bend(mesh.geometry as THREE.TubeGeometry, a, b)
  })
}

/** Carry the ends of a cable with what they are plugged into. */
function bend(g: THREE.TubeGeometry, a: THREE.Matrix4 | undefined, b: THREE.Matrix4 | undefined): void {
  const pos = g.getAttribute('position') as THREE.BufferAttribute | undefined
  if (!pos || !g.parameters?.path) return
  const rest = (g.userData.rest ??= { at: (pos.array as Float32Array).slice(), length: g.parameters.path.getLength() }) as { at: Float32Array; length: number }
  const out = pos.array as Float32Array
  const across = g.parameters.radialSegments + 1
  const rings = g.parameters.tubularSegments
  const give = Math.min(SLACK, rest.length * 0.5)
  const ease = (s: number) => (s >= give ? 0 : 1 - (s / give) ** 2 * (3 - (2 * s) / give))
  const m = BLEND
  for (let ring = 0; ring <= rings; ring++) {
    const s = (ring / rings) * rest.length
    /* Plugged in at both ends to the same moving thing: it goes along whole. */
    const whole = a !== undefined && a === b
    const wa = a ? (whole ? 1 : ease(s)) : 0
    const wb = b && !whole ? ease(rest.length - s) : 0
    /* One ring moves as one piece: the two ends' motions, mixed. */
    for (let k = 0; k < 16; k++) {
      const still = k % 5 === 0 ? 1 : 0
      m[k] = still + (a ? wa * (a.elements[k] - still) : 0) + (b ? wb * (b.elements[k] - still) : 0)
    }
    for (let i = ring * across * 3, end = i + across * 3; i < end; i += 3) {
      const x = rest.at[i]
      const y = rest.at[i + 1]
      const z = rest.at[i + 2]
      out[i] = m[0] * x + m[4] * y + m[8] * z + m[12]
      out[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]
      out[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14]
    }
  }
  pos.needsUpdate = true
}
