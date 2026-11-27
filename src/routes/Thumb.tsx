/**
 * A template's photograph.
 *
 * One starter build, whole, on a light studio ground, framed the same way
 * as every other: `/thumb?id=quadcopter`. tools/shoot-template-thumbs.mjs
 * photographs this page once per template into public/thumbs, and the
 * dashboard's cards show those files.
 *
 * The cards used to show pictures taken in the editor, each from its own
 * distance against black, some cropped and some missing. A row of cards
 * reads as a set only when the ground, the light and the framing are the
 * same in all of them, so they are all taken here.
 *
 * Only reachable in development. It is a tool, not part of the site.
 */

import { useLayoutEffect, useMemo } from 'react'
import * as THREE from 'three'
import { Canvas, useThree } from '@react-three/fiber'
import '@/parts/catalog'
import { STARTERS } from '@/io/starters'
import { useDoc } from '@/state/doc'
import { buildPart, instanceMatrix } from '@/parts/kernel/build'
import { getPart } from '@/parts/kernel/registry'
import { PartObject } from '@/scene/PartObject'
import { Wires } from '@/scene/Wires'
import { Solder } from '@/scene/Solder'
import { PortIndexProvider } from '@/scene/portIndex'
import { Lights, StudioEnvironment } from '@/scene/Render'

/** Where the camera stands, for the builds the usual place does not suit. */
const VIEW: Record<string, { az?: number; tilt?: number; fill?: number }> = {
  arcade: { az: 3.6, tilt: 0.42, fill: 1.05 },
  led: { fill: 1.05 },
  mcu: { fill: 1.0 },
  'lab9-blinker': { fill: 1.12 },
  'lab10-buzzer': { fill: 1.12 },
  'sound-bench': { fill: 1.12 },
  'home-theatre': { az: 0.55, tilt: 0.85 },
  'room-setup': { az: 0.75, tilt: 0.65 },
  'eight-bit': { az: 0.25, tilt: 1.0 },
  matrix: { az: 0.4, tilt: 0.9 },
  'bench-clock': { az: 0.3, tilt: 0.9 },
  'message-board': { az: 0.35, tilt: 0.3 },
  'control-cabinet': { az: -0.5, tilt: 0.32 },
  'studio-desk': { az: -0.6, tilt: 0.5 },
  'desk-setup': { az: 2.9, tilt: 0.55 },
  'ps5-stand': { az: 3.9, tilt: 0.4 },
}

const noop = (): void => {}

function Camera({ centre, size, az, tilt, fill }: { centre: THREE.Vector3; size: THREE.Vector3; az: number; tilt: number; fill: number }) {
  const { camera, size: view, invalidate } = useThree()
  useLayoutEffect(() => {
    const cam = camera as THREE.PerspectiveCamera
    const dir = new THREE.Vector3(Math.sin(az), tilt, Math.cos(az)).normalize()
    const tanV = Math.tan((cam.fov * Math.PI) / 360)
    const tanH = tanV * (view.width / Math.max(view.height, 1))
    const wide = Math.hypot(size.x, size.z) / 2
    const dist = Math.max(wide / (tanH * 0.84), (size.y / 2 + wide * tilt * 0.5) / (tanV * 0.8)) + wide * 0.35
    cam.position.copy(centre).addScaledVector(dir, dist / fill)
    cam.near = Math.max(dist / 300, 1)
    cam.far = dist * 30
    cam.lookAt(centre)
    cam.updateProjectionMatrix()
    invalidate()
  }, [camera, view.width, view.height, centre, size, az, tilt, fill, invalidate])
  return null
}

export default function Thumb() {
  const id = useMemo(() => new URLSearchParams(window.location.search).get('id') ?? 'quadcopter', [])
  const made = useMemo(() => {
    const doc = STARTERS.find((s) => s.id === id)?.build()
    if (!doc) return null
    const box = new THREE.Box3()
    for (const pid of doc.order) {
      const inst = doc.instances[pid]
      const def = inst && getPart(inst.defId)
      if (!def) continue
      const local = buildPart(def, inst.params).bbox
      if (!local.isEmpty()) box.union(local.clone().applyMatrix4(instanceMatrix(inst.pos, inst.rot)))
    }
    return { doc, centre: box.getCenter(new THREE.Vector3()), size: box.getSize(new THREE.Vector3()) }
  }, [id])

  useLayoutEffect(() => {
    if (made) useDoc.setState({ doc: made.doc })
    ;(window as unknown as { __thumb: { ids: string[] } }).__thumb = { ids: STARTERS.map((s) => s.id) }
  }, [made])

  if (!made) return null
  const v = VIEW[id] ?? {}
  const floor = new THREE.ShadowMaterial({ opacity: 0.13 })

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'radial-gradient(ellipse 80% 70% at 50% 58%, #fbfbfc 0%, #eef0f3 55%, #e1e4e9 100%)',
      }}
    >
      <Canvas
        shadows
        dpr={[1, 3]}
        gl={{ antialias: true, alpha: true, preserveDrawingBuffer: true }}
        camera={{ position: [300, 230, 340], fov: 28, near: 5, far: 180000 }}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.NoToneMapping
          gl.shadowMap.type = THREE.PCFSoftShadowMap
          gl.setClearColor(0x000000, 0)
        }}
      >
        <PortIndexProvider>
          <StudioEnvironment />
          <Lights />
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]} receiveShadow material={floor}>
            <planeGeometry args={[60000, 60000]} />
          </mesh>
          {made.doc.order.map((pid) => {
            const inst = made.doc.instances[pid]
            if (!inst || inst.hidden) return null
            return <PartObject key={pid} inst={inst} selected={false} hovered={false} onPointerDown={noop} />
          })}
          <Wires />
          <Solder />
          <Camera centre={made.centre} size={made.size} az={v.az ?? 0.65} tilt={v.tilt ?? 0.55} fill={v.fill ?? 1.32} />
        </PortIndexProvider>
      </Canvas>
    </div>
  )
}
