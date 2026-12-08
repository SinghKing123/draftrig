/**
 * A conversation with an agent, drawn.
 *
 * Shared by the two places a chat is shown — the dashboard, where it is
 * the page, and the editor, where it is a panel beside the bench — so that
 * a conversation looks and behaves the same in both, because it is the
 * same one.
 *
 * Lines are what was asked, done and said. Cards are pieces of the build
 * you can operate without leaving the conversation, and every one of them
 * reads the live document: move a slider and the part changes on the
 * bench, rewire the build and the schematic two replies up redraws.
 */

import { useAccount } from '@/state/account'
import '@/styles/credits.css'
import { useEffect, useMemo, useState } from 'react'
import { useDoc } from '@/state/doc'
import { useDrafter } from '@/state/drafter'
import { useMyParts } from '@/state/myParts'
import type { Card, ControlSpec, Entry, ProbeSpec } from '@/ai/drafter/entries'
import { electricalNets, eng, measure, type Reading } from '@/ai/drafter/measure'
import { getPart } from '@/parts/kernel/registry'
import { IconBoard, IconCheck, IconChevron, IconCopy, IconPencil, IconPlay, IconUndo } from '@/ui/Icons'
import { snapshot } from '@/ui/BuildPreview'

/**
 * The canvas beside this transcript, where there is one.
 *
 * The build is shown live in one place, the canvas. What a reply keeps is
 * a still of the build as it stood when the reply was made — a record you
 * can scroll back through — and pressing it brings the canvas forward.
 */
export interface PreviewHost {
  /** The newest preview: the one whose still is still to be taken. */
  liveId: string | null
  paneOpen: boolean
  openPane: () => void
}

/* ------------------------------------------------------------------ */
/* Readings                                                            */
/* ------------------------------------------------------------------ */

function take(r: Reading, p: ProbeSpec): number | null {
  return p.kind === 'amps' ? r.amps(p.instanceId) : r.volts(p.instanceId, p.portId ?? '')
}

function verdict(p: ProbeSpec, v: number | null): 'pass' | 'fail' | 'none' {
  if (p.min === undefined && p.max === undefined) return 'none'
  if (v === null) return 'fail'
  if (p.min !== undefined && v < p.min) return 'fail'
  if (p.max !== undefined && v > p.max) return 'fail'
  return 'pass'
}

const limits = (p: ProbeSpec): string => {
  const u = p.kind === 'amps' ? 'A' : 'V'
  if (p.min !== undefined && p.max !== undefined) return `${eng(p.min, u)} – ${eng(p.max, u)}`
  if (p.max !== undefined) return `≤ ${eng(p.max, u)}`
  if (p.min !== undefined) return `≥ ${eng(p.min, u)}`
  return ''
}

function ProbeRow({ p, r }: { p: ProbeSpec; r: Reading }) {
  const v = take(r, p)
  const state = verdict(p, v)
  return (
    <div className="tc-probe" data-state={state}>
      <span className="tc-dot" />
      <span className="tc-probe-label">{p.label}</span>
      <span className="tc-probe-limit">{limits(p)}</span>
      <b>{v === null ? '—' : eng(v, p.kind === 'amps' ? 'A' : 'V')}</b>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Controls                                                            */
/* ------------------------------------------------------------------ */

function Control({ c }: { c: ControlSpec }) {
  const inst = useDoc((s) => s.doc.instances[c.instanceId])
  const setParam = useDoc((s) => s.setParam)
  const spec = inst ? getPart(inst.defId)?.params.find((p) => p.key === c.key) : undefined
  if (!inst || !spec) return <div className="tc-ctl tc-gone">{c.label ?? c.key} · part removed</div>

  const label = c.label ?? spec.label
  const value = inst.params[c.key] ?? spec.default

  if (spec.type === 'number') {
    const min = c.min ?? spec.min ?? 0
    const max = c.max ?? spec.max ?? 100
    const step = c.step ?? spec.step ?? 1
    const n = Number(value)
    const shown = spec.eng ? eng(n, spec.unit ?? '').replace(/\.00 /, ' ') : `${n}${spec.unit ? ` ${spec.unit}` : ''}`
    return (
      <label className="tc-ctl">
        <span className="tc-ctl-head">
          <span>{label}</span>
          <b>{shown}</b>
        </span>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={Math.min(max, Math.max(min, n))}
          /* Uncommitted while it moves, committed when let go: a drag is
             one undo, not one per pixel. */
          onChange={(e) => setParam(inst.id, c.key, Number(e.target.value), false)}
          onPointerUp={(e) => setParam(inst.id, c.key, Number((e.target as HTMLInputElement).value), true)}
          onKeyUp={(e) => setParam(inst.id, c.key, Number((e.target as HTMLInputElement).value), true)}
          style={{ '--fill': `${((Math.min(max, Math.max(min, n)) - min) / (max - min)) * 100}%` } as React.CSSProperties}
        />
      </label>
    )
  }

  if (spec.type === 'enum') {
    return (
      <div className="tc-ctl">
        <span className="tc-ctl-head">
          <span>{label}</span>
        </span>
        <div className="tc-seg" role="radiogroup" aria-label={label}>
          {spec.options.slice(0, 6).map((o) => (
            <button
              key={o.value}
              role="radio"
              aria-checked={value === o.value}
              data-on={value === o.value}
              onClick={() => setParam(inst.id, c.key, o.value)}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>
    )
  }

  if (spec.type === 'bool') {
    return (
      <label className="tc-ctl tc-check">
        <input type="checkbox" checked={Boolean(value)} onChange={(e) => setParam(inst.id, c.key, e.target.checked)} />
        <span>{label}</span>
      </label>
    )
  }
  return null
}

function ControlsCard({ card }: { card: Extract<Card, { kind: 'controls' }> }) {
  const doc = useDoc((s) => s.doc)
  const reading = useMemo(() => measure(doc), [doc])
  return (
    <div className="tc-card">
      <h4>{card.title}</h4>
      <div className="tc-ctls">
        {card.controls.map((c) => (
          <Control key={`${c.instanceId}:${c.key}`} c={c} />
        ))}
      </div>
      {card.probes.length ? (
        <div className="tc-probes">
          {card.probes.map((p) => (
            <ProbeRow key={p.label} p={p} r={reading} />
          ))}
        </div>
      ) : null}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Test                                                                */
/* ------------------------------------------------------------------ */

function TestCard({ card }: { card: Extract<Card, { kind: 'test' }> }) {
  const [result, setResult] = useState<Reading | null>(null)
  const [running, setRunning] = useState(false)

  const run = (): void => {
    setRunning(true)
    setResult(null)
    /* A beat before the numbers, so a run reads as a run. The solve
       itself is a few milliseconds. */
    window.setTimeout(() => {
      setResult(measure(useDoc.getState().doc))
      setRunning(false)
    }, 420)
  }

  const passed = result ? card.probes.filter((p) => verdict(p, take(result, p)) !== 'fail').length : 0
  const all = result && passed === card.probes.length && !result.errors.length

  return (
    <div className="tc-card">
      <div className="tc-card-head">
        <h4>{card.title}</h4>
        <button className="btn primary tc-run" onClick={run} disabled={running}>
          <IconPlay size={11} /> {running ? 'Running' : result ? 'Run again' : 'Run test'}
        </button>
      </div>
      <div className="tc-probes">
        {card.probes.map((p) =>
          result ? (
            <ProbeRow key={p.label} p={p} r={result} />
          ) : (
            <div className="tc-probe" data-state="idle" key={p.label}>
              <span className="tc-dot" />
              <span className="tc-probe-label">{p.label}</span>
              <span className="tc-probe-limit">{limits(p)}</span>
              <b>—</b>
            </div>
          ),
        )}
      </div>
      {result ? (
        <p className="tc-verdict" data-ok={Boolean(all)}>
          {result.errors.length
            ? result.errors[0]
            : `${passed} of ${card.probes.length} within limits${result.converged ? '' : ' · solver did not converge'}`}
        </p>
      ) : null}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Schematic                                                           */
/* ------------------------------------------------------------------ */

const RAIL = ['#5B9DFF', '#E3A64B', '#E36A8D', '#62C9B2', '#B48CF2', '#D7D36A']

/**
 * The netlist as a rail schematic.
 *
 * Every net is a horizontal rail and every part hangs off the rails its
 * terminals are on. It is not how a person would draw the circuit, and it
 * does not try to be: it is the drawing that is always correct, because
 * there is no layout to get wrong — a wire in the build is a drop onto a
 * rail here and nothing else. Things that only carry connections, like a
 * breadboard, are left out; their joins are already in the nets.
 */
export function SchematicCard({ card }: { card: Extract<Card, { kind: 'schematic' }> }) {
  const doc = useDoc((s) => s.doc)
  const view = useMemo(() => {
    const { nets: all } = electricalNets(doc)
    const parts = doc.order
      .map((id) => doc.instances[id])
      .filter((inst) => inst && !/breadboard|perfboard|stripboard/.test(inst.defId))
    const shown = new Set(parts.map((p) => p.id))
    const nets = all
      .map((n, i) => ({
        node: n.ground ? 0 : i + 1,
        pins: n.members
          .map((m) => ({ inst: m.slice(0, m.lastIndexOf(':')), port: m.slice(m.lastIndexOf(':') + 1) }))
          .filter((m) => shown.has(m.inst)),
      }))
      .filter((n) => n.pins.length >= 2)
      .sort((a, b) => (a.node === 0 ? 1 : b.node === 0 ? -1 : a.node - b.node))
      .map((n, k) => ({ ...n, label: n.node === 0 ? 'GND' : `N${k + 1}` }))
    const used = new Set(nets.flatMap((n) => n.pins.map((p) => p.inst)))
    return { parts: parts.filter((p) => used.has(p.id)), nets }
  }, [doc])

  if (!view.parts.length) {
    return (
      <div className="tc-card">
        <h4>{card.title}</h4>
        <p className="tc-empty">No nets — nothing is wired yet</p>
      </div>
    )
  }

  const PW = 92
  const GAP = 34
  const X0 = 58
  const top = 14
  const boxH = 38
  const railY = (k: number): number => top + boxH + 34 + k * 24
  const W = X0 + view.parts.length * (PW + GAP)
  const H = railY(view.nets.length - 1) + 22

  /* Where each terminal leaves its part: spread along the bottom edge. */
  const pinX = new Map<string, number>()
  view.parts.forEach((part, i) => {
    const mine = view.nets.flatMap((n) => n.pins.filter((p) => p.inst === part.id))
    mine.forEach((p, j) => {
      pinX.set(`${p.inst}:${p.port}`, X0 + i * (PW + GAP) + ((j + 1) * PW) / (mine.length + 1))
    })
  })

  return (
    <div className="tc-card">
      <h4>{card.title}</h4>
      <div className="tc-schem">
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label="Schematic">
          {view.nets.map((n, k) => {
            const xs = n.pins.map((p) => pinX.get(`${p.inst}:${p.port}`) ?? 0)
            const color = n.node === 0 ? 'var(--tx-3)' : RAIL[k % RAIL.length]
            const y = railY(k)
            return (
              <g key={n.node} stroke={color} fill={color}>
                <line x1={Math.min(...xs)} x2={Math.max(...xs)} y1={y} y2={y} strokeWidth={1.6} />
                {xs.map((x, j) => (
                  <g key={j}>
                    <line x1={x} x2={x} y1={top + boxH} y2={y} strokeWidth={1.2} />
                    <circle cx={x} cy={y} r={2.6} stroke="none" />
                  </g>
                ))}
                <text x={8} y={y + 3.5} className="tc-schem-net" stroke="none">
                  {n.label}
                </text>
              </g>
            )
          })}
          {view.parts.map((part, i) => {
            const x = X0 + i * (PW + GAP)
            return (
              <g key={part.id}>
                <rect x={x} y={top} width={PW} height={boxH} rx={4} className="tc-schem-box" />
                <text x={x + PW / 2} y={top + 16} textAnchor="middle" className="tc-schem-name">
                  {part.name.length > 13 ? `${part.name.slice(0, 12)}…` : part.name}
                </text>
                <text x={x + PW / 2} y={top + 29} textAnchor="middle" className="tc-schem-kind">
                  {(getPart(part.defId)?.name ?? part.defId).slice(0, 16)}
                </text>
              </g>
            )
          })}
          {[...pinX.entries()].map(([key, x]) => (
            <text key={key} x={x + 3} y={top + boxH + 11} className="tc-schem-pin">
              {key.slice(key.lastIndexOf(':') + 1)}
            </text>
          ))}
        </svg>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* The rest                                                            */
/* ------------------------------------------------------------------ */

/**
 * A picture of the build, as a reply left it.
 *
 * Taken from the canvas a moment after the reply lands — long enough for
 * the models to load and the camera to settle — and kept on the entry.
 */
function Still({ id, shot, preview }: { id: string; shot?: string; preview: PreviewHost }) {
  const setShot = useDrafter((s) => s.setShot)
  const parts = useDoc((s) => s.doc.order.length)
  const due = !shot && preview.liveId === id && preview.paneOpen

  useEffect(() => {
    if (!due) return
    let tries = 0
    const t = window.setInterval(() => {
      tries++
      /* Not on the first tick: the stage exists before the build is drawn. */
      const pic = tries >= 3 ? snapshot() : null
      if (pic) setShot(id, pic)
      if (pic || tries > 12) window.clearInterval(t)
    }, 700)
    return () => window.clearInterval(t)
  }, [due, id, setShot])

  return (
    <button className="tc-still" onClick={preview.openPane} title="Show in the canvas">
      {shot ? <img src={shot} alt="The build at this point" /> : <span className="tc-still-wait" />}
      <span className="tc-still-cap">
        <IconBoard size={13} />
        {shot ? 'Build' : `Build · ${parts} parts`}
        <em>{preview.paneOpen ? 'In the canvas' : 'Open canvas'}</em>
      </span>
    </button>
  )
}

const PORT_NAME: Record<string, string> = {
  mains: 'mains plug', iec: 'IEC inlet', hdmi: 'HDMI', displayport: 'DisplayPort', 'usb-c': 'USB-C', 'usb-a': 'USB-A',
  ethernet: 'Ethernet', thunderbolt: 'Thunderbolt', 'dc-in': 'DC in', 'dc-out': 'DC out', pin: 'pin', mount: 'fixing', face: 'mounting face',
}

/**
 * A part Drafter made, as it was made, and the offer to keep it.
 *
 * The figures are shown because they are the claim: a size, a weight, a
 * price and a draw that came from the model's memory of the product. Saying
 * so here, once, beside them, is what stops anyone buying a shelf to fit a
 * number nobody checked. Keeping it puts it in the library and in front of
 * Drafter for the next build.
 */
function MadeCard({ card }: { card: Extract<Card, { kind: 'made' }> }) {
  const { spec } = card
  const kept = useMyParts((s) => s.parts.some((p) => JSON.stringify(p.spec) === JSON.stringify(spec)))
  const [W, H, D] = spec.size
  const counts = new Map<string, number>()
  for (const p of spec.ports ?? []) counts.set(p.type, (counts.get(p.type) ?? 0) + 1)
  const conns = [...counts].map(([t, n]) => `${n > 1 ? `${n} × ` : ''}${PORT_NAME[t] ?? t}`)
  const figures = [
    `${Math.round(W)} × ${Math.round(H)} × ${Math.round(D)} mm`,
    spec.kg >= 1 ? `${spec.kg.toFixed(1)} kg` : `${Math.round(spec.kg * 1000)} g`,
    ...(spec.watts ? [`${spec.watts} W`] : []),
    ...(spec.price ? [`about $${spec.price.toLocaleString('en-US')}`] : []),
  ]
  return (
    <div className="tc-card tc-made">
      <div className="tc-card-head">
        <h4>Made for this build</h4>
        <span className="tc-made-tag">Figures from memory</span>
      </div>
      <p className="tc-made-name">{spec.name}</p>
      {spec.what ? <p className="tc-made-what">{spec.what}</p> : null}
      <p className="tc-made-figs">{figures.join(' · ')}</p>
      {conns.length ? <p className="tc-made-figs">{conns.join(', ')}</p> : null}
      <div className="tc-made-act">
        {kept ? (
          <span className="tc-made-kept"><IconCheck size={12} /> In your parts</span>
        ) : (
          <button className="btn tc-run" onClick={() => useMyParts.getState().save(spec)}>Save to my parts</button>
        )}
        <span className="tc-made-note">Drafter is not working from a datasheet here. Check the real one before you buy to fit it.</span>
      </div>
    </div>
  )
}

function CardView({
  card, id, onOpenWorkspace, preview,
}: { card: Card; id: string; onOpenWorkspace?: () => void; preview?: PreviewHost }) {
  if (card.kind === 'made') return <MadeCard card={card} />
  if (card.kind === 'diagram') {
    /* Through an image, never into the page: an SVG drawn as a picture
       cannot run anything or fetch anything, whatever is written in it. */
    return (
      <div className="tc-card tc-diagram">
        <h4>{card.title}</h4>
        <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(card.svg)}`} alt={card.title} />
      </div>
    )
  }
  if (card.kind === 'preview') {
    /* In the editor the bench is beside the chat already. */
    if (!preview) return null
    return <Still id={id} shot={card.shot} preview={preview} />
  }
  if (card.kind === 'controls') return <ControlsCard card={card} />
  if (card.kind === 'test') return <TestCard card={card} />
  if (card.kind === 'schematic') return <SchematicCard card={card} />
  if (card.kind === 'table') {
    return (
      <div className="tc-card">
        <h4>{card.title}</h4>
        <table className="tc-table">
          <thead>
            <tr>{card.cols.map((c) => <th key={c}>{c}</th>)}</tr>
          </thead>
          <tbody>
            {card.rows.map((row, i) => (
              <tr key={i}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>
            ))}
          </tbody>
        </table>
        {card.foot ? <p className="tc-foot">{card.foot}</p> : null}
      </div>
    )
  }
  return (
    <div className="tc-card tc-ws">
      <IconBoard size={15} />
      <span>{card.text}</span>
      {onOpenWorkspace ? (
        <button className="btn primary" onClick={onOpenWorkspace}>Open workspace</button>
      ) : (
        <em>On the bench</em>
      )}
    </div>
  )
}

/** Copies a reply, and says so for a moment. */
function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      className="dft-copy"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true)
          window.setTimeout(() => setDone(false), 1400)
        })
      }}
      aria-label="Copy this reply"
    >
      <IconCopy size={12} /> {done ? 'Copied' : 'Copy'}
    </button>
  )
}

function Line({
  entry, onOpenWorkspace, preview,
}: { entry: Entry; onOpenWorkspace?: () => void; preview?: PreviewHost }) {
  const revert = useDrafter((s) => s.revert)
  const busy = useDrafter((s) => s.busy)

  if (entry.kind === 'ask') {
    return (
      <div className="dft-ask">
        <div className="dft-ask-body">
          {entry.about?.length ? (
            <ul className="dft-about dft-about-said">
              {entry.about.slice(0, 4).map((n) => <li key={n}><i /><span>{n}</span></li>)}
              {entry.about.length > 4 ? <li><span>{entry.about.length - 4} more</span></li> : null}
            </ul>
          ) : null}
          {entry.text ? <p>{entry.text}</p> : null}
          {entry.files.length ? (
            <ul className="dft-files">
              {entry.files.map((f) => (
                <li key={f.name}>
                  {f.name}
                  <span>{f.kind === 'image' ? 'image' : `${Math.max(1, Math.round(f.size / 1024))} kB`}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        {entry.before ? (
          <button
            className="btn ghost icon dft-revert"
            onClick={() => revert(entry.id)}
            disabled={busy}
            title="Undo everything this request changed"
            aria-label="Undo this request"
          >
            <IconUndo size={12} />
          </button>
        ) : null}
      </div>
    )
  }
  if (entry.kind === 'say') {
    return (
      <div className="dft-say">
        {entry.text.split(/\n{2,}/).map((para, i) => <p key={i}>{para}</p>)}
        <CopyButton text={entry.text} />
      </div>
    )
  }
  if (entry.kind === 'edit') {
    return (
      <div className="dft-edit">
        <IconPencil size={11} />
        <span>You {entry.lines.join(', ')}</span>
      </div>
    )
  }
  if (entry.kind === 'did') {
    return (
      <div className="dft-did" data-ok={entry.ok}>
        <span className="dft-mark">{entry.ok ? '·' : '!'}</span>
        <code>{entry.text}</code>
      </div>
    )
  }
  if (entry.kind === 'card') {
    return <CardView card={entry.card} id={entry.id} onOpenWorkspace={onOpenWorkspace} preview={preview} />
  }
  return (
    <div className="dft-note" data-code={entry.code ?? ''}>
      {entry.text}
      {entry.code === 'signin' ? (
        <span className="dft-note-act">
          <a className="cr-btn cr-btn-go" href="/signin">Sign in</a>
          <span>Free accounts get 100 credits every month.</span>
        </span>
      ) : null}
      {entry.code === 'no_credits' ? (
        <span className="dft-note-act">
          <button className="cr-btn cr-btn-go" onClick={() => useAccount.getState().openPlans()}>See plans</button>
        </span>
      ) : null}
    </div>
  )
}

/**
 * The transcript.
 *
 * `onOpenWorkspace` is what decides which surface this is: at the
 * dashboard a build card offers to open the editor on it, and in the
 * editor, where you are already looking at the bench, it does not.
 */
/**
 * The steps of one piece of work.
 *
 * Thirteen lines of placing and wiring are the proof of the work, not the
 * answer. While they are happening they are shown as they land; once the
 * reply is finished they fold to one line you can open.
 */
type Did = Extract<Entry, { kind: 'did' }>
type Stage = 'design' | 'place' | 'wire' | 'change' | 'read' | 'plug' | 'check'

const stageOf = (text: string): Stage =>
  text.startsWith('design ') ? 'design' : text.startsWith('+ ') || text.startsWith('made ') ? 'place' : text.startsWith('wire ') ? 'wire' : text.startsWith('plug ') ? 'plug' : /^(fit|netlist|simulat|ran |board check)/.test(text) ? 'check' : /^(move |− |unwire|remove)|· \S+ = /.test(text) ? 'change' : 'read'

const STAGE: Record<Stage, { doing: string; done: (n: number) => string }> = {
  design: { doing: 'Setting out the design', done: () => 'Set out the design' },
  place: { doing: 'Placing parts', done: (n) => `Placed ${n} ${n === 1 ? 'part' : 'parts'}` },
  wire: { doing: 'Running wires', done: (n) => `Ran ${n} ${n === 1 ? 'wire' : 'wires'}` },
  change: { doing: 'Changing the build', done: (n) => `Made ${n} ${n === 1 ? 'change' : 'changes'}` },
  plug: { doing: 'Plugging in', done: (n) => `Plugged in ${n} ${n === 1 ? 'thing' : 'things'}` },
  check: { doing: 'Checking it', done: (n) => `Checked the build${n > 1 ? ` · ${n} checks` : ''}` },
  read: { doing: 'Reading the build', done: (n) => `Read the build${n > 1 ? ` · ${n} lookups` : ''}` },
}

/** The parts a line names, so pointing at the line can point at them. */
function partsNamed(text: string, byName: Map<string, string>): string[] {
  const names =
    text.startsWith('+ ') ? [text.slice(2)]
    : text.startsWith('wire ') ? text.slice(5).split(' · ')[0].split(' → ').map((end) => end.slice(0, end.lastIndexOf(':')))
    : text.startsWith('plug ') ? text.slice(5).split(' · ')[0].split(' → ')
    : text.startsWith('move ') ? [text.slice(5)]
    : text.includes(' · ') ? [text.split(' · ')[0]]
    : []
  return names.map((n) => byName.get(n)).filter((id): id is string => Boolean(id))
}

/**
 * One stage of a piece of work: placing, wiring, changing, reading.
 *
 * Sixty lines of placing and wiring are the proof of the work, not the
 * answer, and read as noise. Said as "placed 26 parts, ran 37 wires" they
 * are the plan the agent followed. A stage opens to its lines, and a line
 * points at the part it is about: hover it and the part lights in the
 * canvas, press it and the part is picked.
 */
function StageRow({ stage, steps, live }: { stage: Stage; steps: Did[]; live: boolean }) {
  const [open, setOpen] = useState(false)
  const instances = useDoc((s) => s.doc.instances)
  const byName = useMemo(() => new Map(Object.values(instances).map((i) => [i.name, i.id])), [instances])
  const failed = steps.filter((x) => !x.ok).length
  const shown = open ? steps : live ? steps.slice(-4) : []
  return (
    <div className="dft-stage" data-live={live} data-open={open}>
      <button className="dft-stage-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="dft-stage-mark">{live ? <i /> : <IconCheck size={11} />}</span>
        <span>{live ? STAGE[stage].doing : STAGE[stage].done(steps.length - failed)}</span>
        {live ? <em>{steps.length}</em> : null}
        {failed ? <em data-bad>{failed} failed</em> : null}
        <IconChevron size={9} className="dft-stage-chev" />
      </button>
      {shown.length ? (
        <div className="dft-stage-rows" onMouseLeave={() => useDoc.getState().setHovered(null)}>
          {shown.map((e) => {
            const ids = partsNamed(e.text, byName)
            return (
              <button
                className="dft-did"
                data-ok={e.ok}
                key={e.id}
                disabled={!ids.length}
                onMouseEnter={() => useDoc.getState().setHovered(ids[0] ?? null)}
                onClick={() => ids.length && useDoc.getState().select(ids)}
              >
                <span className="dft-mark">{e.ok ? '·' : '!'}</span>
                <code>{e.text}</code>
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

function Steps({ steps, live }: { steps: Did[]; live: boolean }) {
  const stages: { stage: Stage; steps: Did[] }[] = []
  for (const s of steps) {
    const stage = stageOf(s.text)
    const last = stages[stages.length - 1]
    if (last && last.stage === stage) last.steps.push(s)
    else stages.push({ stage, steps: [s] })
  }
  return (
    <div className="dft-stages">
      {stages.map((g, i) => (
        <StageRow key={g.steps[0].id} stage={g.stage} steps={g.steps} live={live && i === stages.length - 1} />
      ))}
    </div>
  )
}

export function Transcript({
  entries, busy, onOpenWorkspace, preview,
}: { entries: Entry[]; busy: boolean; onOpenWorkspace?: () => void; preview?: Omit<PreviewHost, 'liveId'> }) {
  const liveId = useMemo(() => {
    for (let i = entries.length - 1; i >= 0; i--) {
      const e = entries[i]
      if (e.kind === 'card' && e.card.kind === 'preview') return e.id
    }
    return null
  }, [entries])
  const host = preview ? { ...preview, liveId } : undefined

  const out: React.ReactNode[] = []
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]
    if (e.kind !== 'did') {
      out.push(<Line key={e.id} entry={e} onOpenWorkspace={onOpenWorkspace} preview={host} />)
      continue
    }
    const run: Extract<Entry, { kind: 'did' }>[] = []
    while (i < entries.length && entries[i].kind === 'did') run.push(entries[i++] as Extract<Entry, { kind: 'did' }>)
    i--
    out.push(<Steps key={run[0].id} steps={run} live={busy && i === entries.length - 1} />)
  }
  return (
    <>
      {out}
      {busy ? <div className="dft-busy">Working</div> : null}
    </>
  )
}
