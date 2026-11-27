/**
 * The demo adverts, as a page.
 *
 * Each is one take of the product doing its job: a request is typed, the
 * build assembles, and one feature is shown on what was built. `?cut=`
 * picks the build and the feature. Every figure on screen is computed
 * here from the starter build being shown, by the editor's own tools:
 * the bill by its bill of materials, the nets by its netlist, the checks
 * by its solver.
 *
 * Like /reel, the picture is a function of one number, the frame, and it
 * is filmed by tools/make-reel.mjs. Development only.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { Canvas } from '@react-three/fiber'
import '@/parts/catalog'
import { useDoc, type Doc } from '@/state/doc'
import { TOOLS } from '@/ai/drafter/tools'
import { electricalNets, measure } from '@/ai/drafter/measure'
import { PortIndexProvider } from '@/scene/portIndex'
import { LogoMark, Wordmark } from '@/ui/Logo'
import { EACH, PARTS_UNTIL, WIRES_UNTIL, Stage, easeInOut, easeOut, prepareShots, shot, type Prepared, type Shot } from './Reel'
import '@/styles/promo.css'

const FPS = 30
/* The take, in frames. */
const TYPE_END = 62
const SENT = 78
const BUILD_END = 344
const PANEL_AT = 184
const END = 60
const TOTAL = BUILD_END + END

type Feature = 'bom' | 'nets' | 'checks'

interface Cut {
  shot: Shot
  ask: string
  feature: Feature
}

const CUTS: Record<string, Cut> = {
  quad: {
    shot: shot('quadcopter', 2.2, 0.72, 1.5),
    ask: 'Build a quadcopter. Four motors, four ESCs and a flight controller.',
    feature: 'bom',
  },
  arcade: {
    shot: shot('arcade', 1.3, 0.4, 1.3),
    ask: 'Design a bartop arcade cabinet with a joystick and buttons, on a Pi.',
    feature: 'bom',
  },
  thrust: {
    shot: shot('thrust-rig', -0.6, 0.6, 1.4),
    ask: 'A thrust test rig. A brushless motor on a load cell.',
    feature: 'checks',
  },
  term: {
    shot: shot('desk-terminal', -0.6, 0.6, 1.4),
    ask: 'A desk terminal with a 16x2 LCD and a knob, in a case.',
    feature: 'nets',
  },
}

interface Facts {
  parts: number
  wires: number
  bill: { name: string; qty: number; line: number }[]
  more: number
  total: number
  nets: { label: string; pins: string[] }[]
  netCount: number
  errors: number
  converged: boolean
  size: [number, number, number]
  log: string[]
}

const clamp = (v: number): number => Math.min(1, Math.max(0, v))
const money = (n: number): string => `$${n.toFixed(2)}`

/** Everything the panel will say, worked out from the build by the editor's own tools. */
function factsOf(p: Prepared): Facts {
  const doc = p.doc
  useDoc.setState({ doc })
  const raw = TOOLS.bill_of_materials.run({}) as { total: number; lines?: { name: string; qty: number; line: number }[] }
  const priced = (raw.lines ?? []).filter((l) => l.line > 0).sort((a, b) => b.line - a.line)
  const name = (id: string): string => doc.instances[id]?.name ?? id
  const en = electricalNets(doc)
  const real = en.nets.filter((n) => n.members.length >= 2)
  let k = 0
  const nets = real.map((n) => ({
    label: n.ground ? 'GND' : `N${++k}`,
    pins: n.members.map((m) => `${name(m.slice(0, m.lastIndexOf(':')))}.${m.slice(m.lastIndexOf(':') + 1)}`),
  }))
  const m = measure(doc)
  return {
    parts: doc.order.length,
    wires: doc.connectionOrder.length,
    bill: priced.slice(0, 6),
    more: Math.max(0, priced.length - 6),
    total: raw.total,
    nets: nets
      .map((n, i) => ({ n, i }))
      .sort((a, b) => b.n.pins.length - a.n.pins.length)
      .slice(0, 6)
      .sort((a, b) => a.i - b.i)
      .map((x) => x.n),
    netCount: real.length,
    errors: en.errors.length + m.errors.length,
    converged: m.converged,
    size: [p.size.x, p.size.z, p.size.y],
    log: p.order.map((id) => name(id)),
  }
}

function Panel({ feature, f, t }: { feature: Feature; f: Facts; t: number }) {
  /* Rows arrive one after another; figures count up to what they are. */
  const row = (i: number): React.CSSProperties => {
    const k = easeOut((t - 0.12 - i * 0.07) / 0.2)
    return { opacity: k, transform: `translateY(${(1 - k) * 10}px)` }
  }
  const up = easeOut((t - 0.3) / 0.5)

  if (feature === 'bom') {
    return (
      <>
        <header><b>Bill of materials</b><span>{f.parts} parts</span></header>
        <ul className="pm-rows">
          {f.bill.map((l, i) => (
            <li key={i} style={row(i)}>
              <span>{l.name}</span>
              <em>× {l.qty}</em>
              <b>{money(l.line)}</b>
            </li>
          ))}
        </ul>
        <footer style={row(6)}>
          <span>{f.more ? `+ ${f.more} more lines` : 'Total'}</span>
          <b>{money(f.total * up)}</b>
        </footer>
      </>
    )
  }
  if (feature === 'nets') {
    return (
      <>
        <header><b>Netlist</b><span>{f.wires} wires</span></header>
        <ul className="pm-rows pm-nets">
          {f.nets.map((n, i) => (
            <li key={i} style={row(i)}>
              <i data-gnd={n.label === 'GND' || undefined}>{n.label}</i>
              <span>{n.pins.join('  ·  ')}</span>
            </li>
          ))}
        </ul>
        <footer style={row(6)}>
          <span>Nets</span>
          <b>{Math.round(f.netCount * up)}</b>
        </footer>
      </>
    )
  }
  const [w, d, h] = f.size
  const checks: [string, string][] = [
    ['Netlist', `${f.netCount} nets`],
    ['Wiring errors', String(f.errors)],
    ['Circuit solver', f.converged ? 'Converged' : 'Did not settle'],
    ['Envelope', `${Math.round(w)} × ${Math.round(d)} × ${Math.round(h)} mm`],
    ['Parts cost', money(f.total)],
  ]
  return (
    <>
      <header><b>Checks</b><span>{f.parts} parts · {f.wires} wires</span></header>
      <ul className="pm-rows pm-checks">
        {checks.map(([a, b], i) => (
          <li key={a} style={row(i)}>
            <i />
            <span>{a}</span>
            <b>{b}</b>
          </li>
        ))}
      </ul>
    </>
  )
}

export default function Promo() {
  const cut = useMemo(() => CUTS[new URLSearchParams(window.location.search).get('cut') ?? 'quad'] ?? CUTS.quad, [])
  const p = useMemo(() => prepareShots([cut.shot])[0], [cut])
  const facts = useMemo(() => factsOf(p), [p])
  const [frame, setFrame] = useState(0)

  const building = clamp((frame - SENT) / (BUILD_END - SENT))
  const local = building * (EACH - 1)
  const t = local / EACH
  const wired = Math.round(facts.wires * easeInOut((t - PARTS_UNTIL) / (WIRES_UNTIL - PARTS_UNTIL)))
  const placed = Math.min(facts.parts, Math.floor((t / PARTS_UNTIL) * facts.parts) + (frame > SENT ? 1 : 0))

  /* The wire renderer reads the document, so the document is the build so far. */
  useLayoutEffect(() => {
    const keep = p.doc.connectionOrder.slice(0, wired)
    const connections: Doc['connections'] = {}
    for (const id of keep) connections[id] = p.doc.connections[id]
    useDoc.setState({ doc: { ...p.doc, connections, connectionOrder: keep } })
  }, [p, wired])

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
    const id = window.setInterval(() => {
      if (playing.current) setFrame((f) => (f + 1) % TOTAL)
    }, 1000 / FPS)
    return () => window.clearInterval(id)
  }, [])

  /* The request: typed in the middle of the frame, then sent up to the top. */
  const typed = cut.ask.slice(0, Math.round(cut.ask.length * clamp(frame / TYPE_END)))
  const sent = easeInOut((frame - TYPE_END - 4) / (SENT - TYPE_END - 4))
  const caret = frame < TYPE_END + 4 && (frame < TYPE_END || Math.floor(frame / 8) % 2 === 0)

  const end = frame - BUILD_END
  const out = end >= 0 ? 1 - easeInOut(end / 10) : 1
  const stage = Math.min(easeOut((frame - SENT + 4) / 14), out)
  const panelT = clamp((frame - PANEL_AT) / (BUILD_END - PANEL_AT))
  const panelIn = easeOut((frame - PANEL_AT) / 16)
  const ending = end >= 0 ? easeInOut((end - 6) / 14) : 0

  const step = wired > 0 && wired < facts.wires ? `connect · wire ${wired}` : placed < facts.parts ? `add_part · ${facts.log[Math.max(0, placed - 1)]}` : wired >= facts.wires ? 'done' : 'connect'

  return (
    <div className="pm">
      <div className="pm-grid" />

      <div className="pm-stage" style={{ opacity: stage }}>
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

      <div
        className="pm-ask"
        data-sent={sent > 0.5 || undefined}
        style={{ top: `${396 - 340 * sent}px`, opacity: out, transform: `scale(${1 - 0.06 * sent})` }}
      >
        <div className="pm-ask-who" style={{ opacity: 1 - sent }}>
          <LogoMark size={20} onDark /> Drafter
        </div>
        <p>
          {typed}
          {caret ? <i className="pm-caret" /> : null}
        </p>
        <span className="pm-send" style={{ opacity: 1 - sent, transform: `scale(${frame >= TYPE_END + 2 && frame < TYPE_END + 8 ? 0.86 : 1})` }} />
      </div>

      <div className="pm-step" style={{ opacity: Math.min(easeOut((frame - SENT) / 10), out) }}>
        <i data-done={step === 'done' || undefined} />
        <code>{step}</code>
        <span>{placed} parts · {wired} wires</span>
      </div>

      <div className="pm-panel" style={{ opacity: Math.min(panelIn, out), transform: `translateY(${(1 - panelIn) * 40}px)` }}>
        <Panel feature={cut.feature} f={facts} t={panelT} />
      </div>

      {end >= 0 ? (
        <div className="pm-end" style={{ opacity: ending, transform: `scale(${0.95 + 0.05 * ending})` }}>
          <Wordmark size={70} onDark />
          <span>draftrig.com</span>
        </div>
      ) : null}
    </div>
  )
}
