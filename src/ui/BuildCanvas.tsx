/**
 * The canvas: what the conversation is building, beside it, to work on.
 *
 * A chat about a physical thing needs somewhere for the thing to be, and
 * that place has to be more than a picture. This is the build running in
 * 3D with its outline down one side; pick a part and its values, wires
 * and readings come up, to change where you are. The other sheets are the
 * same build read other ways: as a schematic, as a bill, as a list of
 * what is wrong with it, as meters on a live circuit.
 *
 * What is done here by hand is told to the agent with the next request,
 * and what is picked out here is what "this" means in it. The full editor
 * — wiring by hand, the board, the sketch — is one button away and opens
 * on the same build.
 */

import { useEffect, useMemo, useState } from 'react'
import { useDoc } from '@/state/doc'
import { useSim } from '@/state/sim'
import { useBench, type BenchTab } from '@/state/bench'
import { editsSince, useDrafter } from '@/state/drafter'
import { TOOLS } from '@/ai/drafter/tools'
import { getPart, unitPrice } from '@/parts/kernel/registry'
import type { ParamSpec, ParamValue, Vec3 } from '@/parts/kernel/types'
import { BuildPreview } from '@/ui/BuildPreview'
import { SchematicCard } from '@/ui/Transcript'
import {
  IconCheck, IconCopy, IconEye, IconEyeOff, IconList, IconPencil, IconRedo, IconRotate, IconSearch,
  IconTrash, IconUndo, IconWarning, IconX,
} from '@/ui/Icons'

const TABS: { id: BenchTab; label: string }[] = [
  { id: 'build', label: 'Build' },
  { id: 'schematic', label: 'Schematic' },
  { id: 'parts', label: 'Parts' },
  { id: 'checks', label: 'Checks' },
  { id: 'meters', label: 'Meters' },
]

interface Bill {
  /** `made` is set for a part Drafter made, whose figures are from memory. */
  lines: { name: string; qty: number; each: number; line: number; made?: string }[]
  total: number
}

interface Check {
  level: 'error' | 'warning'
  text: string
  instanceId?: string
}

/* ------------------------------------------------------------------ */
/* Numbers                                                              */
/* ------------------------------------------------------------------ */

/** Amps, volts and watts at the size people say them. */
function si(value: number, unit: string): string {
  const a = Math.abs(value)
  if (a === 0) return `0 ${unit}`
  if (a >= 1000) return `${(value / 1000).toFixed(2)} k${unit}`
  if (a >= 1) return `${value.toFixed(2)} ${unit}`
  if (a >= 1e-3) return `${(value * 1e3).toFixed(1)} m${unit}`
  return `${(value * 1e6).toFixed(0)} µ${unit}`
}

/** A number you type, kept as text until you leave it. */
function Num({
  value, onCommit, unit, step = 1, min, max, label,
}: {
  value: number
  onCommit: (v: number) => void
  unit?: string
  step?: number
  min?: number
  max?: number
  label: string
}) {
  const shown = Number.isInteger(value) ? String(value) : String(Number(value.toFixed(3)))
  const [text, setText] = useState(shown)
  useEffect(() => setText(shown), [shown])
  const commit = (): void => {
    const v = Number(text)
    if (!Number.isFinite(v)) return setText(shown)
    const held = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v))
    if (held !== value) onCommit(held)
    else setText(shown)
  }
  return (
    <span className="wb-num">
      <input
        type="number"
        aria-label={label}
        value={text}
        step={step}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') setText(shown)
        }}
      />
      {unit ? <i>{unit}</i> : null}
    </span>
  )
}

/* ------------------------------------------------------------------ */
/* The outline                                                          */
/* ------------------------------------------------------------------ */

function Outline() {
  const doc = useDoc((s) => s.doc)
  const selection = useDoc((s) => s.selection)
  const hovered = useDoc((s) => s.hovered)
  const [find, setFind] = useState('')
  const q = find.trim().toLowerCase()
  const rows = doc.order
    .map((id) => doc.instances[id])
    .filter((i) => i && (!q || i.name.toLowerCase().includes(q) || (getPart(i.defId)?.name ?? '').toLowerCase().includes(q)))

  return (
    <div className="wb-outline">
      <label className="wb-find">
        <IconSearch size={12} />
        <input value={find} onChange={(e) => setFind(e.target.value)} placeholder={`${doc.order.length} parts`} aria-label="Find a part" />
      </label>
      <div className="wb-rows" onMouseLeave={() => useDoc.getState().setHovered(null)}>
        {rows.map((inst) => (
          <div
            key={inst.id}
            className="wb-row"
            data-on={selection.includes(inst.id)}
            data-hover={hovered === inst.id}
            data-hidden={Boolean(inst.hidden)}
            onMouseEnter={() => useDoc.getState().setHovered(inst.id)}
          >
            <button
              className="wb-row-name"
              onClick={(e) => (e.shiftKey ? useDoc.getState().toggleSelect(inst.id) : useDoc.getState().select([inst.id]))}
              title={getPart(inst.defId)?.name ?? inst.defId}
            >
              {inst.name}
            </button>
            <button
              className="wb-row-eye"
              onClick={() => useDoc.getState().toggleHidden(inst.id)}
              aria-label={inst.hidden ? `Show ${inst.name}` : `Hide ${inst.name}`}
            >
              {inst.hidden ? <IconEyeOff size={12} /> : <IconEye size={12} />}
            </button>
          </div>
        ))}
        {!rows.length ? <p className="wb-none">No part by that name</p> : null}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* The picked part                                                      */
/* ------------------------------------------------------------------ */

function Param({ spec, value, set }: { spec: ParamSpec; value: ParamValue | undefined; set: (v: ParamValue) => void }) {
  if (spec.type === 'number') {
    const v = typeof value === 'number' ? value : spec.default
    return <Num label={spec.label} value={v} unit={spec.unit} step={spec.step ?? 1} min={spec.min} max={spec.max} onCommit={set} />
  }
  if (spec.type === 'enum') {
    return (
      <select aria-label={spec.label} value={String(value ?? spec.default)} onChange={(e) => set(e.target.value)}>
        {spec.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    )
  }
  if (spec.type === 'bool') {
    return <input type="checkbox" aria-label={spec.label} checked={value === true} onChange={(e) => set(e.target.checked)} />
  }
  if (spec.type === 'color') {
    return <input type="color" aria-label={spec.label} value={String(value ?? spec.default)} onChange={(e) => set(e.target.value)} />
  }
  if (spec.type === 'code') {
    return <em>{String(value ?? spec.default).split('\n').length} lines · full editor</em>
  }
  return (
    <input
      type="text"
      aria-label={spec.label}
      defaultValue={String(value ?? spec.default)}
      key={String(value ?? spec.default)}
      onBlur={(e) => e.target.value !== String(value ?? spec.default) && set(e.target.value)}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  )
}

function Picked({ id }: { id: string }) {
  const inst = useDoc((s) => s.doc.instances[id])
  const connections = useDoc((s) => s.doc.connections)
  const instances = useDoc((s) => s.doc.instances)
  const amps = useSim((s) => s.instI[id])
  const watts = useSim((s) => s.power[id])
  const propose = useBench((s) => s.propose)
  const [more, setMore] = useState(false)
  if (!inst) return null
  const def = getPart(inst.defId)
  const d = useDoc.getState()
  const specs = (def?.params ?? []).filter((p) => !p.showIf || p.showIf(inst.params))
  const shown = more ? specs : specs.slice(0, 6)
  const wires = Object.values(connections).filter((c) => c.a.instanceId === id || c.b.instanceId === id)
  const price = def ? unitPrice(def, inst.params) : 0
  const pos = (axis: 0 | 1 | 2, v: number): void => {
    const next = [...inst.pos] as Vec3
    next[axis] = v
    d.moveInstance(id, next, true)
  }

  return (
    <section className="wb-insp" aria-label={`${inst.name}, selected`}>
      <header>
        <input
          className="wb-insp-name"
          aria-label="Name"
          defaultValue={inst.name}
          key={inst.name}
          onBlur={(e) => {
            const next = e.target.value.trim()
            if (next && next !== inst.name) d.renameInstance(id, next.slice(0, 40))
          }}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
        <button onClick={() => d.clearSelection()} aria-label="Let go of this part"><IconX size={12} /></button>
      </header>
      <p className="wb-insp-kind">
        {def?.name ?? inst.defId}
        {price ? <b>${price.toFixed(2)}</b> : null}
      </p>

      {amps !== undefined || watts !== undefined ? (
        <p className="wb-insp-live">
          <i /> {si(amps ?? 0, 'A')} · {si(watts ?? 0, 'W')}
        </p>
      ) : null}

      {shown.length ? (
        <dl className="wb-grid">
          {shown.map((spec) => (
            <div key={spec.key}>
              <dt>{spec.label}</dt>
              <dd><Param spec={spec} value={inst.params[spec.key]} set={(v) => d.setParam(id, spec.key, v, true)} /></dd>
            </div>
          ))}
        </dl>
      ) : null}
      {specs.length > 6 ? (
        <button className="wb-more" onClick={() => setMore(!more)}>{more ? 'Fewer' : `${specs.length - 6} more`}</button>
      ) : null}

      <dl className="wb-grid wb-pos">
        <div>
          <dt>Position</dt>
          <dd>
            <Num label="X" value={inst.pos[0]} onCommit={(v) => pos(0, v)} />
            <Num label="Height" value={inst.pos[1]} onCommit={(v) => pos(1, v)} />
            <Num label="Z" value={inst.pos[2]} unit="mm" onCommit={(v) => pos(2, v)} />
          </dd>
        </div>
      </dl>

      {wires.length ? (
        <div className="wb-wires">
          <p>{wires.length} {wires.length === 1 ? 'wire' : 'wires'}</p>
          <ul>
            {wires.slice(0, more ? 40 : 5).map((c) => {
              const mine = c.a.instanceId === id ? c.a : c.b
              const other = c.a.instanceId === id ? c.b : c.a
              return (
                <li key={c.id}>
                  <span style={{ background: c.color ?? 'var(--ink-4)' }} />
                  <code>{mine.portId}</code>
                  <button onClick={() => d.select([other.instanceId])} title="Pick the part at the other end">
                    {instances[other.instanceId]?.name ?? other.instanceId}:{other.portId}
                  </button>
                  <button className="wb-wire-x" onClick={() => d.disconnect([c.id])} aria-label="Pull this wire"><IconX size={10} /></button>
                </li>
              )
            })}
          </ul>
          {wires.length > 5 && !more ? <button className="wb-more" onClick={() => setMore(true)}>{wires.length - 5} more</button> : null}
        </div>
      ) : null}

      <div className="wb-acts">
        <button onClick={() => d.rotateInstance(id, [inst.rot[0], (inst.rot[1] + 90) % 360, inst.rot[2]], true)} title="Turn a quarter (R)">
          <IconRotate size={12} /> Turn
        </button>
        <button onClick={() => d.duplicateSelection()} title="Duplicate (Ctrl D)"><IconCopy size={12} /> Copy</button>
        <button className="danger" onClick={() => d.removeInstances([id])} title="Delete (Del)"><IconTrash size={12} /> Delete</button>
      </div>

      <div className="wb-ask">
        <p><IconPencil size={11} /> Ask Drafter about it</p>
        <button onClick={() => propose(`What does ${inst.name} do in this build, and what is it wired to?`)}>Explain</button>
        <button onClick={() => propose(`Find a cheaper part that can replace ${inst.name} and swap it in.`)}>Cheaper</button>
        <button onClick={() => propose(`Check that ${inst.name} is rated for what this build asks of it.`)}>Check rating</button>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ */
/* What is wrong with it                                                */
/* ------------------------------------------------------------------ */

/** The solver's complaints and the netlist's, a moment after the build stops changing. */
function useChecks(): { checks: Check[]; nets: number } {
  const doc = useDoc((s) => s.doc)
  const issues = useSim((s) => s.issues)
  const [read, setRead] = useState<{ errors: string[]; warnings: string[]; nets: number }>({ errors: [], warnings: [], nets: 0 })
  useEffect(() => {
    const t = window.setTimeout(() => {
      const nl = TOOLS.netlist.run({}) as { nets?: unknown[]; errors?: string[]; warnings?: string[] }
      setRead({ errors: nl.errors ?? [], warnings: nl.warnings ?? [], nets: nl.nets?.length ?? 0 })
    }, 350)
    return () => window.clearTimeout(t)
  }, [doc])
  const checks = useMemo(() => {
    const out: Check[] = []
    const seen = new Set<string>()
    const add = (c: Check): void => {
      if (seen.has(c.text)) return
      seen.add(c.text)
      out.push(c)
    }
    for (const text of read.errors) add({ level: 'error', text })
    for (const i of issues) add({ level: i.severity, text: i.message, instanceId: i.instanceId })
    for (const text of read.warnings) add({ level: 'warning', text })
    return out.sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1))
  }, [read, issues])
  return { checks, nets: read.nets }
}

function Checks({ checks, nets }: { checks: Check[]; nets: number }) {
  const parts = useDoc((s) => s.doc.order.length)
  const propose = useBench((s) => s.propose)
  const setTab = useBench((s) => s.setTab)
  if (!checks.length) {
    return (
      <div className="wb-clear">
        <IconCheck size={18} />
        <p>Nothing wrong found</p>
        <small>{parts} parts and {nets} nets read by the solver</small>
      </div>
    )
  }
  return (
    <div className="wb-checks">
      <header>
        <p>{checks.length} {checks.length === 1 ? 'thing' : 'things'} to look at</p>
        <button onClick={() => propose(`Fix these problems in the build:\n${checks.map((c) => `- ${c.text}`).join('\n')}`)}>
          <IconPencil size={11} /> Ask Drafter to fix all
        </button>
      </header>
      <ul>
        {checks.map((c) => (
          <li key={c.text} data-level={c.level}>
            <IconWarning size={13} />
            <span>{c.text}</span>
            {c.instanceId ? (
              <button
                onClick={() => {
                  useDoc.getState().select([c.instanceId!])
                  setTab('build')
                }}
              >
                Show
              </button>
            ) : null}
            <button onClick={() => propose(`Fix this: ${c.text}`)}>Fix</button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* The circuit, metered                                                 */
/* ------------------------------------------------------------------ */

function Meters() {
  const instances = useDoc((s) => s.doc.instances)
  const amps = useSim((s) => s.instI)
  const power = useSim((s) => s.power)
  const running = useSim((s) => s.running)
  const setTab = useBench((s) => s.setTab)
  const rows = Object.keys(instances)
    .map((id) => ({ id, name: instances[id].name, a: amps[id] ?? 0, w: power[id] ?? 0 }))
    .filter((r) => Math.abs(r.a) > 1e-7 || r.w > 1e-7)
    .sort((x, y) => y.w - x.w)
  const total = rows.reduce((sum, r) => sum + r.w, 0)
  const top = rows[0]?.w || 1

  if (!rows.length) {
    return (
      <div className="wb-clear">
        <p>{running ? 'Nothing is drawing current' : 'The circuit is switched off'}</p>
        <small>{running ? 'A build with no supply, or no closed loop, reads zero everywhere.' : 'Switch it on from the Build sheet.'}</small>
      </div>
    )
  }
  return (
    <div className="wb-meters">
      <header>
        <p>{si(total, 'W')} dissipated</p>
        <small>{rows.length} parts carrying current, live</small>
      </header>
      <table className="tc-table">
        <thead><tr><th>Part</th><th>Current</th><th>Power</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.id}
              onMouseEnter={() => useDoc.getState().setHovered(r.id)}
              onMouseLeave={() => useDoc.getState().setHovered(null)}
              onClick={() => {
                useDoc.getState().select([r.id])
                setTab('build')
              }}
            >
              <td>{r.name}</td>
              <td>{si(r.a, 'A')}</td>
              <td>{r.w > 1e-7 ? si(r.w, 'W') : '–'}</td>
              <td className="wb-bar"><i style={{ width: `${Math.max(2, (r.w / top) * 100)}%` }} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* The canvas                                                           */
/* ------------------------------------------------------------------ */

/** Keys, when the canvas has something picked and nobody is typing. */
function useBenchKeys(): void {
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
      const d = useDoc.getState()
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        return e.shiftKey ? d.redo() : d.undo()
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        return d.redo()
      }
      if (!d.selection.length) return
      if (e.key === 'Escape') return d.clearSelection()
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        return d.removeInstances(d.selection)
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault()
        return d.duplicateSelection()
      }
      if (e.key.toLowerCase() === 'r' && !mod) {
        return d.transformInstances(
          d.selection.map((id) => {
            const r = d.doc.instances[id].rot
            return { id, rot: [r[0], (r[1] + 90) % 360, r[2]] as Vec3 }
          }),
          true,
        )
      }
      const step = e.shiftKey ? 1 : 5
      const by: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
      const move = by[e.key]
      if (move) {
        e.preventDefault()
        d.transformInstances(
          d.selection.map((id) => {
            const p = d.doc.instances[id].pos
            return { id, pos: [p[0] + move[0], p[1], p[2] + move[1]] as Vec3 }
          }),
          true,
        )
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
}

export function BuildCanvas({ onClose, onEdit }: { onClose: () => void; onEdit: () => void }) {
  const tab = useBench((s) => s.tab)
  const setTab = useBench((s) => s.setTab)
  const outline = useBench((s) => s.outline)
  const doc = useDoc((s) => s.doc)
  const selection = useDoc((s) => s.selection)
  const canUndo = useDoc((s) => s.past.length > 0)
  const canRedo = useDoc((s) => s.future.length > 0)
  const running = useSim((s) => s.running)
  const busy = useDrafter((s) => s.busy)
  const chatId = useDrafter((s) => s.activeId)
  const wires = Object.keys(doc.connections).length
  /* The same tool an agent prices a build with, so the two cannot differ. */
  const bill = useMemo(() => TOOLS.bill_of_materials.run({}) as Bill, [doc])
  const { checks, nets } = useChecks()
  const errors = checks.filter((c) => c.level === 'error').length
  useBenchKeys()

  /* Counted a moment after the last change, and never during a turn: what
     changes then is the agent's doing, not yours. */
  const [hand, setHand] = useState(0)
  useEffect(() => {
    if (busy) return setHand(0)
    const t = window.setTimeout(() => setHand(editsSince(chatId).length), 300)
    return () => window.clearTimeout(t)
  }, [doc, busy, chatId])

  const one = selection.length === 1 ? selection[0] : null
  /* The column beside the stage: the outline, and under it whatever is picked. */
  const side = tab === 'build' && doc.order.length > 0 && (outline || selection.length > 0)
  const priciest = Math.max(1, ...(bill.lines ?? []).map((l) => l.line))

  return (
    <aside className="cv wb" aria-label="Canvas">
      <header className="cv-head">
        <div className="cv-tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} data-on={tab === t.id} onClick={() => setTab(t.id)}>
              {t.label}
              {t.id === 'checks' && checks.length ? <b data-level={errors ? 'error' : 'warning'}>{checks.length}</b> : null}
            </button>
          ))}
        </div>
        <div className="wb-tools">
          <button onClick={() => useBench.getState().toggleOutline()} data-on={outline} title="Outline" aria-label="Outline"><IconList size={14} /></button>
          <button onClick={() => useDoc.getState().undo()} disabled={!canUndo} title="Undo (Ctrl Z)" aria-label="Undo"><IconUndo size={14} /></button>
          <button onClick={() => useDoc.getState().redo()} disabled={!canRedo} title="Redo (Ctrl Shift Z)" aria-label="Redo"><IconRedo size={14} /></button>
        </div>
        <button className="cv-edit" onClick={onEdit} disabled={!doc.order.length} title="Wire by hand, lay out the board, write the sketch">
          Full editor
        </button>
        <button className="cv-x" onClick={onClose} aria-label="Close the canvas"><IconX size={13} /></button>
      </header>

      <div className="cv-body" data-side={side}>
        {side ? (
          <div className="wb-side">
            {outline ? <Outline /> : null}
            {one ? <Picked id={one} /> : null}
            {selection.length > 1 ? (
              <section className="wb-insp wb-many">
                <header>
                  <b>{selection.length} parts picked</b>
                  <button onClick={() => useDoc.getState().clearSelection()} aria-label="Let go"><IconX size={12} /></button>
                </header>
                <div className="wb-acts">
                  <button onClick={() => useDoc.getState().duplicateSelection()}><IconCopy size={12} /> Copy</button>
                  <button className="danger" onClick={() => useDoc.getState().removeInstances(selection)}><IconTrash size={12} /> Delete</button>
                </div>
              </section>
            ) : null}
          </div>
        ) : null}
        {/* Kept mounted behind the other tabs: the circuit goes on running
            and the camera stays where you left it. */}
        <div className="cv-stage" hidden={tab !== 'build'}>
          <BuildPreview />
        </div>
        {tab === 'schematic' && (
          <div className="cv-sheet">
            <SchematicCard card={{ kind: 'schematic', title: 'Schematic' }} />
          </div>
        )}
        {tab === 'parts' && (
          <div className="cv-sheet">
            {bill.lines?.length ? (
              <table className="tc-table">
                <thead>
                  <tr><th>Part</th><th>Qty</th><th>Each</th><th>Line</th><th /></tr>
                </thead>
                <tbody>
                  {bill.lines.map((l, i) => (
                    <tr key={i}>
                      <td>{l.name}{l.made ? <span className="tc-made-tag tc-made-inline" title={l.made}>from memory</span> : null}</td><td>{l.qty}</td><td>${l.each.toFixed(2)}</td><td>${l.line.toFixed(2)}</td>
                      <td className="wb-bar"><i style={{ width: `${l.line ? Math.max(2, (l.line / priciest) * 100) : 0}%` }} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="tc-empty">Nothing built yet</p>
            )}
            {bill.lines?.length ? <p className="tc-foot">Typical single-unit prices, not quotes</p> : null}
          </div>
        )}
        {tab === 'checks' && <div className="cv-sheet"><Checks checks={checks} nets={nets} /></div>}
        {tab === 'meters' && <div className="cv-sheet"><Meters /></div>}
      </div>

      <footer className="cv-foot wb-foot">
        <span>{doc.order.length} parts</span>
        <span>{wires} wires</span>
        <button data-level={errors ? 'error' : checks.length ? 'warning' : 'ok'} onClick={() => setTab('checks')}>
          <i /> {checks.length ? `${checks.length} to check` : 'No problems'}
        </button>
        <span data-live={running}><i /> {running ? 'Live' : 'Off'}</span>
        {hand ? <span className="wb-hand" title="Sent to Drafter with your next message">{hand} by hand</span> : null}
        <span>${(bill.total ?? 0).toFixed(2)}</span>
      </footer>
    </aside>
  )
}
