import { useEffect, useRef, useState } from 'react'

/**
 * The agent, working, on the front page.
 *
 * The room above shows that the thing you lay out is real. This shows how
 * you get it: you say what you want and it is built in front of you. A
 * request types itself, the edits land one line at a time, and what comes
 * back is something you can operate — a slider on the part it placed, a
 * test with limits — beside the build itself.
 *
 * It is a film of the product rather than the product. The real chat
 * needs the part builder and the solver, which is the editor's weight,
 * and this page's whole discipline is not to ship that to somebody who is
 * still deciding whether to open it. So the lines and figures here are
 * the ones the real tour produces — 11.5 mA at 220 Ω, 15.5 mA at 160 Ω,
 * three nets — played back from a list, with a photograph of that build.
 * No three.js, no catalogue, a few kilobytes.
 *
 * It plays only while it is on screen, and for somebody who has asked
 * for less motion it does not play at all: it shows the finished
 * conversation.
 */

type Step =
  | { t: 'type'; text: string }
  | { t: 'did'; text: string }
  | { t: 'say'; text: string }
  | { t: 'build' }
  | { t: 'slider' }
  | { t: 'test' }
  | { t: 'hold'; ms: number }

const SCRIPT: Step[] = [
  { t: 'type', text: 'Blink an LED from three AA cells' },
  { t: 'did', text: 'search "led 5mm" · 4 hits' },
  { t: 'did', text: '+ Breadboard' },
  { t: 'did', text: '+ Battery pack' },
  { t: 'did', text: '+ R1' },
  { t: 'did', text: '+ LED1' },
  { t: 'build' },
  { t: 'did', text: 'wire R1:2 → LED1:a' },
  { t: 'did', text: 'netlist · 3 nets, 0 errors' },
  { t: 'say', text: 'R1 at 220R in series with a red LED. 11.5 mA through LED1, inside its 20 mA rating.' },
  { t: 'hold', ms: 1300 },
  { t: 'type', text: 'Let me adjust the brightness' },
  { t: 'slider' },
  { t: 'hold', ms: 3400 },
  { t: 'type', text: 'Test it' },
  { t: 'test' },
  { t: 'hold', ms: 4200 },
]

const TESTS = [
  ['Supply voltage', '4.49 V'],
  ['LED current', '15.5 mA'],
  ['LED anode', '2.01 V'],
]

export function AgentDemo() {
  const root = useRef<HTMLDivElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const [still] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  const [seen, setSeen] = useState(false)
  /** How far through the script, and how far through the line being typed. */
  const [at, setAt] = useState(still ? SCRIPT.length : 0)
  const [typed, setTyped] = useState(0)
  /** The slider's sweep and the test's rows, each 0..1. */
  const [sweep, setSweep] = useState(still ? 1 : 0)
  const [rows, setRows] = useState(still ? TESTS.length : 0)

  useEffect(() => {
    const el = root.current
    if (!el || still) return
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.3 })
    io.observe(el)
    return () => io.disconnect()
  }, [still])

  /* One timer at a time, each scheduling the next. Off screen nothing is
     scheduled, so a page left open in a tab is not animating to nobody. */
  useEffect(() => {
    if (still || !seen) return
    const step = SCRIPT[at]
    let id: number
    if (!step) {
      id = window.setTimeout(() => {
        setAt(0)
        setTyped(0)
        setSweep(0)
        setRows(0)
      }, 600)
    } else if (step.t === 'type') {
      id = typed < step.text.length
        ? window.setTimeout(() => setTyped(typed + 1), 34 + (typed % 5) * 9)
        : window.setTimeout(() => {
            setTyped(0)
            setAt(at + 1)
          }, 420)
    } else if (step.t === 'slider') {
      id = sweep < 1
        ? window.setTimeout(() => setSweep(Math.min(1, sweep + 0.04)), 60)
        : window.setTimeout(() => setAt(at + 1), 200)
    } else if (step.t === 'test') {
      id = rows < TESTS.length
        ? window.setTimeout(() => setRows(rows + 1), 520)
        : window.setTimeout(() => setAt(at + 1), 200)
    } else {
      id = window.setTimeout(() => setAt(at + 1), step.t === 'hold' ? step.ms : step.t === 'say' ? 700 : 260)
    }
    return () => window.clearTimeout(id)
  }, [at, typed, sweep, rows, seen, still])

  useEffect(() => {
    const el = log.current
    if (el) el.scrollTop = el.scrollHeight
  }, [at, rows])

  const done = SCRIPT.slice(0, at)
  const current = SCRIPT[at]
  const built = done.some((s) => s.t === 'build')
  const ohms = Math.round(220 - 60 * sweep)
  const ma = (11.5 + 4 * sweep).toFixed(1)

  return (
    <div className="dr-agent" ref={root}>
      <div className="dr-agent-chat">
        <div className="dr-agent-bar">
          <b>Drafter</b>
          <span>lays out builds and wires them</span>
        </div>
        <div className="dr-agent-log" ref={log}>
          {done.map((s, i) => {
            if (s.t === 'type') return <p className="dr-agent-ask" key={i}>{s.text}</p>
            if (s.t === 'did') return <code className="dr-agent-did" key={i}>{s.text}</code>
            if (s.t === 'say') return <p className="dr-agent-say" key={i}>{s.text}</p>
            if (s.t === 'slider') return <Slider key={i} ohms={ohms} ma={ma} sweep={sweep} />
            if (s.t === 'test') return <Test key={i} rows={rows} />
            return null
          })}
          {current?.t === 'slider' && <Slider ohms={ohms} ma={ma} sweep={sweep} />}
          {current?.t === 'test' && <Test rows={rows} />}
        </div>
        <div className="dr-agent-field" aria-hidden="true">
          <span>
            {current?.t === 'type' ? current.text.slice(0, typed) : ''}
            <i className="dr-agent-caret" />
          </span>
        </div>
      </div>

      <figure className="dr-agent-bench" data-on={built}>
        <img src="/presets/led.jpg" alt="An LED, a resistor and a battery pack on a breadboard, in the editor" width={760} height={475} loading="lazy" decoding="async" />
        <figcaption>{built ? 'Workspace · 5 parts, 6 wires' : 'Workspace · empty document'}</figcaption>
      </figure>
    </div>
  )
}

function Slider({ ohms, ma, sweep }: { ohms: number; ma: string; sweep: number }) {
  return (
    <div className="dr-agent-card">
      <div className="dr-agent-row">
        <span>R1 resistance</span>
        <b>{ohms} Ω</b>
      </div>
      {/* 220 Ω down to 160 Ω, on a track that runs 47 Ω to 1 kΩ. */}
      <div className="dr-agent-track" style={{ '--at': `${((220 - 60 * sweep - 47) / 953) * 100}%` } as React.CSSProperties}>
        <i />
      </div>
      <div className="dr-agent-row dr-agent-read">
        <span><em data-ok /> LED current</span>
        <b>{ma} mA</b>
      </div>
    </div>
  )
}

function Test({ rows }: { rows: number }) {
  return (
    <div className="dr-agent-card">
      {TESTS.map(([label, value], i) => (
        <div className="dr-agent-row dr-agent-read" key={label}>
          <span><em data-ok={i < rows || undefined} /> {label}</span>
          <b>{i < rows ? value : '—'}</b>
        </div>
      ))}
      {rows >= TESTS.length && <p className="dr-agent-pass">3 of 3 within limits</p>}
    </div>
  )
}
