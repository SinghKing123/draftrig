import { useEffect, useRef, useState } from 'react'

/**
 * What the agent does, one thing at a time.
 *
 * Five short scenes, each the size of one idea: it builds from a
 * sentence, it hands you the controls, it draws the schematic, it tests
 * what it made, it prices it. The list down the side is the index and
 * the clock: the scene on stage fills its row, and when the row is full
 * the next one comes on.
 *
 * It is a film of the product rather than the product. The real chat
 * needs the part builder and the solver, which is the editor's weight,
 * and this page does not ship that to somebody still deciding whether to
 * open it. Every figure here is one the real build produces — 11.5 mA at
 * 220 Ω, 15.5 mA at 160 Ω, 4.49 V from three cells, three nets, $5.80 of
 * parts — played back from a list. No three.js, no catalogue.
 *
 * It plays only while it is on screen, it waits while the pointer is on
 * it, and for somebody who has asked for less motion it does not play:
 * every scene shows its finished state and the rows are buttons.
 */

interface Scene {
  id: string
  name: string
  line: string
  /** How long it holds the stage, in milliseconds. */
  ms: number
}

const SCENES: Scene[] = [
  { id: 'build', name: 'Text to build', line: 'Part search · placement · wiring', ms: 7200 },
  { id: 'adjust', name: 'Parametric controls', line: 'Sliders · live solve', ms: 6400 },
  { id: 'schematic', name: 'Schematic', line: 'Netlist · symbols · net labels', ms: 6000 },
  { id: 'test', name: 'Bench test', line: 'Voltage · current · limits', ms: 6000 },
  { id: 'parts', name: 'Bill of materials', line: 'Quantities · unit prices · total', ms: 5600 },
]

const reduced = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** 0 to 1 over `ms`, after `delay`. Finished at once for reduced motion. */
function useRamp(ms: number, delay: number): number {
  const [t, setT] = useState(reduced() ? 1 : 0)
  useEffect(() => {
    if (reduced()) return
    let raf = 0
    const t0 = performance.now() + delay
    const tick = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - t0) / ms))
      /* Ease in and out, so a slider moves like a hand moved it. */
      setT(k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2)
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [ms, delay])
  return t
}

const d = (ms: number): React.CSSProperties => ({ '--d': `${ms}ms` } as React.CSSProperties)

/* ------------------------------------------------------------------ */
/* Scenes                                                               */
/* ------------------------------------------------------------------ */

const DID = ['search "led 5mm" · 4 hits', '+ Breadboard', '+ Battery pack', '+ R1 · 220 Ω', '+ LED1 · red', 'wire 6 connections', 'netlist · 3 nets, 0 errors']

function Build() {
  const n = Math.round(useRamp(1400, 2500) * 5)
  const w = Math.round(useRamp(1200, 3600) * 6)
  return (
    <div className="ax-scene ax-build">
      <div className="ax-chat">
        <p className="ax-ask">
          <span className="ax-typed">Blink an LED from three AA cells</span>
        </p>
        <ul className="ax-did">
          {DID.map((t, i) => (
            <li key={t} style={d(1500 + i * 320)}>{t}</li>
          ))}
        </ul>
        <p className="ax-say" style={d(4200)}>
          R1 at 220 Ω in series with a red LED. 11.5 mA through LED1, inside its 20 mA rating.
        </p>
      </div>
      <figure className="ax-canvas">
        <img src="/thumbs/led.jpg" alt="An LED, a resistor and a battery pack on a breadboard" width={1280} height={800} style={d(2300)} />
        <figcaption>
          <b>{n}</b> parts <i /> <b>{w}</b> wires
        </figcaption>
      </figure>
    </div>
  )
}

function Adjust() {
  const t = useRamp(2600, 900)
  const ohms = Math.round(220 - 60 * t)
  const ma = 11.5 + 4 * t
  return (
    <div className="ax-scene ax-adjust">
      <div className="ax-card">
        <h4>LED drive</h4>
        <div className="ax-row"><span>R1 resistance</span><b>{ohms} Ω</b></div>
        {/* 220 Ω down to 160 Ω, on a track that runs 47 Ω to 1 kΩ. */}
        <div className="ax-track" style={{ '--at': `${((ohms - 47) / 953) * 100}%` } as React.CSSProperties}><i /></div>
        <div className="ax-row"><span>Cells in series</span><b>3</b></div>
        <div className="ax-track" style={{ '--at': '66%' } as React.CSSProperties}><i /></div>
        <div className="ax-chips">
          {['Red', 'Green', 'Yellow', 'Blue', 'White'].map((c, i) => (
            <span key={c} data-on={i === 0 || undefined}>{c}</span>
          ))}
        </div>
        <div className="ax-read">
          <span><em /> LED current</span>
          <div className="ax-meter"><i style={{ width: `${(ma / 20) * 100}%` }} /></div>
          <b>{ma.toFixed(1)} mA</b>
        </div>
      </div>
      <div className="ax-lamp" style={{ '--glow': 0.35 + 0.65 * t } as React.CSSProperties}>
        <svg viewBox="0 0 120 190" aria-hidden="true">
          <circle className="ax-lamp-halo" cx="60" cy="62" r="56" />
          <path className="ax-lamp-body" d="M30 96V58a30 30 0 0 1 60 0v38Z" />
          <rect className="ax-lamp-rim" x="24" y="96" width="72" height="11" rx="3" />
          <path className="ax-lamp-leg" d="M46 107v72M74 107v58" />
        </svg>
        <p>LED1 · {ma.toFixed(1)} mA of 20</p>
      </div>
    </div>
  )
}

function Schematic() {
  return (
    <div className="ax-scene ax-schem">
      <svg viewBox="0 0 560 300" role="img" aria-label="A battery, a resistor and an LED in series">
        {/* the loop, drawn in the order current takes it */}
        <path className="ax-wire" pathLength={1} style={d(300)} d="M90 120V70h110" />
        <path className="ax-part" pathLength={1} style={d(900)} d="M200 70l8-14 16 28 16-28 16 28 16-28 16 28 8-14" />
        <path className="ax-wire" pathLength={1} style={d(1500)} d="M296 70h84" />
        <path className="ax-part" pathLength={1} style={d(1900)} d="M380 50v40l34-20ZM414 50v40" />
        <path className="ax-wire" pathLength={1} style={d(2500)} d="M414 70h66v160H90v-50" />
        {/* the battery: three cells */}
        <path className="ax-part" pathLength={1} style={d(100)} d="M70 120h40M80 132h20M70 144h40M80 156h20M70 168h40M80 180h20" />
        {/* ground */}
        <path className="ax-part" pathLength={1} style={d(3100)} d="M285 230v22M268 252h34M274 260h22M280 268h10" />
        <g className="ax-label">
          <text x="46" y="154" textAnchor="end" style={d(500)}>BT1</text>
          <text x="248" y="38" textAnchor="middle" style={d(1300)}>R1 · 220 Ω</text>
          <text x="397" y="38" textAnchor="middle" style={d(2300)}>LED1</text>
        </g>
        <g className="ax-net">
          <text x="145" y="62" textAnchor="middle" style={d(3300)}>N1</text>
          <text x="338" y="62" textAnchor="middle" style={d(3450)}>N2</text>
          <text x="320" y="258" style={d(3600)}>GND</text>
        </g>
      </svg>
      <p className="ax-foot" style={d(3900)}><em /> 3 nets · 0 errors</p>
    </div>
  )
}

const TESTS: [string, string, string][] = [
  ['Supply voltage', '4.49 V', ''],
  ['LED current', '11.5 mA', '2.0 – 20.0 mA'],
  ['LED anode', '2.01 V', ''],
]

function Test() {
  return (
    <div className="ax-scene ax-test">
      <div className="ax-card">
        <h4>Bench test</h4>
        {TESTS.map(([label, value, limit], i) => (
          <div className="ax-probe" key={label} style={d(700 + i * 900)}>
            <span><em /> {label}</span>
            <small>{limit}</small>
            <b>{value}</b>
          </div>
        ))}
        <p className="ax-pass" style={d(3600)}>3 of 3 within limits</p>
      </div>
      <div className="ax-scope-wrap">
      <svg className="ax-scope" viewBox="0 0 300 120" aria-hidden="true">
        <path className="ax-scope-grid" d="M0 30h300M0 60h300M0 90h300M60 0v120M120 0v120M180 0v120M240 0v120" />
        <path className="ax-scope-trace" pathLength={1} d="M0 100h24C40 100 44 46 66 46H300" />
      </svg>
      <p className="ax-scope-cap">LED current, settling at 11.5 mA</p>
      </div>
    </div>
  )
}

const BOM: [string, string, number][] = [
  ['Breadboard', '830 point', 4.5],
  ['Battery pack', '3 × AA', 1.2],
  ['R1', 'Resistor, 220 Ω', 0.02],
  ['LED1', 'LED, 5 mm, red', 0.08],
]

function Parts() {
  const total = useRamp(1400, 2300) * 5.8
  return (
    <div className="ax-scene ax-parts">
      <div className="ax-card">
        <h4>Bill of materials</h4>
        <div className="ax-bom ax-bom-head"><span>Part</span><span>Qty</span><span>Each</span></div>
        {BOM.map(([name, what, each], i) => (
          <div className="ax-bom" key={name} style={d(400 + i * 420)}>
            <span><b>{name}</b> {what}</span>
            <span>1</span>
            <span>${each.toFixed(2)}</span>
          </div>
        ))}
        <div className="ax-total" style={d(2200)}>
          <span>Total</span>
          <b>${total.toFixed(2)}</b>
        </div>
        <p className="ax-note" style={d(2600)}>Typical single-unit prices, not quotes</p>
      </div>
    </div>
  )
}

const STAGE = { build: Build, adjust: Adjust, schematic: Schematic, test: Test, parts: Parts } as const

/* ------------------------------------------------------------------ */
/* The show                                                             */
/* ------------------------------------------------------------------ */

export function AgentShow() {
  const root = useRef<HTMLDivElement>(null)
  const [still] = useState(reduced)
  const [at, setAt] = useState(0)
  /** Counts replays, so choosing the scene already on stage restarts it. */
  const [run, setRun] = useState(0)
  const [seen, setSeen] = useState(false)
  const [held, setHeld] = useState(false)

  useEffect(() => {
    const el = root.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.35 })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  const playing = seen && !held && !still
  useEffect(() => {
    if (!playing) return
    const id = window.setTimeout(() => {
      setAt((i) => (i + 1) % SCENES.length)
      setRun((r) => r + 1)
    }, SCENES[at].ms)
    return () => window.clearTimeout(id)
  }, [at, run, playing])

  const scene = SCENES[at]
  const Stage = STAGE[scene.id as keyof typeof STAGE]

  return (
    <div
      className="ax"
      ref={root}
      data-playing={playing || undefined}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
    >
      <div className="ax-tabs" role="tablist" aria-label="What the agent does">
        {SCENES.map((s, i) => (
          <button
            key={s.id}
            role="tab"
            aria-selected={i === at}
            data-on={i === at || undefined}
            onClick={() => {
              setAt(i)
              setRun((r) => r + 1)
            }}
          >
            <b>{s.name}</b>
            <span><small>{s.line}</small></span>
            {i === at ? <i key={run} style={{ animationDuration: `${s.ms}ms` }} /> : null}
          </button>
        ))}
      </div>

      <div className="ax-stage" role="tabpanel" aria-label={scene.name}>
        <div className="ax-bar" aria-hidden="true">
          <i /><i /><i />
          <span>Drafter</span>
        </div>
        {/* Remounted per scene and per replay, which is what restarts
            its animations from the top. */}
        {seen || still ? <Stage key={`${scene.id}-${run}`} /> : <div className="ax-scene" />}
      </div>
    </div>
  )
}
