/**
 * One reading of a build, without the editor running.
 *
 * The simulator in the editor is a clock: it steps the circuit sixty
 * times a second and publishes what it finds. A card in a conversation
 * that says "LED current 11.8 mA" does not need a clock, it needs an
 * answer, and it has to be able to give one at the dashboard where no
 * editor is mounted and nothing is ticking.
 *
 * So this builds the netlist the solver would build, steps it far enough
 * to settle, and reads it. Same matrices, same device models, no engine —
 * which is also why a slider in the conversation can re-measure on every
 * change without starting anything.
 */

import type { Doc } from '@/state/doc'
import { buildNetlist, portKey } from '@/sim/circuit/netlist'
import { GROUND } from '@/sim/circuit/mna'

export interface Reading {
  /** `instanceId:portId` → volts. */
  volts: (instanceId: string, portId: string) => number | null
  /** Amps through a part's principal device, unsigned. */
  amps: (instanceId: string) => number | null
  errors: string[]
  warnings: string[]
  converged: boolean
}

/** Steps taken before reading. Enough for anything without an oscillator. */
const SETTLE = 40
const DT = 1e-4

export function measure(doc: Doc): Reading {
  const nl = buildNetlist(doc)
  let converged = true
  if (!nl.errors.length) {
    try {
      for (let i = 0; i < SETTLE; i++) {
        const r = nl.circuit.step(DT)
        converged = r.converged !== false
      }
    } catch {
      converged = false
    }
  }
  return {
    volts: (instanceId, portId) => {
      const node = nl.nodeOf.get(portKey(instanceId, portId))
      if (node === undefined || nl.errors.length) return null
      const v = nl.circuit.voltage(node)
      return Number.isFinite(v) ? v : null
    },
    amps: (instanceId) => {
      const dev = nl.devices.find((d) => d.instanceId === instanceId)
      if (!dev || nl.errors.length) return null
      const i = Math.abs(nl.circuit.deviceCurrent(dev.index))
      return Number.isFinite(i) ? i : null
    },
    errors: nl.errors,
    warnings: nl.warnings,
    converged,
  }
}

/** 0.0118 → "11.8 mA". The editor's own notation, for the cards. */
export function eng(value: number, unit: string): string {
  const a = Math.abs(value)
  if (a === 0) return `0 ${unit}`
  const steps: [number, string][] = [
    [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'],
  ]
  for (const [scale, prefix] of steps) {
    if (a >= scale) {
      const n = value / scale
      return `${Math.abs(n) >= 100 ? n.toFixed(0) : Math.abs(n) >= 10 ? n.toFixed(1) : n.toFixed(2)} ${prefix}${unit}`
    }
  }
  return `${value.toExponential(1)} ${unit}`
}

/* ------------------------------------------------------------------ */
/* Nets, as a schematic means them                                     */
/* ------------------------------------------------------------------ */

export interface ENet {
  /** True for the net the solver uses as 0 V. */
  ground: boolean
  /** `instanceId:portId`, every terminal on the net. */
  members: string[]
}

/**
 * Terminals grouped by what is wired to what.
 *
 * The solver's own nodes are not this. To the solver a wire is a device —
 * it has resistance, it drops voltage, it can overheat — so the two ends
 * of a jumper are two nodes with a small resistor between them. That is
 * right for measuring and wrong for drawing: a schematic of a breadboard
 * build would show every terminal on a net of its own. Here the wires are
 * what they are on a schematic, which is the same point.
 */
export function electricalNets(doc: Doc): { nets: ENet[]; errors: string[]; warnings: string[] } {
  const nl = buildNetlist(doc)
  const parent = new Map<number, number>()
  const find = (x: number): number => {
    let r = x
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r) as number
    parent.set(x, r)
    return r
  }
  for (const node of nl.netMembers.keys()) parent.set(node, node)
  for (const c of Object.values(doc.connections)) {
    const a = nl.nodeOf.get(portKey(c.a.instanceId, c.a.portId))
    const b = nl.nodeOf.get(portKey(c.b.instanceId, c.b.portId))
    if (a === undefined || b === undefined) continue
    const ra = find(a)
    const rb = find(b)
    /* Ground wins the merge, so the net that holds node 0 is still found. */
    if (ra !== rb) parent.set(ra === GROUND ? rb : ra, ra === GROUND ? ra : rb)
  }
  const by = new Map<number, string[]>()
  for (const [node, members] of nl.netMembers) {
    const r = find(node)
    by.set(r, [...(by.get(r) ?? []), ...members])
  }
  const nets = [...by.entries()].map(([r, members]) => ({ ground: r === GROUND, members }))
  return { nets, errors: nl.errors, warnings: nl.warnings }
}
