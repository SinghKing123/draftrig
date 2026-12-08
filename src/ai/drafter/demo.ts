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
import type { ControlSpec, Draft, Entry } from './entries'
import { eng, measure } from './measure'
import { runTool } from './tools'
import { STARTERS, type Starter } from '@/io/starters'
import { getPart } from '@/parts/kernel/registry'
import { buildPart } from '@/parts/kernel/build'
import { actuatorRating } from '@/parts/catalog/motionrig'
import { findRig } from '@/sim/rig'
import { POD_PARTS, POD_WIRES, podPort } from '@/io/droid'

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** The pace things appear at. Fast enough to watch, slow enough to read. */
const STEP = 230

type Emit = (draft: Draft) => void

/** Run a real tool, show its line, hand back what it returned. */
async function call(emit: Emit, tool: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const out = await runTool(tool, JSON.stringify(args))
  emit({ kind: 'did', text: out.line, ok: out.ok })
  if (out.card) emit({ kind: 'card', card: out.card })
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

/** The design closest to what was typed. With nothing to go on, the biggest machine there is. */
export function designFor(said: string): Starter {
  const words = said.toLowerCase().match(/[a-z0-9]+/g) ?? []
  const machines = STARTERS.filter((s) => s.kind === 'build')
  const score = (s: Starter): number => {
    const title = s.title.toLowerCase().split(/\W+/)
    const tags = s.tags.flatMap((t) => t.toLowerCase().split(/\W+/))
    return words.reduce((n, w) => n + (w.length < 3 ? 0 : title.includes(w) ? 3 : tags.includes(w) ? 1 : 0), 0)
  }
  return machines.reduce((best, s) => (score(s) > score(best) ? s : best), machines[0])
}

/** What the platform carries and what its legs can push, worked out from the parts. */
function platformFigures(): string {
  const { doc } = useDoc.getState()
  const rig = findRig(doc)
  if (!rig) return ''
  const DRIVER = 85
  const grams = [...rig.riders].reduce((sum, id) => {
    const inst = doc.instances[id]
    const def = getPart(inst.defId)
    return sum + (def ? buildPart(def, inst.params).mass : 0)
  }, 0)
  const total = grams / 1000 + DRIVER
  const leg = rig.legs[0]
  const rise = (leg.rod.y - leg.foot.y) / leg.rod.distanceTo(leg.foot)
  const each = (total * 9.81) / (rig.legs.length * rise)
  const r = actuatorRating(doc.instances[leg.id].params)
  return (
    `The platform, the cockpit and an ${DRIVER} kg driver come to ${Math.round(total)} kg, so each leg holds ${Math.round(each / 10) * 10} N at rest. ` +
    `A 750 W servo on a 10 mm screw pushes ${Math.round(r.force / 10) * 10} N at up to ${Math.round(r.speed)} mm/s, so there is plenty left for throwing it about. `
  )
}

async function machine(emit: Emit, said: string): Promise<void> {
  const design = designFor(said)
  await call(emit, 'search_parts', { query: design.tags[0] ?? design.title, limit: 4 })
  const out = await call(emit, 'use_design', { design: design.id })
  const parts = Array.isArray(out.parts) ? out.parts.length : 0
  if (!parts) {
    emit({ kind: 'note', text: 'The design could not be placed.' })
    return
  }
  const fit = (await call(emit, 'check_fit', {})) as { overlaps?: unknown[] }
  await call(emit, 'run_simulation', {})
  const bill = (await call(emit, 'bill_of_materials', {})) as { total?: number }

  const { doc } = useDoc.getState()
  const m = measure(doc)
  const supply = doc.order.find((id) => doc.instances[id]?.defId === 'outlet-mains')
  const amps = supply ? m.amps(supply) : null
  emit({
    kind: 'say',
    text:
      `${design.blurb}. ${parts} parts at their real sizes, joined by ${Number(out.wires ?? 0)} wires. ` +
      platformFigures() +
      (fit.overlaps?.length === 0 ? 'Nothing collides. ' : '') +
      (amps ? `Running, it draws ${eng(amps, 'A')} from the wall. ` : '') +
      (bill.total ? `The parts come to about $${Math.round(bill.total).toLocaleString('en-US')}.` : '') +
      (findRig(doc) ? ' It is running now: watch the legs.' : ''),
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
/* A beeper on a bike: one search, one made part, the pod on the bar   */
/* ------------------------------------------------------------------ */

/** Where the bar's top is on the bike front end made below, mm. */
const BAR = { y: 975, r: 11.1, z: 80 }

/**
 * The request that went wrong on the live site: "a beeper for a bike using an
 * ESP32 and a speaker". The model searched eleven times, found no handlebar,
 * placed nothing and spent the month's credits.
 *
 * This is the turn it should have taken. Everything is asked for in one
 * search. The bike is not a catalogue part, so it is made — the front end,
 * at a real bike's size, as the thing the pod attaches to — and the chat
 * says so and offers to keep it. The pod is the droid pod's proven layout
 * on the bar, ahead of it, so the speaker fires down past the tube.
 */
async function bikeBeeper(emit: Emit): Promise<void> {
  await call(emit, 'search_parts', {
    queries: ['bicycle', 'esp32', 'i2s amplifier', 'speaker', 'lipo cell', 'usb-c charger', 'boost converter', 'push button', 'slide switch', '3d printed enclosure'],
  })

  const bike = await call(emit, 'make_part', {
    name: 'Bicycle front end, 700c, 720 mm flat bar',
    what: 'Your bike: front wheel, fork, head tube, stem and a 720 mm flat bar with 22.2 mm grips. Stands in for the real one.',
    size: [720, BAR.y + BAR.r, 700],
    kg: 3.2,
    price: 0,
    color: '#2B2E33',
    finish: 'metal',
    shapes: [
      { kind: 'cyl', axis: 'x', r: 340, h: 28, at: [0, 340, 0], color: '#17191C' },
      { kind: 'cyl', axis: 'x', r: 22, h: 100, at: [0, 340, 0], color: '#9AA0A8' },
      { kind: 'box', size: [12, 400, 26], at: [-48, 545, 0] },
      { kind: 'box', size: [12, 400, 26], at: [48, 545, 0] },
      { kind: 'box', size: [120, 30, 44], at: [0, 760, 0] },
      { kind: 'cyl', axis: 'y', r: 22, h: 150, at: [0, 850, -20] },
      { kind: 'box', size: [40, 38, 100], at: [0, 945, 30] },
      { kind: 'cyl', axis: 'x', r: 15.9, h: 120, at: [0, BAR.y, BAR.z] },
      { kind: 'cyl', axis: 'x', r: BAR.r, h: 720, at: [0, BAR.y, BAR.z] },
      { kind: 'cyl', axis: 'x', r: 16, h: 130, at: [-295, BAR.y, BAR.z], color: '#141518' },
      { kind: 'cyl', axis: 'x', r: 16, h: 130, at: [295, BAR.y, BAR.z], color: '#141518' },
    ],
    ports: [{ id: 'bar', type: 'face', at: [-150, BAR.y + BAR.r, BAR.z], label: 'Handlebar, 22.2 mm' }],
    pos: [0, 0, 0],
  })
  if (!bike.instanceId) {
    emit({ kind: 'note', text: 'The bike could not be made.' })
    return
  }

  /* The pod: the droid pod's layout, sat on the bar left of the stem and
     pushed forward so the grille in its floor is clear of the tube. */
  const at: [number, number, number] = [-150 - 70, BAR.y + BAR.r, BAR.z + 30]
  const ids: Record<string, string> = {}
  for (const part of POD_PARTS) {
    if (part.key === 'droid' || part.key === 'plate') continue
    const pos = [part.pos[0] + at[0], part.pos[1] + at[1], part.pos[2] + at[2]]
    const label = part.key === 'tray' ? 'Beeper pod' : part.label
    const out = await call(emit, 'add_part', { partId: part.partId, label, pos, rot: part.rot ?? [0, 0, 0], params: part.params ?? {} })
    ids[part.key] = String(out.instanceId ?? '')
  }
  const btn = await call(emit, 'add_part', { partId: 'pushbutton-tactile', label: 'Horn button', pos: [-262, BAR.y + BAR.r, BAR.z], params: { capColor: '#E8E9EB' } })
  ids.btn = String(btn.instanceId ?? '')
  if (!Object.values(ids).every(Boolean)) {
    emit({ kind: 'note', text: 'The pod could not be placed — a part it needs is missing from the catalogue.' })
    return
  }
  for (const [from, to, color] of [...POD_WIRES, ['esp:io4', 'btn:a1', '#D8DADD'], ['btn:b1', 'esp:gnd', '#1C1F24']] as [string, string, string][]) {
    const [fk, fp] = from.split(':')
    const [tk, tp] = to.split(':')
    await call(emit, 'connect', { from: `${ids[fk]}:${podPort(fk, fp)}`, to: `${ids[tk]}:${podPort(tk, tp)}`, color })
  }
  const fit = (await call(emit, 'check_fit', {})) as { overlaps?: unknown[]; floating?: unknown[] }
  await call(emit, 'netlist', {})
  await call(emit, 'run_simulation', {})
  const bill = (await call(emit, 'bill_of_materials', {})) as { total?: number }
  useDoc.getState().requestFrame('all')

  const m = measure(useDoc.getState().doc)
  /* The amplifier's draw is what sizes the cell: read it from the solver, never guess it. */
  const i = m.amps(ids.amp)
  emit({
    kind: 'say',
    text:
      'A beeper pod that sits on top of the handlebar, left of the stem, with its speaker firing down through a grille just ahead of the bar. ' +
      'Press the button by the left grip and the ESP32 plays a horn sound from the microSD card through a MAX98357A I2S amplifier into a 40 mm 4 Ω speaker. ' +
      'A 1000 mAh cell runs it through a 5 V boost, and charges over USB-C. ' +
      (i && Math.abs(i) > 1e-3 ? `The amplifier draws ${eng(Math.abs(i), 'A')} from the 5 V rail while a sound plays at 60 % volume. ` : '') +
      (fit.overlaps?.length === 0 ? 'Nothing collides. ' : '') +
      (bill.total ? `The parts come to about $${Math.round(bill.total)}. ` : '') +
      'The catalogue has no bicycle, so I made the front end at a typical 700c size with a 720 mm bar; its figures are from memory, so measure your bar width and height and correct them on the part. ' +
      'The pod holds to the bar with a printed saddle and two straps; seal the lid seam if you ride in rain.',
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

interface Supply { id: string; port: string; name: string; volts: number }

/** Where the build gets its power: one reading for each supply in it. */
function supplies(limit: number): Supply[] {
  const { doc } = useDoc.getState()
  const m = measure(doc)
  const out: Supply[] = []
  for (const id of doc.order) {
    const inst = doc.instances[id]
    const def = getPart(inst?.defId ?? '')
    const port = def?.electrical?.supplies?.find((p) => m.volts(id, p))
    const volts = port ? m.volts(id, port) : null
    if (port && volts) out.push({ id, port, name: inst.name, volts })
  }
  return out.slice(0, limit)
}

async function adjust(emit: Emit): Promise<void> {
  await call(emit, 'document_state', {})
  const { doc } = useDoc.getState()
  /* What a person would reach for on the finished thing: one of each kind of part with a control on it. */
  const seen = new Set<string>()
  const controls: ControlSpec[] = []
  for (const id of doc.order) {
    const inst = doc.instances[id]
    const def = getPart(inst?.defId ?? '')
    const p = def?.params.find((q) => q.group === 'Control' && q.type === 'number')
    if (!def || !p || p.type !== 'number' || seen.has(def.id)) continue
    seen.add(def.id)
    controls.push({ instanceId: id, key: p.key, label: `${inst.name}: ${p.label.toLowerCase()}`, min: p.min, max: p.max, step: p.step })
  }
  const from = supplies(1)[0]
  if (!controls.length || !from) return schematic(emit)
  emit({ kind: 'say', text: 'These write straight to the parts, and the reading under them is solved again on every change.' })
  await wait(STEP)
  emit({
    kind: 'card',
    card: { kind: 'controls', title: 'Controls', controls: controls.slice(0, 3), probes: [{ label: `${from.name}, current`, kind: 'amps', instanceId: from.id }] },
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
  const from = supplies(4)
  if (!from.length) return schematic(emit)
  await call(emit, 'netlist', {})
  emit({ kind: 'say', text: 'Every supply in the build, with the limits it should stay inside. Run it after any change.' })
  await wait(STEP)
  emit({
    kind: 'card',
    card: {
      kind: 'test',
      title: 'Supplies',
      probes: from.map((x) => ({ label: x.name, kind: 'volts' as const, instanceId: x.id, portId: x.port, min: x.volts * 0.94, max: x.volts * 1.06 })),
    },
  })
}

/* ------------------------------------------------------------------ */
/* 5. A costed parts list                                              */
/* ------------------------------------------------------------------ */

async function bom(emit: Emit): Promise<void> {
  const out = await call(emit, 'bill_of_materials', {})
  const lines = (Array.isArray(out.lines) ? out.lines : []) as { name: string; qty: number; each: number; line: number }[]
  if (!lines.length) return machine(emit, '')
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
    text: `The biggest line is ${dear.name}${dear.qty > 1 ? `, ${dear.qty} of them` : ''}: $${dear.line.toFixed(2)} of $${Number(out.total ?? 0).toFixed(2)}.`,
  })
}

/* ------------------------------------------------------------------ */

const TOUR = [adjust, schematic, test, bom]

/**
 * Give the next prepared reply.
 *
 * The first request gets the finished design nearest to it, because every
 * other reply needs something on the bench to act on. After that the order
 * is fixed, round the other four, and `entries` only says where it has got to.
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

  if (/\b(bike|bicycle|cycle|handlebar|beeper|horn)\b/i.test(said) && !find('made-part')) return bikeBeeper(emit)
  if (/(droid|astromech|r2|r4|r5)/i.test(said) && !find('toy-astromech')) return droidPod(emit)
  if (find('toy-astromech')) return podSheet(emit)
  if (/xbox|playstation|ps5|console/i.test(said) && !find('console-game')) return consoleSetup(emit, said)
  if (/air ?fryer|kettle|kitchen|toaster|microwave/i.test(said) && !find('appliance-kitchen')) return kitchenSetup(emit)
  if (find('console-game') || find('appliance-kitchen')) return podSheet(emit, 'Everything placed, priced. Cords are counted; the desk and the worktop are in at a typical price.')
  if (!useDoc.getState().doc.order.length) return machine(emit, said)
  const done = entries.filter(
    (e) => e.kind === 'card' && e.card.kind !== 'workspace' && e.card.kind !== 'preview',
  ).length
  return TOUR[done % TOUR.length](emit)
}
