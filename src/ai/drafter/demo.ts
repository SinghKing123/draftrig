/**
 * Prepared replies, for a site with no model behind it.
 *
 * Until a key is connected there is nothing to answer a request, and a
 * chat that can only say "no model connected" shows nobody what the
 * product is. So with no model, whatever is typed gets the next of five
 * prepared replies — and the important word is prepared, not faked.
 *
 * Nothing here is a recording. Each reply calls the same tools a model
 * would call, against the document that is open: the parts it places are
 * real parts, the wires are real wires, the slider it hands you writes to
 * a real parameter and the current beside it is solved from the netlist
 * every time you move it. The only scripted thing is the choice of what
 * to do next, which is the one part a model would have made itself.
 *
 * It is labelled. The first reply of a conversation says that responses
 * are prepared and what switches the real thing on, because a demo that
 * passes itself off as the product is a lie the first off-script request
 * exposes.
 *
 * The five are chosen to cover what the chat can hand back, one each:
 * a build, controls, a schematic, a test, and a costed parts list.
 */

import { useDoc } from '@/state/doc'
import type { Draft, Entry } from './entries'
import { eng, measure } from './measure'
import { runTool } from './tools'

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** The pace things appear at. Fast enough to watch, slow enough to read. */
const STEP = 230

type Emit = (draft: Draft) => void

/** Run a real tool, show its line, hand back what it returned. */
async function call(emit: Emit, tool: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const out = await runTool(tool, JSON.stringify(args))
  emit({ kind: 'did', text: out.line, ok: out.ok })
  await wait(STEP)
  return (out.result ?? {}) as Record<string, unknown>
}

/** The first part of a kind on the bench, if there is one. */
function find(defId: string): string | null {
  const { doc } = useDoc.getState()
  return doc.order.find((id) => doc.instances[id]?.defId === defId) ?? null
}

/* ------------------------------------------------------------------ */
/* 1. A build                                                          */
/* ------------------------------------------------------------------ */

async function build(emit: Emit): Promise<void> {
  await call(emit, 'search_parts', { query: 'led', limit: 4 })

  const add = async (partId: string, label: string, pos: number[], params: Record<string, unknown> = {}) =>
    String((await call(emit, 'add_part', { partId, label, pos, params })).instanceId ?? '')

  const bb = await add('breadboard', 'Breadboard', [0, 0, 0], { size: '830' })
  const bat = await add('battery-holder', 'Battery pack', [-190, 0, 90], { cell: 'aa', count: 3 })
  const res = await add('resistor-axial', 'R1', [-25.4, 9, 9.5], { value: 220, watt: '0.25', pitch: 10.16 })
  const led = await add('led-5mm', 'LED1', [0, 9, 9.5], { color: 'red' })
  const gnd = await add('ground', 'Ground', [60, 9, 22.9])
  /* A prepared reply still reports what happened. If a part would not
     place, say so and stop, rather than describing a build that is not
     there. */
  if (![bb, bat, res, led, gnd].every(Boolean)) {
    emit({ kind: 'note', text: 'The demo build could not be placed — a part it needs is missing from the catalogue.' })
    return
  }
  if (res) await runTool('move_part', JSON.stringify({ instanceId: res, rot: [0, 90, 0] }))

  const wire = (from: string, to: string, color: string) => call(emit, 'connect', { from, to, color })
  await wire(`${bat}:p`, `${bb}:pos-near-4`, '#E34B4B')
  await wire(`${bat}:n`, `${bb}:neg-near-4`, '#1C1F24')
  await wire(`${bb}:pos-near-14`, `${res}:1`, '#E34B4B')
  await wire(`${res}:2`, `${led}:a`, '#E3A64B')
  await wire(`${led}:c`, `${bb}:neg-near-20`, '#1C1F24')
  await wire(`${gnd}:gnd`, `${bb}:neg-near-24`, '#3DD68C')

  await call(emit, 'netlist', {})
  useDoc.getState().requestFrame('all')

  const m = measure(useDoc.getState().doc)
  const i = led ? m.amps(led) : null
  emit({
    kind: 'say',
    text:
      'Three AA cells, R1 at 220R in series with a red LED, on an 830-point breadboard with the rails carrying supply and return.' +
      (i ? ` The solver puts ${eng(i, 'A')} through LED1, inside its 20 mA rating.` : ''),
  })
  await wait(STEP)
  emit({ kind: 'card', card: { kind: 'preview' } })
}

/* ------------------------------------------------------------------ */
/* 2. Controls                                                         */
/* ------------------------------------------------------------------ */

async function adjust(emit: Emit): Promise<void> {
  await call(emit, 'document_state', {})
  const res = find('resistor-axial')
  const led = find('led-5mm')
  const bat = find('battery-holder')
  if (!res || !led) return build(emit)

  emit({
    kind: 'say',
    text: 'These are the three values that set the LED current. They write straight to the parts — the readings are solved again on every change.',
  })
  await wait(STEP)
  emit({
    kind: 'card',
    card: {
      kind: 'controls',
      title: 'LED drive',
      controls: [
        { instanceId: res, key: 'value', label: 'R1 resistance', min: 47, max: 1000, step: 1 },
        ...(bat ? [{ instanceId: bat, key: 'count', label: 'Cells in series', min: 1, max: 4, step: 1 }] : []),
        { instanceId: led, key: 'color', label: 'LED colour' },
      ],
      probes: [
        { label: 'LED current', kind: 'amps', instanceId: led, min: 0.002, max: 0.02 },
        ...(bat ? [{ label: 'Supply', kind: 'volts' as const, instanceId: bat, portId: 'p' }] : []),
      ],
    },
  })
}

/* ------------------------------------------------------------------ */
/* 3. A schematic                                                      */
/* ------------------------------------------------------------------ */

async function schematic(emit: Emit): Promise<void> {
  const nl = await call(emit, 'netlist', {})
  const nets = Array.isArray(nl.nets) ? nl.nets.length : 0
  emit({ kind: 'card', card: { kind: 'schematic', title: 'Schematic, from the wiring' } })
  await wait(STEP)
  emit({
    kind: 'say',
    text: `Drawn from the netlist rather than from a picture of it: ${nets} nets, each a rail, each part dropped onto the rails its terminals are on. Rewire the build and this redraws.`,
  })
}

/* ------------------------------------------------------------------ */
/* 4. A test                                                           */
/* ------------------------------------------------------------------ */

async function test(emit: Emit): Promise<void> {
  const res = find('resistor-axial')
  const led = find('led-5mm')
  const bat = find('battery-holder')
  if (!res || !led) return build(emit)

  await call(emit, 'netlist', {})
  emit({
    kind: 'say',
    text: 'Three checks with limits: the supply is what the cells should give, the LED is lit but under its rating, and R1 is dropping the difference. Run it after any change.',
  })
  await wait(STEP)
  emit({
    kind: 'card',
    card: {
      kind: 'test',
      title: 'Bench test',
      probes: [
        ...(bat ? [{ label: 'Supply voltage', kind: 'volts' as const, instanceId: bat, portId: 'p', min: 1.2, max: 6.6 }] : []),
        { label: 'LED current', kind: 'amps', instanceId: led, min: 0.002, max: 0.02 },
        { label: 'LED anode', kind: 'volts', instanceId: led, portId: 'a', min: 1.5, max: 3.6 },
      ],
    },
  })
}

/* ------------------------------------------------------------------ */
/* 5. A costed parts list                                              */
/* ------------------------------------------------------------------ */

async function bom(emit: Emit): Promise<void> {
  const out = await call(emit, 'bill_of_materials', {})
  const lines = (Array.isArray(out.lines) ? out.lines : []) as { name: string; qty: number; each: number; line: number }[]
  if (!lines.length) return build(emit)
  const dear = [...lines].sort((a, b) => b.line - a.line)[0]
  emit({
    kind: 'card',
    card: {
      kind: 'table',
      title: 'Bill of materials',
      cols: ['Part', 'Qty', 'Each', 'Line'],
      rows: lines.map((l) => [l.name, String(l.qty), `$${l.each.toFixed(2)}`, `$${l.line.toFixed(2)}`]),
      foot: `Total $${Number(out.total ?? 0).toFixed(2)} · typical single-unit prices, not quotes`,
    },
  })
  await wait(STEP)
  emit({
    kind: 'say',
    text: `${dear.name} is the expensive line at $${dear.line.toFixed(2)}. The resistor and LED together are under a dollar; a smaller breadboard is the only saving worth making.`,
  })
}

/* ------------------------------------------------------------------ */

const TOUR = [adjust, schematic, test, bom]

/**
 * Give the next prepared reply.
 *
 * What was typed is not read. The order is fixed — build first, because
 * every other reply needs something on the bench to act on, then round
 * the other four — and `entries` is only consulted to find the place.
 */
export async function runDemoTurn(entries: Entry[], emit: Emit): Promise<void> {
  const first = !entries.some((e) => e.kind === 'card' || e.kind === 'did')
  if (first) {
    emit({
      kind: 'note',
      code: 'demo',
      text: 'Prepared demo — no model is connected, so replies follow a set tour. Everything they place, draw and measure is live.',
    })
  }
  await wait(STEP)

  if (!find('led-5mm')) return build(emit)
  const done = entries.filter(
    (e) => e.kind === 'card' && e.card.kind !== 'workspace' && e.card.kind !== 'preview',
  ).length
  return TOUR[done % TOUR.length](emit)
}
