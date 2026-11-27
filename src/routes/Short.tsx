/**
 * A short film for Reels: what happens to an LED wired straight to a 9 V
 * battery, and what a resistor does about it. Development only, filmed by
 * tools/make-reel.mjs with REEL_URL pointed at /short.
 *
 * The form is the one explainer shorts use: a question in the first
 * second, a cut every two or three, the camera close enough to see the
 * thing happen, and the narration on screen three words at a time.
 *
 * Every value on screen is a function of the frame number, so the film
 * is identical however slowly it is rendered.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { Canvas, useThree } from '@react-three/fiber'
import { Bloom, EffectComposer, ToneMapping, Vignette } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import { StudioEnvironment } from '@/scene/Render'
import { Wordmark } from '@/ui/Logo'
import '@/styles/short.css'

const FPS = 30
const TOTAL = 700

/* The cuts. */
const T = { touch: 72, meter: 150, inside: 240, pop: 345, fix: 400, drop: 415, again: 500, card: 590, name: 645 }

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const ease = (t: number) => {
  const k = clamp(t)
  return k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2
}
const out = (t: number) => 1 - Math.pow(1 - clamp(t), 3)
const mix = (a: number, b: number, t: number) => a + (b - a) * t
/** The same noise every time. */
const rnd = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

/* ------------------------------------------------------------------ */
/* What is happening at frame f                                         */
/* ------------------------------------------------------------------ */

const PITCH = 0.254 // a breadboard hole, in centimetres
const BOARD_Y = 0.85
const LED = new THREE.Vector3(-PITCH / 2, BOARD_Y + 0.5, -2 * PITCH)
const DIE = LED.clone().add(new THREE.Vector3(-0.07, 0.53, 0))

function state(f: number) {
  const second = f >= T.fix
  /** 1 with the clip in the air, 0 with it on the terminal. */
  const lift = f < 60 ? 1 : f < T.touch ? 1 - ease((f - 60) / 12) : f < T.fix ? 0 : f < 485 ? 1 : f < T.again ? 1 - ease((f - 485) / 15) : 0
  const live = lift === 0 && (f < T.pop || second)
  const heat = second ? 0 : clamp((f - T.meter) / (T.pop - T.meter))
  const dead = f >= T.pop && !second
  const flicker = heat > 0.55 ? (rnd(f) - 0.5) * heat * 0.9 : 0
  const glow = !live ? 0 : second ? 0.8 * out((f - T.again) / 10) : 1.5 * out((f - T.touch) / 4) + heat * 1.6 + flicker
  const milliamps = second
    ? 15 * out((f - T.again) / 16)
    : live
      ? 423 * out((f - T.touch) / 40) + (f > 120 ? (rnd(f * 3) - 0.5) * 14 : 0)
      : 0
  return { second, lift, live, heat, dead, glow, milliamps, flash: clamp(1 - (f - T.pop) / 7) * (f >= T.pop ? 1 : 0) }
}

/** How far along the wire the current has carried a dot, by frame. */
const PHASE = (() => {
  const a = new Float32Array(TOTAL + 1)
  for (let f = 0; f < TOTAL; f++) {
    const s = state(f)
    a[f + 1] = a[f] + (s.live ? (s.second ? 0.0035 : 0.022) : 0)
  }
  return a
})()

/* ------------------------------------------------------------------ */
/* Camera                                                               */
/* ------------------------------------------------------------------ */

type V3 = [number, number, number]
interface Shot { from: number; a: V3; b: V3; ta: V3; tb?: V3; fov: number }

const led: V3 = [LED.x, LED.y + 0.42, LED.z]
const SHOTS: Shot[] = [
  { from: 0, a: [7.5, 11, 13.5], b: [6.2, 9.4, 11.6], ta: [0.2, 0.6, -2.8], fov: 34 },
  { from: T.touch + 3, a: [3.3, 3.7, 4.3], b: [2.6, 3.2, 3.4], ta: led, fov: 34 },
  { from: T.meter, a: [6.6, 2.9, 1.6], b: [5.6, 2.5, 0.7], ta: [0.3, 0.5, -2.6], fov: 34 },
  { from: T.inside, a: [LED.x + 0.95, LED.y + 0.8, LED.z + 1.35], b: [LED.x + 0.5, LED.y + 0.64, LED.z + 0.8], ta: [DIE.x + 0.06, DIE.y + 0.02, DIE.z], fov: 30 },
  { from: T.pop + 12, a: [3.4, 3.6, 4.3], b: [3.8, 4.0, 4.8], ta: [led[0], led[1] + 0.35, led[2]], fov: 34 },
  { from: T.fix, a: [5.0, 4.6, 3.6], b: [4.2, 3.9, 2.9], ta: [0.7, 1.0, -0.75], fov: 34 },
  { from: T.again, a: [5.6, 5.6, 6.6], b: [4.4, 4.6, 5.3], ta: [0.25, 1.2, -0.9], fov: 34 },
]

function shotAt(f: number) {
  let i = 0
  for (let k = 0; k < SHOTS.length; k++) if (f >= SHOTS[k].from) i = k
  const s = SHOTS[i]
  const end = SHOTS[i + 1]?.from ?? TOTAL
  return { s, t: (f - s.from) / (end - s.from) }
}

function Camera({ f }: { f: number }) {
  const { camera, invalidate } = useThree()
  useLayoutEffect(() => {
    const cam = camera as THREE.PerspectiveCamera
    const { s, t } = shotAt(f)
    const k = t * 0.85 + 0.15 * ease(t)
    cam.position.set(mix(s.a[0], s.b[0], k), mix(s.a[1], s.b[1], k), mix(s.a[2], s.b[2], k))
    const tb = s.tb ?? s.ta
    const target = new THREE.Vector3(mix(s.ta[0], tb[0], k), mix(s.ta[1], tb[1], k), mix(s.ta[2], tb[2], k))
    /* The pop knocks the camera. */
    const kick = clamp(1 - (f - T.pop) / 10) * (f >= T.pop && f < T.pop + 10 ? 1 : 0)
    if (kick) target.add(new THREE.Vector3((rnd(f) - 0.5) * 0.06 * kick, (rnd(f + 9) - 0.5) * 0.06 * kick, 0))
    cam.fov = s.fov
    cam.near = 0.02
    cam.far = 200
    cam.lookAt(target)
    cam.updateProjectionMatrix()
    invalidate()
  }, [camera, f, invalidate])
  return null
}

/* ------------------------------------------------------------------ */
/* Textures                                                             */
/* ------------------------------------------------------------------ */

function canvas(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const el = document.createElement('canvas')
  el.width = w
  el.height = h
  draw(el.getContext('2d')!)
  const tex = new THREE.CanvasTexture(el)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

const wood = () => {
  const tex = canvas(1024, 1024, (c) => {
    c.fillStyle = '#6b4a31'
    c.fillRect(0, 0, 1024, 1024)
    for (let i = 0; i < 520; i++) {
      const y = rnd(i) * 1024
      c.strokeStyle = `rgba(${rnd(i + 1) > 0.5 ? '38,22,12' : '150,108,72'},${0.05 + rnd(i + 2) * 0.13})`
      c.lineWidth = 0.6 + rnd(i + 3) * 2.4
      c.beginPath()
      c.moveTo(0, y)
      for (let x = 0; x <= 1024; x += 64) c.lineTo(x, y + Math.sin(x * 0.006 + i) * 5)
      c.stroke()
    }
  })
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(3, 3)
  return tex
}

const BW = 4.6
const BD = 4.3
const holes = () =>
  canvas(1104, 1032, (c) => {
    const px = 240
    c.fillStyle = '#f1efe9'
    c.fillRect(0, 0, 1104, 1032)
    c.fillStyle = '#dcd9d1'
    c.fillRect(0, 1032 / 2 - 0.19 * px, 1104, 0.38 * px)
    for (let k = -8; k <= 8; k++)
      for (let r = 2; r <= 6; r++)
        for (const side of [-1, 1]) {
          const x = 1104 / 2 + k * PITCH * px
          const y = 1032 / 2 + side * r * PITCH * px
          c.fillStyle = '#2a2a2c'
          c.fillRect(x - 13, y - 13, 26, 26)
          c.fillStyle = '#55565a'
          c.fillRect(x - 13, y - 13, 26, 5)
        }
    for (const side of [-1, 1]) {
      c.fillStyle = side < 0 ? '#c8372c' : '#2d5fc4'
      c.fillRect(40, 1032 / 2 + side * 7.6 * PITCH * px - 3, 1024, 6)
    }
  })

const soft = (rgb: string) =>
  canvas(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64)
    g.addColorStop(0, `rgba(${rgb},1)`)
    g.addColorStop(0.35, `rgba(${rgb},0.45)`)
    g.addColorStop(1, `rgba(${rgb},0)`)
    c.fillStyle = g
    c.fillRect(0, 0, 128, 128)
  })

/* ------------------------------------------------------------------ */
/* The props                                                            */
/* ------------------------------------------------------------------ */

function Desk() {
  const map = useMemo(wood, [])
  return (
    <mesh rotation-x={-Math.PI / 2} receiveShadow>
      <planeGeometry args={[90, 90]} />
      <meshStandardMaterial map={map} roughness={0.5} metalness={0} />
    </mesh>
  )
}

/** Out-of-focus lamps a long way behind, which is most of what makes a
    close-up look like it was shot in a room. */
function Room() {
  const lamps = useMemo(
    () =>
      Array.from({ length: 16 }, (_, i) => ({
        p: [(rnd(i) - 0.5) * 60, 3 + rnd(i + 5) * 16, -34 - rnd(i + 9) * 14] as V3,
        r: 0.35 + rnd(i + 2) * 0.6,
        c: ['#ffb46b', '#ffd9a8', '#7fb2ff', '#ff8a5c'][i % 4],
      })),
    [],
  )
  return (
    <>
      {lamps.map((l, i) => (
        <mesh key={i} position={l.p}>
          <sphereGeometry args={[l.r, 16, 12]} />
          <meshBasicMaterial color={l.c} toneMapped={false} />
        </mesh>
      ))}
      {/* the same lamps on the near side, for the shots that look that way */}
      {lamps.slice(0, 9).map((l, i) => (
        <mesh key={`n${i}`} position={[-30 - rnd(i) * 10, l.p[1], (rnd(i + 3) - 0.5) * 50]}>
          <sphereGeometry args={[l.r, 16, 12]} />
          <meshBasicMaterial color={l.c} toneMapped={false} />
        </mesh>
      ))}
    </>
  )
}

const TERM_Z = -3.45
const POS: V3 = [0.95, 0.85, TERM_Z]
const NEG: V3 = [-0.35, 0.85, TERM_Z]

function Battery() {
  return (
    <group position={[0.3, 0.85, -6.0]}>
      <mesh castShadow position={[0, 0, 0.9]}>
        <boxGeometry args={[2.6, 1.7, 3.0]} />
        <meshStandardMaterial color="#141416" roughness={0.35} metalness={0.5} />
      </mesh>
      <mesh castShadow position={[0, 0, -1.5]}>
        <boxGeometry args={[2.6, 1.7, 1.8]} />
        <meshStandardMaterial color="#c9772a" roughness={0.3} metalness={0.75} />
      </mesh>
      <mesh position={[0, 0, 2.41]}>
        <boxGeometry args={[2.5, 1.6, 0.03]} />
        <meshStandardMaterial color="#2a2a2e" roughness={0.6} />
      </mesh>
      {/* + is the small round stud, − the wide crown */}
      <mesh castShadow position={[0.65, 0, 2.52]} rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[0.27, 0.27, 0.22, 24]} />
        <meshStandardMaterial color="#d9dbe0" roughness={0.22} metalness={1} />
      </mesh>
      <mesh castShadow position={[-0.65, 0, 2.52]} rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[0.4, 0.36, 0.22, 6]} />
        <meshStandardMaterial color="#d9dbe0" roughness={0.22} metalness={1} />
      </mesh>
    </group>
  )
}

function Board() {
  const map = useMemo(holes, [])
  return (
    <group>
      <mesh castShadow receiveShadow position={[0, BOARD_Y / 2, 0]}>
        <boxGeometry args={[BW, BOARD_Y, BD]} />
        <meshStandardMaterial color="#ece9e2" roughness={0.6} />
      </mesh>
      <mesh receiveShadow position={[0, BOARD_Y + 0.002, 0]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[BW, BD]} />
        <meshStandardMaterial map={map} roughness={0.6} />
      </mesh>
    </group>
  )
}

/** A wire from a battery terminal to a hole in the board, with a clip
    on the battery end that can be lifted off. */
function Wire({ color, term, hole, lift, side }: { color: string; term: V3; hole: V3; lift: number; side: number }) {
  const { geo, clip } = useMemo(() => {
    const start = new THREE.Vector3(term[0] + side * 0.5 * lift, term[1] + 1.1 * lift, term[2] + 0.75 * lift + 0.12)
    const pts = [
      start,
      new THREE.Vector3(term[0] + side * 0.25, mix(0.5, 1.0, lift), term[2] + 0.75),
      new THREE.Vector3(term[0] + side * 0.55, 0.11, term[2] + 1.25),
      new THREE.Vector3(mix(term[0], hole[0], 0.6) + side * 0.5, 0.11, mix(term[2], hole[2], 0.55)),
      new THREE.Vector3(hole[0] + side * 0.12, 0.6, hole[2] - 0.75),
      new THREE.Vector3(hole[0], BOARD_Y + 0.62, hole[2] - 0.2),
      new THREE.Vector3(hole[0], BOARD_Y + 0.3, hole[2]),
      new THREE.Vector3(hole[0], BOARD_Y - 0.1, hole[2]),
    ]
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal')
    return { geo: new THREE.TubeGeometry(curve, 110, 0.062, 12), clip: start }
  }, [term, hole, lift, side])
  useEffect(() => () => geo.dispose(), [geo])
  return (
    <>
      <mesh geometry={geo} castShadow>
        <meshStandardMaterial color={color} roughness={0.42} />
      </mesh>
      <mesh position={clip} castShadow rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[0.2, 0.2, 0.3, 16]} />
        <meshStandardMaterial color="#c9ccd2" roughness={0.25} metalness={1} />
      </mesh>
    </>
  )
}

function curveOf(term: V3, hole: V3, side: number) {
  return new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(term[0], term[1], term[2] + 0.12),
      new THREE.Vector3(term[0] + side * 0.25, 0.5, term[2] + 0.75),
      new THREE.Vector3(term[0] + side * 0.55, 0.11, term[2] + 1.25),
      new THREE.Vector3(mix(term[0], hole[0], 0.6) + side * 0.5, 0.11, mix(term[2], hole[2], 0.55)),
      new THREE.Vector3(hole[0] + side * 0.12, 0.6, hole[2] - 0.75),
      new THREE.Vector3(hole[0], BOARD_Y + 0.62, hole[2] - 0.2),
      new THREE.Vector3(hole[0], BOARD_Y + 0.3, hole[2]),
    ],
    false,
    'centripetal',
  )
}

/** The current, drawn the way a diagram draws it: dots along the wire. */
function Current({ term, hole, side, phase, on, back, tex }: { term: V3; hole: V3; side: number; phase: number; on: boolean; back?: boolean; tex: THREE.Texture }) {
  const curve = useMemo(() => curveOf(term, hole, side), [term, hole, side])
  if (!on) return null
  const N = 18
  return (
    <>
      {Array.from({ length: N }, (_, i) => {
        let t = (i / N + phase) % 1
        if (back) t = 1 - t
        const p = curve.getPointAt(t)
        return (
          <sprite key={i} position={[p.x, p.y + 0.02, p.z]} scale={0.2} renderOrder={5}>
            <spriteMaterial map={tex} transparent depthTest={false} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
          </sprite>
        )
      })}
    </>
  )
}

/** 470 Ω: yellow, violet, brown, and gold for the tolerance. */
function Resistor({ y }: { y: number }) {
  const z = -3 * PITCH
  const x0 = 0
  const x1 = 6 * PITCH
  const mid = (x0 + x1) / 2
  const up = BOARD_Y + 0.3 + y
  const bands: [number, string][] = [[-0.2, '#e8c21a'], [-0.09, '#7a3fb8'], [0.02, '#6b3a1e'], [0.2, '#c9a544']]
  return (
    <group>
      {[x0, x1].map((x) => (
        <mesh key={x} position={[x, up - 0.2, z]} castShadow>
          <cylinderGeometry args={[0.022, 0.022, 0.42, 8]} />
          <meshStandardMaterial color="#c9ccd2" roughness={0.3} metalness={1} />
        </mesh>
      ))}
      <mesh position={[mid, up, z]} rotation-z={Math.PI / 2} castShadow>
        <cylinderGeometry args={[0.022, 0.022, x1 - x0, 8]} />
        <meshStandardMaterial color="#c9ccd2" roughness={0.3} metalness={1} />
      </mesh>
      <mesh position={[mid, up, z]} rotation-z={Math.PI / 2} castShadow>
        <capsuleGeometry args={[0.105, 0.42, 8, 20]} />
        <meshStandardMaterial color="#d8c59a" roughness={0.45} />
      </mesh>
      {bands.map(([dx, c]) => (
        <mesh key={dx} position={[mid + dx, up, z]} rotation-z={Math.PI / 2}>
          <cylinderGeometry args={[0.108, 0.108, 0.05, 20]} />
          <meshStandardMaterial color={c} roughness={0.4} metalness={c === '#c9a544' ? 0.8 : 0} />
        </mesh>
      ))}
    </group>
  )
}

function Led({ f, glowTex, smokeTex }: { f: number; glowTex: THREE.Texture; smokeTex: THREE.Texture }) {
  const s = state(f)
  const macro = f >= T.inside && f < T.pop + 12
  const hot = new THREE.Color('#ff2a1c').lerp(new THREE.Color('#ffd9a0'), s.heat * 0.85)
  const body = s.dead ? new THREE.Color('#3a1512') : new THREE.Color('#e01e1e')
  const metal = <meshStandardMaterial color="#b9bcc4" roughness={0.3} metalness={1} />
  const dieGlow = s.dead ? 0 : s.second ? s.glow * 2.5 : s.live ? 1.6 + s.heat * 5 : 0
  const wireGlow = s.live && !s.second ? s.heat * s.heat * 4 : 0

  const bond = useMemo(() => {
    const c = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-0.07, 0.545, 0), new THREE.Vector3(0.01, 0.66, 0), new THREE.Vector3(0.09, 0.52, 0))
    return {
      whole: new THREE.TubeGeometry(c, 30, 0.0045, 6),
      a: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(c.getPoints(30).slice(0, 10)), 12, 0.0045, 6),
      b: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(c.getPoints(30).slice(22)), 12, 0.0045, 6),
    }
  }, [])
  const bondMat = <meshStandardMaterial color="#e2b64a" roughness={0.3} metalness={1} emissive="#ff9a3c" emissiveIntensity={wireGlow} toneMapped={false} />

  return (
    <group position={LED}>
      {/* legs: cathode is the short one, and sits under the big anvil */}
      {[-PITCH / 2, PITCH / 2].map((x) => (
        <mesh key={x} position={[x, -0.3, 0]} castShadow>
          <boxGeometry args={[0.045, 0.75, 0.045]} />
          {metal}
        </mesh>
      ))}
      {/* anvil with its cup, and the post */}
      <mesh position={[-0.085, 0.28, 0]}>
        <boxGeometry args={[0.15, 0.46, 0.09]} />
        {metal}
      </mesh>
      <mesh position={[0.105, 0.3, 0]}>
        <boxGeometry args={[0.06, 0.44, 0.07]} />
        {metal}
      </mesh>
      {/* the die */}
      <mesh position={[-0.07, 0.527, 0]}>
        <boxGeometry args={[0.034, 0.034, 0.034]} />
        <meshStandardMaterial color={s.dead ? '#141010' : '#ffb27a'} emissive={hot} emissiveIntensity={dieGlow} toneMapped={false} />
      </mesh>
      {s.dead ? (
        <>
          <mesh geometry={bond.a}>{bondMat}</mesh>
          <mesh geometry={bond.b}>{bondMat}</mesh>
        </>
      ) : (
        <mesh geometry={bond.whole}>{bondMat}</mesh>
      )}

      {/* the lens */}
      <group renderOrder={3}>
        <mesh position={[0, 0.05, 0]}>
          <cylinderGeometry args={[0.29, 0.29, 0.1, 40]} />
          <meshPhysicalMaterial color={body} transparent opacity={macro ? 0.3 : 0.62} roughness={0.35} emissive={hot} emissiveIntensity={s.glow * 0.3} depthWrite={false} />
        </mesh>
        <mesh position={[0, 0.35, 0]}>
          <cylinderGeometry args={[0.25, 0.25, 0.5, 40, 1, true]} />
          <meshPhysicalMaterial color={body} transparent opacity={macro ? 0.2 : 0.55} roughness={0.08} clearcoat={1} emissive={hot} emissiveIntensity={s.glow * (macro ? 0.06 : 0.55)} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
        <mesh position={[0, 0.6, 0]}>
          <sphereGeometry args={[0.25, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2]} />
          <meshPhysicalMaterial color={body} transparent opacity={macro ? 0.2 : 0.55} roughness={0.08} clearcoat={1} emissive={hot} emissiveIntensity={s.glow * (macro ? 0.06 : 0.55)} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      </group>

      {/* the light it throws */}
      {s.glow > 0 && (
        <>
          <sprite position={[0, 0.5, 0]} scale={(macro ? 0.4 : 1.3) + s.glow * (macro ? 0.2 : 1.1)} renderOrder={6}>
            <spriteMaterial map={glowTex} color={hot} transparent opacity={clamp(s.glow * (macro ? 0.07 : 0.3))} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
          </sprite>
          <pointLight position={[0, 0.6, 0]} color={hot} intensity={s.glow * 2.2} distance={9} decay={2} />
        </>
      )}
      {s.flash > 0 && (
        <sprite position={[-0.07, 0.53, 0]} scale={0.6 + s.flash * 3.4} renderOrder={7}>
          <spriteMaterial map={glowTex} color="#fff3d6" transparent opacity={s.flash} depthWrite={false} depthTest={false} blending={THREE.AdditiveBlending} toneMapped={false} />
        </sprite>
      )}
      {/* smoke */}
      {s.dead &&
        Array.from({ length: 12 }, (_, i) => {
          const age = f - T.pop - i * 3
          if (age < 0 || age > 50) return null
          const k = age / 50
          return (
            <sprite key={i} position={[(rnd(i) - 0.5) * 0.25 + Math.sin(age * 0.12 + i) * 0.1 * k, 0.75 + k * 1.5, (rnd(i + 4) - 0.5) * 0.2]} scale={0.3 + k * 0.95} renderOrder={8}>
              <spriteMaterial map={smokeTex} transparent opacity={0.36 * (1 - k) * clamp(age / 5)} depthWrite={false} />
            </sprite>
          )
        })}
    </group>
  )
}

function Scene({ f }: { f: number }) {
  const s = state(f)
  const glowTex = useMemo(() => soft('255,255,255'), [])
  const dotTex = useMemo(() => soft('255,214,90'), [])
  const smokeTex = useMemo(() => soft('190,190,196'), [])
  const anode: V3 = [s.second ? 6 * PITCH : 0, BOARD_Y, -6 * PITCH]
  const cathode: V3 = [-PITCH, BOARD_Y, -6 * PITCH]
  const phase = PHASE[f]
  const drop = s.second ? 1.6 * (1 - out((f - T.drop) / 16)) : 0
  const { scene } = useThree()
  useEffect(() => {
    scene.environmentIntensity = 0.55
  }, [scene])

  return (
    <>
      <color attach="background" args={['#0d0f14']} />
      <fog attach="fog" args={['#0d0f14', 30, 75]} />
      <StudioEnvironment />
      <ambientLight intensity={0.16} />
      <directionalLight
        position={[7, 11, 6]}
        intensity={1.7}
        color="#fff1dc"
        castShadow
        shadow-mapSize={[4096, 4096]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.01}
        shadow-camera-left={-9}
        shadow-camera-right={9}
        shadow-camera-top={9}
        shadow-camera-bottom={-9}
        shadow-camera-near={1}
        shadow-camera-far={40}
      />
      <directionalLight position={[-8, 5, -7]} intensity={1.1} color="#7fa8ff" />
      <Camera f={f} />
      <Desk />
      <Room />
      <Battery />
      <Board />
      <Wire color="#cf2a22" term={POS} hole={anode} lift={s.lift} side={1} />
      <Wire color="#16171a" term={NEG} hole={cathode} lift={0} side={-1} />
      <Current term={NEG} hole={cathode} side={-1} phase={phase} on={s.live} tex={dotTex} />
      <Current term={POS} hole={anode} side={1} phase={phase} on={s.live} back tex={dotTex} />
      {s.second && f >= T.drop && <Resistor y={drop} />}
      <Led f={f} glowTex={glowTex} smokeTex={smokeTex} />

      <EffectComposer multisampling={8}>
        <Bloom intensity={0.55} luminanceThreshold={0.9} luminanceSmoothing={0.2} mipmapBlur radius={0.75} />
        <Vignette offset={0.22} darkness={0.72} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      </EffectComposer>
    </>
  )
}

/* ------------------------------------------------------------------ */
/* The words                                                            */
/* ------------------------------------------------------------------ */

/** [from, to, the words three at a time]. *stars* mark the word to hit. */
const LINES: [number, number, string[]][] = [
  [4, T.touch + 3, ['What happens if', 'you wire an LED', 'straight to a', '*9V battery?*']],
  [T.touch + 3, T.meter, ['It lights up.', '*Really* bright.', 'For about', '*a second.*']],
  [T.meter, T.inside, ['Nothing limits', 'the current,', 'so it pulls', '*20 times*', "what it's rated for."]],
  [T.inside, T.pop, ['Inside, a chip', 'the size of', '*a grain of sand*', 'gets hotter', 'and hotter', 'and hotter...']],
  [T.pop, T.fix, ['*Pop.*', "It's dead."]],
  [T.fix, T.again, ['The fix?', 'One resistor.', 'It costs about', '*one cent.*']],
  [T.again, T.card, ['Now only', '*15 milliamps*', 'gets through,', 'and it just', '*glows.*']],
  [T.card, T.name, ['Test your circuit', 'before you', '*build it.*']],
]

function Words({ f }: { f: number }) {
  const line = LINES.find(([a, b]) => f >= a && f < b)
  if (!line) return null
  const [a, b, chunks] = line
  /* Each chunk holds for a time in proportion to its length. */
  const weights = chunks.map((c) => c.replace(/\*/g, '').length + 6)
  const sum = weights.reduce((x, y) => x + y, 0)
  let at = a
  let i = 0
  for (; i < chunks.length; i++) {
    const span = ((b - a) * weights[i]) / sum
    if (f < at + span || i === chunks.length - 1) break
    at += span
  }
  const k = out((f - at) / 4)
  const parts = chunks[i].split('*')
  return (
    <p className="sh-words" style={{ transform: `scale(${0.82 + 0.18 * k})`, opacity: clamp((f - at + 1) / 2) }}>
      {parts.map((p, j) => (j % 2 ? <b key={j}>{p}</b> : <span key={j}>{p}</span>))}
    </p>
  )
}

function Meter({ f }: { f: number }) {
  const s = state(f)
  const first = f >= T.meter && f < T.inside
  const second = f >= T.again + 6 && f < T.card
  if (!first && !second) return null
  const from = first ? T.meter : T.again + 6
  const k = out((f - from) / 8)
  const ma = Math.max(0, s.milliamps)
  const over = ma > 20
  const shake = over ? (rnd(f) - 0.5) * 5 : 0
  return (
    <div className="sh-meter" data-over={over || undefined} style={{ opacity: k, transform: `translateY(${(1 - k) * -18}px) translateX(${shake}px)` }}>
      <span>Current through the LED</span>
      <strong>
        {ma.toFixed(0)}
        <i>mA</i>
      </strong>
      <div className="sh-bar">
        <i style={{ width: `${clamp(ma / 60) * 100}%` }} />
        <u />
      </div>
      <small>rated for 20 mA</small>
    </div>
  )
}

export default function Short() {
  const [f, setF] = useState(0)
  const playing = useRef(true)

  useEffect(() => {
    const api = {
      total: TOTAL,
      fps: FPS,
      seek: (n: number) =>
        new Promise<void>((resolve) => {
          playing.current = false
          setF(Math.max(0, Math.min(TOTAL - 1, Math.round(n))))
          requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
        }),
    }
    ;(window as unknown as { __reel: typeof api }).__reel = api
    const id = window.setInterval(() => {
      if (playing.current) setF((n) => (n + 1) % TOTAL)
    }, 1000 / FPS)
    return () => window.clearInterval(id)
  }, [])

  /* A hard cut is a frame of black on either side of it. */
  const cutAt = SHOTS.find((s) => s.from > 0 && Math.abs(f - s.from) < 1)
  const card = ease((f - T.card) / 16)
  const name = ease((f - T.name) / 12)
  const flash = state(f).flash

  return (
    <div className="sh">
      <div className="sh-stage" style={{ opacity: cutAt ? 0.0 : 1 }}>
        <Canvas
          shadows
          dpr={[1, 3]}
          gl={{ antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' }}
          camera={{ position: [5, 6, 10], fov: 36, near: 0.02, far: 200 }}
          onCreated={({ gl }) => {
            gl.toneMapping = THREE.NoToneMapping
            gl.shadowMap.type = THREE.PCFSoftShadowMap
          }}
        >
          <Scene f={f} />
        </Canvas>
      </div>
      {flash > 0 && <div className="sh-flash" style={{ opacity: flash * 0.75 }} />}
      <div className="sh-card" style={{ opacity: card * 0.78 }} />
      <Meter f={f} />
      <Words f={f} />
      {f >= T.name && (
        <div className="sh-name" style={{ opacity: name, transform: `scale(${0.94 + 0.06 * name})` }}>
          <Wordmark size={70} onDark />
          <span>draftrig.com</span>
        </div>
      )}
    </div>
  )
}
