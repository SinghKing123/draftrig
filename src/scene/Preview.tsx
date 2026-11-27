/**
 * The build, to look at.
 *
 * The editor's viewport is an instrument: it selects, drags, snaps, wires
 * and measures. This is the same scene with all of that taken out — the
 * same parts, the same models, the same wires and lights, drawn from the
 * same document — and a camera you can turn. It exists so a conversation
 * can show what it has built without sending you to the workspace to find
 * out.
 *
 * It reads the live document, so a slider in the chat that changes a
 * part changes it here as it moves.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { Canvas, useThree } from '@react-three/fiber'
import { Grid, OrbitControls } from '@react-three/drei'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { PartObject } from './PartObject'
import { Wires } from './Wires'
import { Solder } from './Solder'
import { PortIndexProvider } from './portIndex'
import { Lights, StudioEnvironment } from './Render'
import { documentBounds } from './CameraRig'
import { useScenePalette } from './palette'
import { useDoc, useInstanceList } from '@/state/doc'

export type PreviewView = '3d' | 'top' | 'front' | 'side'

const DIR: Record<PreviewView, THREE.Vector3> = {
  '3d': new THREE.Vector3(0.8, 0.62, 0.95).normalize(),
  /* Nudged off vertical: straight down the up axis has no heading, and
     orbit controls pick one at random the moment the mouse moves. */
  top: new THREE.Vector3(0.0001, 1, 0.0012).normalize(),
  front: new THREE.Vector3(0, 0.08, 1).normalize(),
  side: new THREE.Vector3(1, 0.08, 0).normalize(),
}

const noop = (): void => {}

/** Puts the whole build in frame, from the chosen side. */
function Fit({ view, controls }: { view: PreviewView; controls: React.MutableRefObject<OrbitControlsImpl | null> }) {
  const { camera, size, invalidate } = useThree()
  const parts = useDoc((s) => s.doc.order.length)

  useEffect(() => {
    /* Hidden behind another tab: there is no picture to frame. */
    if (size.width < 2 || size.height < 2) return
    const box = documentBounds()
    const centre = new THREE.Vector3(0, 20, 0)
    const cam = camera as THREE.PerspectiveCamera
    const tanV = Math.tan((cam.fov * Math.PI) / 360)
    const tanH = tanV * (size.width / Math.max(size.height, 1))
    let dist = 400
    if (!box.isEmpty()) {
      box.getCenter(centre)
      /*
       * Fitted to the box as seen from this side, not to a sphere round
       * it. A breadboard build is long and flat, and a sphere that holds
       * it is mostly empty: framed that way the build is a third of the
       * picture.
       */
      const dir = DIR[view]
      const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize()
      const up = new THREE.Vector3().crossVectors(dir, right).normalize()
      dist = 0
      const v = new THREE.Vector3()
      for (let i = 0; i < 8; i++) {
        v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(centre)
        const depth = v.dot(dir)
        dist = Math.max(dist, depth + Math.abs(v.dot(right)) / tanH, depth + Math.abs(v.dot(up)) / tanV)
      }
      dist = Math.max(dist * 1.18, 40)
    }
    cam.position.copy(centre).addScaledVector(DIR[view], dist)
    cam.near = Math.max(dist / 400, 1)
    cam.far = dist * 40
    cam.updateProjectionMatrix()
    const c = controls.current
    if (c) {
      c.target.copy(centre)
      c.update()
    }
    invalidate()
  }, [view, parts, size.width, size.height, camera, controls, invalidate])
  return null
}

function Scene({ view, light }: { view: PreviewView; light: boolean }) {
  const instances = useInstanceList()
  const pal = useScenePalette()
  const controls = useRef<OrbitControlsImpl | null>(null)
  const floor = useMemo(() => new THREE.ShadowMaterial({ opacity: 0.28 }), [])
  /*
   * It turns slowly until you take hold of it.
   *
   * A still frame of a 3D thing reads as a picture; a slow turn says it is
   * an object, and shows the far side without being asked. The moment you
   * drag, it is yours and stays where you put it. Not for someone who has
   * asked for less motion.
   */
  const [turning, setTurning] = useState(
    () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )

  return (
    <>
      {/* On a light page the stage is a pale sweep, whatever the editor's own theme. */}
      <color attach="background" args={[light ? '#eceff3' : pal.background]} />
      <StudioEnvironment />
      <Lights />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]} receiveShadow material={floor}>
        <planeGeometry args={[40000, 40000]} />
      </mesh>
      <Grid
        position={[0, -0.1, 0]}
        args={[10, 10]}
        cellSize={10}
        sectionSize={50}
        cellThickness={0.6}
        sectionThickness={1}
        cellColor={light ? '#dde1e8' : '#252a36'}
        sectionColor={light ? '#c9cfd9' : '#2f3747'}
        fadeDistance={1400}
        fadeStrength={1.6}
        infiniteGrid
      />
      {instances.map((inst) =>
        inst.hidden ? null : (
          <PartObject key={inst.id} inst={inst} selected={false} hovered={false} onPointerDown={noop} />
        ),
      )}
      <Wires />
      <Solder />
      <Fit view={view} controls={controls} />
      <OrbitControls
        ref={controls}
        makeDefault
        enableDamping
        dampingFactor={0.12}
        autoRotate={turning && view === '3d'}
        autoRotateSpeed={0.7}
        onStart={() => setTurning(false)}
      />
    </>
  )
}

export default function Preview({
  view, onCanvas, light = false,
}: { view: PreviewView; onCanvas?: (el: HTMLCanvasElement | null) => void; light?: boolean }) {
  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      /* Kept, so the picture can be saved as an image. */
      gl={{ antialias: true, alpha: false, preserveDrawingBuffer: true }}
      camera={{ position: [300, 230, 340], fov: 36, near: 5, far: 180000 }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.NoToneMapping
        gl.shadowMap.type = THREE.PCFSoftShadowMap
        onCanvas?.(gl.domElement)
      }}
    >
      <PortIndexProvider>
        <Scene view={view} light={light} />
      </PortIndexProvider>
    </Canvas>
  )
}
