/**
 * The advert, as a page.
 *
 * Vertical films of builds assembling themselves: parts arrive one after
 * another, the wiring runs, the camera drifts round. No words until the
 * name at the end. There are several cuts, each a different set of
 * builds, chosen with `?cut=`. It is filmed from this page by
 * tools/make-reel.mjs, one frame at a time, so the picture is the
 * product's own renderer drawing the product's own starter builds.
 *
 * Everything on screen is a function of one number, the frame. There is
 * no clock here: the recorder asks for frame 212, waits for it to be
 * drawn and photographs it, which is why the film is smooth however long
 * a frame takes to render.
 *
 * Only reachable in development. It is a tool, not part of the site.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { Canvas, useThree } from '@react-three/fiber'
import '@/parts/catalog'
import { STARTERS } from '@/io/starters'
import { useDoc, type Doc } from '@/state/doc'
import { buildPart, instanceMatrix } from '@/parts/kernel/build'
import { getPart } from '@/parts/kernel/registry'
import { PartObject } from '@/scene/PartObject'
import { Wires } from '@/scene/Wires'
import { Solder } from '@/scene/Solder'
import { PortIndexProvider } from '@/scene/portIndex'
import { Lights, StudioEnvironment } from '@/scene/Render'
import { Wordmark } from '@/ui/Logo'
import '@/styles/reel.css'

const FPS = 30

export interface Shot {
  starter: string
  /** Where the camera starts, radians round the build, and how far it drifts. */
  from: number
  sweep: number
  /** Height of the camera above the build, as a slope. */
  tilt: number
}

export const shot = (starter: string, from: number, tilt: number, sweep = 1.1): Shot => ({ starter, from, sweep, tilt })

/** Frames each build is on screen for, and the name at the end. */
export const EACH = 132
const END = 54

const CUTS: Record<string, Shot[]> = {
  a: [shot('studio-desk', -0.7, 0.5), shot('quadcopter', 2.2, 0.75), shot('eight-bit', 0.1, 0.95)],
  b: [shot('arcade', 3.2, 0.42), shot('control-stack', -0.9, 0.42), shot('home-theatre', 0.35, 0.8)],
}

const clamp = (v: number): number => Math.min(1, Math.max(0, v))
export const easeOut = (t: number): number => 1 - Math.pow(1 - clamp(t), 3)
export const easeInOut = (t: number): number => {
  const c = clamp(t)
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2
}
/** Past the mark and back: a part that lands, rather than one that stops. */
const land = (t: number): number => {
  const c = clamp(t)
  const k = 1.5
  return 1 + (k + 1) * Math.pow(c - 1, 3) + k * Math.pow(c - 1, 2)
}

export interface Prepared {
  shot: Shot
  doc: Doc
  /** Parts in the order they arrive: from the ground up. */
  order: string[]
  centre: THREE.Vector3
  size: THREE.Vector3
  start: number
}

/** Builds, measured and put in the order their parts arrive. */
export function prepareShots(shots: Shot[]): Prepared[] {
  return shots.map((s, i) => {
    const doc = STARTERS.find((x) => x.id === s.starter)!.build()
    const box = new THREE.Box3()
    const base = new Map<string, number>()
    for (const id of doc.order) {
      const inst = doc.instances[id]
      const def = inst && getPart(inst.defId)
      if (!def) continue
      const local = buildPart(def, inst.params).bbox
      if (local.isEmpty()) continue
      const world = local.clone().applyMatrix4(instanceMatrix(inst.pos, inst.rot))
      box.union(world)
      /* Big things first among things at the same height: the desk before
         what stands on it. */
      base.set(id, world.min.y - world.getSize(new THREE.Vector3()).length() * 0.02)
    }
    const order = [...doc.order].sort((p, q) => (base.get(p) ?? 0) - (base.get(q) ?? 0))
    return { shot: s, doc, order, centre: box.getCenter(new THREE.Vector3()), size: box.getSize(new THREE.Vector3()), start: i * EACH }
  })
}

/* Parts take the first stretch of a shot, wires the next, then it holds. */
export const PARTS_UNTIL = 0.5
export const WIRES_UNTIL = 0.8
/** Frames a part takes to land. */
const FALL = 12

function Camera({ p, local }: { p: Prepared; local: number }) {
  const { camera, size, invalidate } = useThree()
  useLayoutEffect(() => {
    const cam = camera as THREE.PerspectiveCamera
    const t = local / EACH
    const az = p.shot.from + p.shot.sweep * easeInOut(t * 0.5 + 0.25)
    const dir = new THREE.Vector3(Math.sin(az), p.shot.tilt, Math.cos(az)).normalize()
    const tanV = Math.tan((cam.fov * Math.PI) / 360)
    const tanH = tanV * (size.width / Math.max(size.height, 1))
    /* The build has to fit a tall frame from any side it is seen from, so
       it is fitted to its widest footprint rather than refitted as it turns. */
    const wide = Math.hypot(p.size.x, p.size.z) / 2
    const dist = Math.max(wide / (tanH * 0.9), (p.size.y / 2 + wide * p.shot.tilt * 0.5) / (tanV * 0.7)) + wide * 0.35
    /* It closes in as the build fills out. */
    const pull = 1.3 - 0.3 * easeOut(t / 0.85)
    cam.position.copy(p.centre).addScaledVector(dir, dist * pull)
    cam.near = Math.max(dist / 300, 1)
    cam.far = dist * 30
    cam.lookAt(p.centre)
    cam.updateProjectionMatrix()
    invalidate()
  }, [camera, size.width, size.height, p, local, invalidate])
  return null
}

const noop = (): void => {}

export function Stage({ p, local }: { p: Prepared; local: number }) {
  const n = p.order.length
  const t = local / EACH
  const floor = useMemo(() => new THREE.ShadowMaterial({ opacity: 0.26 }), [])
  const drop = Math.max(p.size.y, Math.hypot(p.size.x, p.size.z) * 0.4) * 0.3

  return (
    <>
      <StudioEnvironment />
      <Lights />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]} receiveShadow material={floor}>
        <planeGeometry args={[60000, 60000]} />
      </mesh>
      {p.order.map((id, i) => {
        const inst = p.doc.instances[id]
        /* Evenly through the stretch, so a build of eighty parts and one of
           twenty take the same time and feel different. */
        const k = (local - (i / Math.max(n, 1)) * PARTS_UNTIL * EACH) / FALL
        if (!inst || inst.hidden || k <= 0) return null
        if (k >= 1) return <PartObject key={id} inst={inst} selected={false} hovered={false} onPointerDown={noop} />
        /* It grows from nothing as it comes down onto its place. */
        const s = 0.4 + 0.6 * land(k)
        const [x, y, z] = inst.pos
        return (
          <group key={id} position={[x, y + (1 - easeOut(k)) * drop, z]} scale={s}>
            <group position={[-x, -y, -z]}>
              <PartObject inst={inst} selected={false} hovered={false} onPointerDown={noop} />
            </group>
          </group>
        )
      })}
      {t > PARTS_UNTIL ? <Wires /> : null}
      {t > PARTS_UNTIL ? <Solder /> : null}
      <Camera p={p} local={local} />
    </>
  )
}

export default function Reel() {
  const cutName = useMemo(() => new URLSearchParams(window.location.search).get('cut') ?? 'a', [])
  const shots = useMemo(() => prepareShots(CUTS[cutName] ?? CUTS.a), [cutName])
  const TOTAL = shots.length * EACH + END
  const [frame, setFrame] = useState(0)

  const body = shots.length * EACH
  const end = frame - body
  const at = Math.min(shots.length - 1, Math.floor(frame / EACH))
  const local = end >= 0 ? EACH - 1 : frame - at * EACH
  const p = shots[at]
  const t = local / EACH
  const m = p.doc.connectionOrder.length
  const wired = Math.round(m * easeInOut((t - PARTS_UNTIL) / (WIRES_UNTIL - PARTS_UNTIL)))

  /*
   * The wiring is drawn by the editor's own wire renderer, which reads the
   * document. So the document in the store is the build so far: every
   * part (a wire needs both its ends) and the wires that have been run.
   */
  useLayoutEffect(() => {
    const keep = p.doc.connectionOrder.slice(0, wired)
    const connections: Doc['connections'] = {}
    for (const id of keep) connections[id] = p.doc.connections[id]
    useDoc.setState({ doc: { ...p.doc, connections, connectionOrder: keep } })
  }, [p, wired])

  /* The recorder's handle: draw this frame, and say when it is on screen. */
  const playing = useRef(true)
  useEffect(() => {
    const api = {
      total: TOTAL,
      fps: FPS,
      seek: (f: number) =>
        new Promise<void>((resolve) => {
          playing.current = false
          setFrame(Math.max(0, Math.min(TOTAL - 1, f)))
          requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
        }),
    }
    ;(window as unknown as { __reel: typeof api }).__reel = api
    /* Opened by hand, it plays, so it can be looked at without recording. */
    const id = window.setInterval(() => {
      if (playing.current) setFrame((f) => (f + 1) % TOTAL)
    }, 1000 / FPS)
    return () => window.clearInterval(id)
  }, [TOTAL])

  /* Each build fades up and, at the last moment, away to the next. */
  const cut = end >= 0 ? 0 : Math.min(easeOut(local / 8), easeOut((EACH - local) / 6))
  const ending = end >= 0 ? easeInOut(end / 14) : 0

  return (
    <div className="reel">
      <div className="reel-stage" style={{ opacity: cut }}>
        <Canvas
          shadows
          dpr={[1, 3]}
          gl={{ antialias: true, alpha: true, preserveDrawingBuffer: true }}
          camera={{ position: [300, 230, 340], fov: 26, near: 5, far: 180000 }}
          onCreated={({ gl }) => {
            gl.toneMapping = THREE.NoToneMapping
            gl.shadowMap.type = THREE.PCFSoftShadowMap
            gl.setClearColor(0x000000, 0)
          }}
        >
          <PortIndexProvider>
            <Stage p={p} local={local} />
          </PortIndexProvider>
        </Canvas>
      </div>

      {end >= 0 ? (
        <div className="reel-end" style={{ opacity: ending, transform: `scale(${0.94 + 0.06 * ending})` }}>
          <Wordmark size={76} onDark />
        </div>
      ) : null}
    </div>
  )
}
