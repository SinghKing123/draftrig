import { beforeEach, describe, expect, it } from 'vitest'
import '@/parts'
import { Box3, Vector3 } from 'three'
import { getPart, defaultParams } from '@/parts/kernel/registry'
import { buildPart } from '@/parts/kernel/build'
import { cutsOf } from '@/parts/catalog/droid'
import { useDoc } from '@/state/doc'
import { runTool } from './tools'

async function tool(name: string, args: Record<string, unknown>) {
  const out = await runTool(name, JSON.stringify(args))
  return { ...out, result: out.result as Record<string, unknown> }
}

const SHELL = { partId: 'printed-enclosure', params: { width: 116, depth: 74, height: 32, wall: 2, corner: 16 } }

describe('cutting a printed shell', () => {
  beforeEach(() => useDoc.getState().newDoc())

  it('cuts a USB-C port, a button hole and a floor vent, and lists them', async () => {
    const shell = await tool('add_part', SHELL)
    const id = String(shell.result.instanceId)
    expect((await tool('cut_opening', { instanceId: id, face: 'front', for: 'usb-c', at: [-30, 6] })).ok).toBe(true)
    expect((await tool('cut_opening', { instanceId: id, face: 'right', for: 'button', at: [0, 17] })).ok).toBe(true)
    const vent = await tool('cut_opening', { instanceId: id, face: 'floor', w: 30, h: 3, at: [20, 0] })
    expect(vent.ok).toBe(true)
    expect(vent.line).toMatch(/cut 30 × 3 mm on the floor/)
    const params = useDoc.getState().doc.instances[id].params
    expect(cutsOf(params).map((c) => c.face)).toEqual(['front', 'right', 'floor'])
    const def = getPart('printed-enclosure')!
    expect(def.readouts!({ ...defaultParams(def), ...params }).find((r) => r.label === 'Openings')?.value).toMatch(/USB-C on the front/)
  })

  it('still builds the same box, now as panels with holes in them', async () => {
    const def = getPart('printed-enclosure')!
    const base = { ...defaultParams(def), ...SHELL.params }
    const plain = buildPart(def, base)
    const cut = buildPart(def, { ...base, cuts: JSON.stringify([{ face: 'front', for: 'usb-c', at: [0, 8] }, { face: 'left', d: 6, at: [0, 16] }]) })
    const size = (b: Box3) => b.getSize(new Vector3())
    expect(size(cut.bbox).x).toBeCloseTo(size(plain.bbox).x, 0)
    expect(size(cut.bbox).y).toBeCloseTo(size(plain.bbox).y, 0)
    expect(size(cut.bbox).z).toBeCloseTo(size(plain.bbox).z, 0)
  })

  it('says why an opening does not fit, with the room there is', async () => {
    const shell = await tool('add_part', SHELL)
    const id = String(shell.result.instanceId)
    const off = await tool('cut_opening', { instanceId: id, face: 'front', for: 'hdmi', at: [55, 16] })
    expect(off.ok).toBe(false)
    expect(String(off.result.error)).toMatch(/does not fit across the front/)
    const low = await tool('cut_opening', { instanceId: id, face: 'back', d: 12, at: [0, 3] })
    expect(String(low.result.error)).toMatch(/wall runs from/)
  })

  it('takes an opening out again', async () => {
    const shell = await tool('add_part', SHELL)
    const id = String(shell.result.instanceId)
    await tool('cut_opening', { instanceId: id, face: 'front', for: 'led', at: [10, 20] })
    const gone = await tool('cut_opening', { instanceId: id, face: 'front', at: [10, 20], remove: true })
    expect(gone.ok).toBe(true)
    expect(useDoc.getState().doc.instances[id].params.cuts).toBe('')
  })

  it('points to a way through when the part is not a printed shell', async () => {
    const esp = await tool('add_part', { partId: 'esp-board' })
    const out = await tool('cut_opening', { instanceId: String(esp.result.instanceId), face: 'front', for: 'usb-c' })
    expect(out.ok).toBe(false)
    expect(String(out.result.error)).toMatch(/printed-enclosure|make_part/)
  })
})

describe('show: pictures in the chat', () => {
  beforeEach(() => useDoc.getState().newDoc())

  it('draws the schematic once something is wired, and says what to do before', async () => {
    const early = await tool('show', { what: 'schematic' })
    expect(early.ok).toBe(false)
    expect(String(early.result.error)).toMatch(/wire the build first/)
    const a = await tool('add_part', { partId: 'resistor-axial' })
    const b = await tool('add_part', { partId: 'led-5mm', pos: [20, 0, 0] })
    const ta = (a.result.terminals as { ref: string }[])[0].ref
    const tb = (b.result.terminals as { ref: string }[])[0].ref
    await tool('connect', { from: ta, to: tb })
    const out = await tool('show', { what: 'schematic', title: 'LED and its resistor' })
    expect(out.card).toEqual({ kind: 'schematic', title: 'LED and its resistor' })
  })

  it('sets out a table', async () => {
    const out = await tool('show', { what: 'table', title: 'Motors', cols: ['Axis', 'Motor', 'Torque'], rows: [['X', 'NEMA 23', '1.9 N·m'], ['Y', 'NEMA 23', '1.9 N·m']] })
    expect(out.card).toMatchObject({ kind: 'table', cols: ['Axis', 'Motor', 'Torque'] })
  })

  it('shows a drawing it made, without sending the drawing back to the model', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect x="10" y="10" width="80" height="40" fill="none" stroke="#222"/><text x="20" y="35" font-family="sans-serif">PLC</text></svg>'
    const out = await tool('show', { what: 'diagram', title: 'Control', svg })
    expect(out.card).toEqual({ kind: 'diagram', title: 'Control', svg })
    expect(JSON.stringify(out.result)).not.toContain('<svg')
  })

  it('refuses a drawing that could run something', async () => {
    const bad = '<svg viewBox="0 0 10 10"><script>alert(1)</script></svg>'
    expect((await tool('show', { what: 'diagram', svg: bad })).ok).toBe(false)
    const handler = '<svg viewBox="0 0 10 10"><rect onload="x()" /></svg>'
    expect((await tool('show', { what: 'diagram', svg: handler })).ok).toBe(false)
  })
})
