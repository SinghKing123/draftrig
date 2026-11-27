/**
 * The canvas: what the conversation is building, beside it.
 *
 * A chat about a physical thing needs somewhere for the thing to be. This
 * is that place — the build running in 3D, its schematic, and its parts —
 * and it stays put while the conversation scrolls. You talk on the left
 * and watch on the right; a slider in a reply moves the part here.
 *
 * It is not the editor and does not try to be. Nothing here selects or
 * drags. Editing by hand is one quiet link away, for when you want it,
 * and nothing sends you there unasked.
 */

import { useMemo, useState } from 'react'
import { useDoc } from '@/state/doc'
import { TOOLS } from '@/ai/drafter/tools'
import { BuildPreview } from '@/ui/BuildPreview'
import { SchematicCard } from '@/ui/Transcript'
import { IconX } from '@/ui/Icons'

type Tab = 'build' | 'schematic' | 'parts'

const TABS: { id: Tab; label: string }[] = [
  { id: 'build', label: 'Build' },
  { id: 'schematic', label: 'Schematic' },
  { id: 'parts', label: 'Parts' },
]

interface Bill {
  lines: { name: string; qty: number; each: number; line: number }[]
  total: number
}

export function BuildCanvas({ onClose, onEdit }: { onClose: () => void; onEdit: () => void }) {
  const [tab, setTab] = useState<Tab>('build')
  const doc = useDoc((s) => s.doc)
  const wires = Object.keys(doc.connections).length
  /* The same tool an agent prices a build with, so the two cannot differ. */
  const bill = useMemo(() => TOOLS.bill_of_materials.run({}) as Bill, [doc])

  return (
    <aside className="cv" aria-label="Canvas">
      <header className="cv-head">
        <div className="cv-tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} data-on={tab === t.id} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
        <button className="cv-edit" onClick={onEdit} disabled={!doc.order.length}>Edit by hand</button>
        <button className="cv-x" onClick={onClose} aria-label="Close the canvas"><IconX size={13} /></button>
      </header>

      <div className="cv-body">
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
                  <tr><th>Part</th><th>Qty</th><th>Each</th><th>Line</th></tr>
                </thead>
                <tbody>
                  {bill.lines.map((l, i) => (
                    <tr key={i}>
                      <td>{l.name}</td><td>{l.qty}</td><td>${l.each.toFixed(2)}</td><td>${l.line.toFixed(2)}</td>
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
      </div>

      <footer className="cv-foot">
        <span>{doc.order.length} parts</span>
        <span>{wires} wires</span>
        <span>${(bill.total ?? 0).toFixed(2)}</span>
      </footer>
    </aside>
  )
}
