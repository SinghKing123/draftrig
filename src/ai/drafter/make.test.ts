import { beforeEach, describe, expect, it } from 'vitest'
import '@/parts'
import { allParts, getPart, searchParts } from '@/parts/kernel/registry'
import { Vector3 } from 'three'
import { buildPart } from '@/parts/kernel/build'
import { MADE_ID, checkSpec, madeParams, specOf } from '@/parts/catalog/made'
import { useDoc } from '@/state/doc'
import { useMyParts } from '@/state/myParts'
import { runTool } from './tools'
import type { Draft } from './entries'

/** Run a tool the way the loop does and hand back its JSON. */
async function tool(name: string, args: Record<string, unknown>) {
  const out = await runTool(name, JSON.stringify(args))
  return { ...out, result: out.result as Record<string, unknown> }
}

const MAC_MINI = {
  name: 'Mac mini (M4)',
  what: 'Small desktop computer',
  size: [127, 50, 127],
  kg: 0.67,
  price: 599,
  watts: 65,
  color: '#C9CCD1',
  finish: 'metal',
  ports: [
    { id: 'power', type: 'iec', face: 'back' },
    { id: 'hdmi', type: 'hdmi', face: 'back' },
    { id: 'tb1', type: 'thunderbolt', face: 'back' },
    { id: 'eth', type: 'ethernet', face: 'back' },
    { id: 'usbc_front', type: 'usb-c', face: 'front' },
  ],
}

describe('a made part', () => {
  it('is checked before it is drawn', () => {
    expect('error' in checkSpec({ size: [1, 2, 3] })).toBe(true)
    expect('error' in checkSpec({ name: 'x', size: [1, 2] })).toBe(true)
    const out = checkSpec({ name: 'Huge', size: [99999, 10, 10], kg: 2, price: 1, ports: [{ type: 'warp-drive' }, { type: 'mains' }, { type: 'iec' }] })
    if (!('spec' in out)) throw new Error(out.error)
    expect(out.spec.size[0]).toBe(20000)
    expect(out.spec.ports?.map((p) => p.type)).toEqual(['mains'])
    expect(out.notes.join(' ')).toMatch(/clamped/)
    expect(out.notes.join(' ')).toMatch(/warp-drive/)
  })

  it('draws at the size it was made, plugs in, and weighs and costs what it was given', () => {
    const out = checkSpec(MAC_MINI)
    if (!('spec' in out)) throw new Error(out.error)
    const def = getPart(MADE_ID)!
    const params = madeParams(out.spec)
    const built = buildPart(def, { ...Object.fromEntries(def.params.map((p) => [p.key, p.default])), ...params })
    const size = built.bbox.getSize(new Vector3())
    expect(size.x).toBeGreaterThan(126)
    expect(size.x).toBeLessThan(132)
    expect(size.y).toBeGreaterThan(49)
    const ids = built.ports.map((p) => p.id)
    expect(ids).toEqual(expect.arrayContaining(['l', 'n', 'e', 'hdmi', 'tb1', 'eth', 'usbc_front']))
    expect(built.ports.find((p) => p.id === 'l')?.bundle?.standard).toBe('iec-c14')
    expect(def.price!(params)).toBe(599)
    expect(def.mass!(params)).toBeCloseTo(670)
    expect(def.nameOf!(params)).toBe('Mac mini (M4)')
    expect(def.madeBy!(params)).toMatch(/figures from memory/)
  })

  it('stretches with the size someone corrects it to, ports and all', () => {
    const out = checkSpec(MAC_MINI)
    if (!('spec' in out)) throw new Error(out.error)
    const def = getPart(MADE_ID)!
    const base = { ...Object.fromEntries(def.params.map((p) => [p.key, p.default])), ...madeParams(out.spec) }
    const wide = buildPart(def, { ...base, width: 254 })
    expect(wide.bbox.max.x - wide.bbox.min.x).toBeGreaterThan(250)
  })

  it('is not in the library or in search, only reached through a tool', () => {
    expect(allParts().some((p) => p.id === MADE_ID)).toBe(false)
    expect(searchParts('made part').some((p) => p.id === MADE_ID)).toBe(false)
    expect(specOf({ spec: 'not json' }).name).toBe('Made part')
  })
})

describe('make_part, through the tools', () => {
  beforeEach(() => {
    useDoc.getState().newDoc()
    useMyParts.setState({ parts: [] })
  })

  it('places the part, hands back its terminals and a card to keep it', async () => {
    const out = await tool('make_part', { ...MAC_MINI, pos: [0, 740, 0] })
    expect(out.ok).toBe(true)
    expect(out.line).toMatch(/made Mac mini \(M4\) · figures from memory/)
    expect(out.card?.kind).toBe('made')
    const id = String(out.result.instanceId)
    expect(useDoc.getState().doc.instances[id].name).toBe('Mac mini (M4)')
    const refs = (out.result.terminals as { ref: string }[]).map((t) => t.ref)
    expect(refs).toContain(`${id}:hdmi`)
    /* The spec is the part's own business: it is not read back to the model. */
    expect(out.result.params).not.toHaveProperty('spec')
  })

  it('is plugged in, simulated and priced like any catalogue part', async () => {
    const made = await tool('make_part', { ...MAC_MINI, pos: [0, 0, 0] })
    const id = String(made.result.instanceId)
    await tool('add_part', { partId: 'outlet-mains', pos: [300, 300, -100] })
    const plug = await tool('plug_in', { instanceId: id })
    expect(plug.ok).toBe(true)
    expect(plug.result.cord).toBeTruthy()
    const bill = await tool('bill_of_materials', {})
    const line = (bill.result.lines as { name: string; each: number; made?: string }[]).find((l) => l.name === 'Mac mini (M4)')
    expect(line?.each).toBe(599)
    expect(line?.made).toMatch(/figures from memory/)
  })

  it('places a second of the same with like:, and a kept one with mine:', async () => {
    const made = await tool('make_part', MAC_MINI)
    const again = await tool('add_part', { partId: `like:${String(made.result.instanceId)}`, pos: [200, 0, 0] })
    expect(again.ok).toBe(true)
    expect(useDoc.getState().doc.instances[String(again.result.instanceId)].name).toBe('Mac mini (M4)')

    const spec = specOf(useDoc.getState().doc.instances[String(made.result.instanceId)].params)
    const key = useMyParts.getState().save(spec)
    expect(useMyParts.getState().save(spec)).toBe(key)
    const found = await tool('search_parts', { query: 'mac mini' })
    expect((found.result.yours as { partId: string }[])[0].partId).toBe(`mine:${key}`)
    const kept = await tool('add_part', { partId: `mine:${key}`, pos: [-200, 0, 0] })
    expect(kept.ok).toBe(true)
    expect(useDoc.getState().doc.instances[String(kept.result.instanceId)].defId).toBe(MADE_ID)
  })

  it('refuses a made part without a spec, and a nameless one', async () => {
    expect((await tool('add_part', { partId: MADE_ID })).ok).toBe(false)
    expect((await tool('make_part', { size: [10, 10, 10], kg: 1, price: 1 })).ok).toBe(false)
  })

  it('wires a DC input like any terminal pair', async () => {
    const made = await tool('make_part', {
      name: 'Bar-end light', size: [30, 30, 60], kg: 0.08, price: 25, watts: 2,
      ports: [{ id: 'vin', type: 'dc-in', volts: 5, face: 'back' }],
    })
    const id = String(made.result.instanceId)
    const refs = (made.result.terminals as { ref: string }[]).map((t) => t.ref)
    expect(refs).toEqual([`${id}:vin`, `${id}:vin_gnd`])
  })
})

describe('search_parts, several things at once', () => {
  it('answers every query in one call and says which found nothing', async () => {
    const out = await tool('search_parts', { queries: ['esp32', 'i2s amplifier', 'zzz flux capacitor'] })
    const results = out.result.results as { query: string; found: number }[]
    expect(results.map((r) => r.query)).toEqual(['esp32', 'i2s amplifier', 'zzz flux capacitor'])
    expect(results[0].found).toBeGreaterThan(0)
    expect(out.result.nothing_for).toEqual(['zzz flux capacitor'])
    expect(out.line).toMatch(/search 3 things/)
  })

  it('gives each hit its size, so laying out needs no second round', async () => {
    const out = await tool('search_parts', { query: 'esp32' })
    const first = (out.result.parts as { partId: string; size?: number[] }[])[0]
    expect(first.partId).toBe('esp-board')
    expect(first.size?.length).toBe(3)
  })
})

describe('the request that went wrong on the live site', () => {
  it('a beeper for a bike: one search, a made bike, the pod placed, wired and checked', async () => {
    const { runDemoTurn } = await import('./demo')
    useDoc.getState().newDoc()
    const out: Draft[] = []
    await runDemoTurn([], (d) => out.push(d), 'make a beeper for a bike using an esp32 and a speaker')
    const lines = out.filter((d) => d.kind === 'did').map((d) => (d as { text: string }).text)
    expect(lines.filter((l) => l.startsWith('search')).length).toBe(1)
    expect(lines.some((l) => l.startsWith('made Bicycle front end'))).toBe(true)
    expect(out.some((d) => d.kind === 'card' && d.card.kind === 'made')).toBe(true)
    expect(out.filter((d) => d.kind === 'did' && !d.ok).map((d) => (d as { text: string }).text)).toEqual([])
    const { doc } = useDoc.getState()
    expect(doc.order.length).toBeGreaterThanOrEqual(10)
    expect(doc.connectionOrder.length).toBeGreaterThanOrEqual(18)
    const said = out.filter((d) => d.kind === 'say').map((d) => (d as { text: string }).text).join('\n')
    expect(said).toMatch(/Nothing collides/)
    expect(said).toMatch(/figures are from memory/)
  }, 60000)
})
