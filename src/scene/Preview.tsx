/**
 * The build, to look at.
 *
 * The editor's viewport is an instrument: it snaps, wires and measures.
 * This is the same scene — the same parts, the same models, the same wires
 * and lights, drawn from the same document — with the two things a
 * conversation needs from it: you can pick a part out, and you can put it
 * somewhere else. Picking is how "this one" gets a meaning in the next
 * request; moving is the edit that is quicker to do than to describe.
 *
 * It reads the live document, so a slider in the chat that changes a
 * part changes it here as it moves.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Grid, OrbitControls } from '@react-three/drei'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { PartObject } from './PartObject'
import { Wires } from './Wires'
import { MotionRig } from './MotionRig'
import { Solder } from './Solder'
import { PortIndexProvider } from './portIndex'
import { Lights, StudioEnvironment } from './Render'
import { documentBounds } from './CameraRig'
import { useScenePalette } from './palette'
import { useDoc, useInstanceList } from '@/state/doc'
import type { ThreeEvent } from '@react-three/fiber'

export type PreviewView = '3d' | 'top' | 'front' | 'side'

const DIR: Record<PreviewView, THREE.Vector3> = {
  '3d': new THREE.Vector3(0.8, 0.62, 0.95).normalize(),
  /* Nudged off vertical: straight down the up axis has no heading, and
     orbit controls pick one at random the moment the mouse moves. */
  top: new THREE.Vector3(0.0001, 1, 0.0012).normalize(),
  front: new THREE.Vector3(0, 0.08, 1).normalize(),
  side: new THREE.Vector3(1, 0.08, 0).normalize(),
}


/**
 * Puts the whole build in frame, from the chosen side.
 *
 * Choosing a side goes straight there. A build that grows is followed: the
 * camera draws back as parts land, instead of jumping at every one.
 */
function Fit({ view, controls }: { view: PreviewView; controls: React.MutableRefObject<OrbitControlsImpl | null> }) {
  const { camera, size, invalidate } = useThree()
  const parts = useDoc((s) => s.doc.order.length)
  const shown = useRef<PreviewView | null>(null)
  const goal = useRef<{ centre: THREE.Vector3; dist: number } | null>(null)

  useFrame((_, delta) => {
    const c = controls.current
    const g = goal.current
    if (!g || !c) return
    const k = 1 - Math.exp(-Math.min(delta, 0.05) * 4.5)
    const arm = camera.position.clone().sub(c.target)
    const dist = arm.length() + (g.dist - arm.length()) * k
    c.target.lerp(g.centre, k)
    camera.position.copy(c.target).addScaledVector(arm.normalize(), dist)
    if (Math.abs(dist - g.dist) < g.dist * 0.002) goal.current = null
  })

  /* Taking hold of the view ends any move the camera was making. */
  useEffect(() => {
    const c = controls.current
    if (!c) return
    const stop = (): void => {
      goal.current = null
    }
    c.addEventListener('start', stop)
    return () => c.removeEventListener('start', stop)
  }, [controls])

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
      dist = Math.max(dist * 1.04, 40)
    }
    cam.near = Math.max(dist / 400, 1)
    cam.far = dist * 40
    cam.updateProjectionMatrix()
    const c = controls.current
    if (c && shown.current === view && cam.position.distanceTo(c.target) > 1) {
      goal.current = { centre, dist }
      invalidate()
      return
    }
    shown.current = box.isEmpty() ? null : view
    goal.current = null
    cam.position.copy(centre).addScaledVector(DIR[view], dist)
    if (c) {
      c.target.copy(centre)
      c.update()
    }
    invalidate()
  }, [view, parts, size.width, size.height, camera, controls, invalidate])
  return null
}

/**
 * Picking a part, and dragging it across the floor.
 *
 * A press selects. A press that then travels is a move: the part slides
 * on the level it was standing on, under the pointer, and the camera
 * holds still while it does. The first movement files the document as it
 * was, so the whole drag is one step of undo.
 */
function useGrab(controls: React.MutableRefObject<OrbitControlsImpl | null>) {
  const { camera, gl, raycaster } = useThree()
  return (e: ThreeEvent<PointerEvent>, id: string): void => {
    if (e.button !== 0) return
    e.stopPropagation()
    const store = useDoc.getState()
    if (e.shiftKey) store.toggleSelect(id)
    else if (!store.selection.includes(id)) store.select([id])
    const inst = store.doc.instances[id]
    if (!inst || inst.locked) return

    const level = new THREE.Plane(new THREE.Vector3(0, 1, 0), -e.point.y)
    const offset = new THREE.Vector3(e.point.x - inst.pos[0], 0, e.point.z - inst.pos[2])
    const from = { x: e.nativeEvent.clientX, y: e.nativeEvent.clientY }
    const height = inst.pos[1]
    const hit = new THREE.Vector3()
    const ndc = new THREE.Vector2()
    let moving = false

    const move = (ev: PointerEvent): void => {
      if (!moving) {
        if (Math.hypot(ev.clientX - from.x, ev.clientY - from.y) < 5) return
        moving = true
        useDoc.getState().beginEdit()
        if (controls.current) controls.current.enabled = false
        gl.domElement.style.cursor = 'grabbing'
      }
      const box = gl.domElement.getBoundingClientRect()
      ndc.set(((ev.clientX - box.left) / box.width) * 2 - 1, -((ev.clientY - box.top) / box.height) * 2 + 1)
      raycaster.setFromCamera(ndc, camera)
      if (!raycaster.ray.intersectPlane(level, hit)) return
      const round = (v: number): number => Math.round(v * 2) / 2
      useDoc.getState().moveInstance(id, [round(hit.x - offset.x), height, round(hit.z - offset.z)], false)
    }
    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      if (controls.current) controls.current.enabled = true
      gl.domElement.style.cursor = ''
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
}

function Scene({ view, light }: { view: PreviewView; light: boolean }) {
  const instances = useInstanceList()
  const selection = useDoc((s) => s.selection)
  const hovered = useDoc((s) => s.hovered)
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
  const grab = useGrab(controls)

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
          <PartObject
            key={inst.id}
            inst={inst}
            selected={selection.includes(inst.id)}
            hovered={hovered === inst.id}
            onPointerDown={grab}
          />
        ),
      )}
      <Wires />
      <MotionRig />
      <Solder />
      <Fit view={view} controls={controls} />
      <OrbitControls
        ref={controls}
        makeDefault
        enableDamping
        dampingFactor={0.12}
        autoRotate={turning && view === '3d' && !selection.length}
        autoRotateSpeed={-0.7}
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
      /* A press on nothing lets go of whatever was picked. */
      onPointerMissed={(e) => {
        if (e.button === 0) useDoc.getState().clearSelection()
      }}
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
