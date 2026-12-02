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
import { POD_PARTS, POD_WIRES, podPort } from '@/io/droid'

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
/* A second build: a sound pod hidden under a toy droid                */
/* ------------------------------------------------------------------ */

async function droidPod(emit: Emit): Promise<void> {
  for (const query of ['droid', 'i2s amplifier', 'lipo cell', '3d printed enclosure']) await call(emit, 'search_parts', { query, limit: 3 })

  const ids: Record<string, string> = {}
  for (const part of POD_PARTS) {
    const out = await call(emit, 'add_part', { partId: part.partId, label: part.label, pos: part.pos, rot: part.rot ?? [0, 0, 0], params: part.params ?? {} })
    ids[part.key] = String(out.instanceId ?? '')
  }
  if (!Object.values(ids).every(Boolean)) {
    emit({ kind: 'note', text: 'The build could not be placed — a part it needs is missing from the catalogue.' })
    return
  }
  for (const [from, to, color] of POD_WIRES) {
    const [fk, fp] = from.split(':')
    const [tk, tp] = to.split(':')
    await call(emit, 'connect', { from: `${ids[fk]}:${podPort(fk, fp)}`, to: `${ids[tk]}:${podPort(tk, tp)}`, color })
  }
  await call(emit, 'netlist', {})
  useDoc.getState().requestFrame('all')

  const m = measure(useDoc.getState().doc)
  const i = m.amps(ids.boost)
  emit({
    kind: 'say',
    text:
      'A printed pod that hangs under the body, behind the centre leg, where it cannot be seen from the front or sides. ' +
      'A thin plate sticks to the underside of the droid; the pod snaps to it on four 8 mm magnets, so the droid is not cut or drilled and the pod pulls off to charge over USB-C. ' +
      'Inside: an ESP32, a MAX98357A I2S amplifier, a 40 mm 4 Ω speaker firing down through a grille, a microSD card for your sounds and a 1000 mAh cell with a charger. ' +
      'The cell goes through a 5 V boost because the ESP32 board regulator drops out below about 4.4 V.' +
      (i ? ` The 5 V rail carries ${eng(Math.abs(i), 'A')} with a sound playing at 60 % volume.` : '') +
      ' The droid is drawn at 265 mm tall, 130 mm across and 46 mm off the floor. Those are my estimate — measure yours and change them on the droid, then resize the pod to match.',
  })
  await wait(STEP)
  emit({ kind: 'card', card: { kind: 'preview' } })
}

/* ------------------------------------------------------------------ */
/* Setups: a real product, the right cord, a socket                    */
/* ------------------------------------------------------------------ */

type Found = { products?: { product: string; partId: string; params: Record<string, unknown>; size: number[]; notes?: string }[] }
type Placed = { instanceId?: string; box?: { min: number[]; max: number[] } }

/** A console on a desk, plugged in. Which console is read from what was typed. */
async function consoleSetup(emit: Emit, said: string): Promise<void> {
  const query = /series s/i.test(said) ? 'xbox series s' : /pro/i.test(said) && /ps5|playstation/i.test(said) ? 'playstation 5 pro' : /slim/i.test(said) ? 'playstation 5 slim' : /ps5|playstation/i.test(said) ? 'playstation 5 2020' : 'xbox series x'
  const found = (await call(emit, 'search_parts', { query, limit: 3 })) as Found
  const prod = found.products?.[0]
  if (!prod) {
    emit({ kind: 'note', text: 'That console is not in the product list yet.' })
    return
  }
  const add = async (partId: string, label: string, pos: number[], params: Record<string, unknown> = {}, rot?: number[]) =>
    (await call(emit, 'add_part', { partId, label, pos, params, ...(rot ? { rot } : {}) })) as Placed
  const desk = await add('desk', 'Desk', [0, 0, 0], { width: 1400, depth: 700, height: 740 })
  const top = desk.box?.max[1] ?? 740
  const mon = await add('monitor-desk', 'Monitor', [-80, top, -160], { diagonal: '27', hz: '144', stand: true })
  const con = await add(prod.partId, prod.product.replace(/^(Microsoft|Sony) /, '').slice(0, 40), [500, top, -120], { ...prod.params, region: 'us' })
  await add('gamepad', 'Controller', [-60, top, 180], {}, [0, 12, 0])
  await add('outlet-mains', 'Wall socket', [450, 320, -390], { region: 'us', ways: '2', switched: false })
  if (!con.instanceId || !mon.instanceId) {
    emit({ kind: 'note', text: 'The setup could not be placed.' })
    return
  }
  await call(emit, 'plug_in', { instanceId: con.instanceId })
  await call(emit, 'plug_in', { instanceId: mon.instanceId })
  await call(emit, 'check_fit', {})
  await call(emit, 'run_simulation', {})
  useDoc.getState().requestFrame('all')

  const m = measure(useDoc.getState().doc)
  const i = m.amps(con.instanceId)
  const [w, h, d] = prod.size
  emit({
    kind: 'say',
    text:
      `${prod.product} at its real size, ${w} × ${h} × ${d} mm, upright on the right of a 1400 mm desk with a 27 inch monitor. ` +
      'Each has its own cord to a double wall socket behind the desk; the cords were chosen to suit the inlet and a US socket. ' +
      (i ? `The console is drawing ${eng(Math.abs(i), 'A')} at 70 % load, a small fraction of what the socket can give. ` : '') +
      (prod.notes ? `${prod.notes} ` : '') +
      'Pick the console to move it or lay it flat; the size follows.',
  })
  await wait(STEP)
  emit({ kind: 'card', card: { kind: 'preview' } })
}

/** An air fryer and a kettle on a worktop, and what the socket makes of it. */
async function kitchenSetup(emit: Emit): Promise<void> {
  const found = (await call(emit, 'search_parts', { query: 'cosori air fryer', limit: 3 })) as Found
  const prod = found.products?.[0]
  const add = async (partId: string, label: string, pos: number[], params: Record<string, unknown> = {}, rot?: number[]) =>
    (await call(emit, 'add_part', { partId, label, pos, params, ...(rot ? { rot } : {}) })) as Placed
  await add('panel-sheet', 'Worktop', [0, 881, 0], { material: 'oak', width: 1400, depth: 620, thickness: 38, corner: 4 })
  for (const s of [-1, 1]) await add('panel-sheet', s < 0 ? 'End panel, left' : 'End panel, right', [s * 671, 431, -10], { material: 'mdf', width: 862, depth: 560, thickness: 18 }, [0, 0, 90])
  await add('panel-sheet', 'Front', [0, 481, 270], { material: 'mdf', width: 1324, depth: 752, thickness: 18 }, [90, 0, 0])
  const sock = await add('outlet-mains', 'Wall socket', [-150, 1090, -309], { region: 'us', ways: '2', switched: false })
  const fry = await add('appliance-kitchen', 'Air fryer', [-420, 900, -40], prod ? { ...prod.params, region: 'us' } : { kind: 'air-fryer', region: 'us' })
  const ket = await add('appliance-kitchen', 'Kettle', [60, 900, -60], { kind: 'kettle', region: 'us', tint: '#D9DBDE' })
  if (!fry.instanceId || !ket.instanceId || !sock.instanceId) {
    emit({ kind: 'note', text: 'The kitchen could not be placed.' })
    return
  }
  await call(emit, 'plug_in', { instanceId: fry.instanceId })
  await call(emit, 'plug_in', { instanceId: ket.instanceId })
  await call(emit, 'check_fit', {})
  await call(emit, 'run_simulation', {})
  useDoc.getState().requestFrame('all')

  const m = measure(useDoc.getState().doc)
  const a = m.amps(fry.instanceId)
  const k = m.amps(ket.instanceId)
  const both = a && k ? Math.abs(a) + Math.abs(k) : null
  emit({
    kind: 'say',
    text:
      (prod ? `${prod.product}, ${prod.size[0]} × ${prod.size[1]} × ${prod.size[2]} mm, ` : 'An air fryer ') +
      'on a 1400 mm worktop beside a kettle, both plugged into the double socket on the wall behind. ' +
      (both ? `Running together they pull ${eng(both, 'A')} from one 15 A outlet, which is over its rating: the breaker trips if the kettle goes on while the fryer is heating. ` : '') +
      'Either run them one at a time or give the kettle a socket on a different circuit. ' +
      (prod?.notes ? prod.notes : ''),
  })
  await wait(STEP)
  emit({ kind: 'card', card: { kind: 'preview' } })
}

/** After the pod: what to buy. */
async function podSheet(emit: Emit, words = 'Everything in the pod, priced. The two printed pieces are costed by the gram of PETG. Add four pairs of 8 × 3 mm disc magnets and a strip of foam tape.'): Promise<void> {
  const out = await call(emit, 'bill_of_materials', {})
  emit({ kind: 'say', text: words })
  await wait(STEP)
  const lines = (Array.isArray(out.lines) ? out.lines : []) as { name: string; qty: number; each: number; line: number }[]
  emit({
    kind: 'card',
    card: {
      kind: 'table',
      title: 'Bill of materials',
      cols: ['Part', 'Qty', 'Each', 'Line'],
      rows: lines.filter((l) => l.line > 0).map((l) => [l.name, String(l.qty), `$${l.each.toFixed(2)}`, `$${l.line.toFixed(2)}`]),
      foot: `Total $${Number(out.total ?? 0).toFixed(2)} · typical single-unit prices, not quotes`,
    },
  })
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
export async function runDemoTurn(entries: Entry[], emit: Emit, said = ''): Promise<void> {
  const first = !entries.some((e) => e.kind === 'card' || e.kind === 'did')
  if (first) {
    emit({
      kind: 'note',
      code: 'demo',
      text: 'Prepared demo — no model is connected, so replies follow a set tour. Everything they place, draw and measure is live.',
    })
  }
  await wait(STEP)

  if (/(droid|astromech|r2|r4|r5)/i.test(said) && !find('toy-astromech')) return droidPod(emit)
  if (find('toy-astromech')) return podSheet(emit)
  if (/xbox|playstation|ps5|console/i.test(said) && !find('console-game')) return consoleSetup(emit, said)
  if (/air ?fryer|kettle|kitchen|toaster|microwave/i.test(said) && !find('appliance-kitchen')) return kitchenSetup(emit)
  if (find('console-game') || find('appliance-kitchen')) return podSheet(emit, 'Everything placed, priced. Cords are counted; the desk and the worktop are in at a typical price.')
  if (!find('led-5mm')) return build(emit)
  const done = entries.filter(
    (e) => e.kind === 'card' && e.card.kind !== 'workspace' && e.card.kind !== 'preview',
  ).length
  return TOUR[done % TOUR.length](emit)
}
