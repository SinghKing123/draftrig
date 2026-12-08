import { describe, expect, it } from 'vitest'
import '@/parts'
import { getPart, searchParts } from '@/parts/kernel/registry'
import { buildPart, defaultParams } from '@/parts/kernel/build'
import { extentSize, partExtent } from '@/parts/kernel/extent'
import type { Params, Vec3 } from '@/parts/kernel/types'

/**
 * The site and installation parts.
 *
 * Each one is checked three ways: it builds, its box is the size of the real
 * product (from catalogue dimensions, x by y by z in the part's own frame, to
 * within ten per cent), and the words a person would type find it near the
 * top of a search.
 */

interface Case {
  id: string
  params?: Params
  /** The real product's size, mm. */
  size: Vec3
  queries: string[]
}

const CASES: Case[] = [
  { id: 'timber-joist', size: [3600, 150, 47], queries: ['joist', 'stud', 'timber joist', 'floor joist', 'structural timber', 'c24'] },
  { id: 'timber-joist', params: { size: '2x10', length: 4800 }, size: [4800, 235, 38], queries: [] },
  { id: 'hanger-joist', size: [100, 125, 50], queries: ['joist hanger'] },
  { id: 'sheet-osb', size: [2440, 18, 1220], queries: ['osb', 'sterling board', 'osb sheet'] },
  { id: 'sheet-plasterboard', size: [2400, 12.5, 1200], queries: ['plasterboard', 'drywall', 'gypsum board'] },
  { id: 'anchor-wedge', size: [20, 90, 20], queries: ['wedge anchor', 'expansion bolt', 'concrete anchor'] },
  { id: 'anchor-wedge', params: { size: 'M16x170' }, size: [32, 170, 32], queries: [] },
  { id: 'anchor-sleeve', size: [25, 104, 25], queries: ['sleeve anchor', 'rawlbolt'] },
  { id: 'anchor-drop-in', size: [12, 40, 12], queries: ['drop-in anchor', 'drop in anchor'] },
  { id: 'anchor-plug', size: [8, 31, 8], queries: ['wall plug', 'rawlplug'] },
  { id: 'anchor-cavity', size: [17, 41, 17], queries: ['cavity anchor', 'hollow wall anchor', 'plasterboard fixing', 'drywall anchor', 'toggle bolt'] },
  { id: 'strut-channel', size: [3000, 41.3, 41.3], queries: ['unistrut', 'strut channel', 'strut'] },
  { id: 'strut-channel', params: { profile: '41x21' }, size: [3000, 20.6, 41.3], queries: [] },
  { id: 'strut-channel', params: { profile: '41x82' }, size: [3000, 82.6, 41.3], queries: [] },
  { id: 'nut-channel', size: [21, 28, 35], queries: ['spring nut', 'channel nut'] },
  { id: 'clamp-beam', size: [41, 57, 25], queries: ['beam clamp', 'girder clamp'] },
  { id: 'clamp-strut-pipe', size: [32, 50, 30], queries: ['pipe clamp', 'unistrut clamp', 'strut clamp'] },
  { id: 'bracket-cantilever', size: [80, 200, 460], queries: ['cantilever arm', 'cantilever bracket', 'wall bracket'] },
  { id: 'conduit', size: [3000, 20, 20], queries: ['conduit', 'emt', 'pvc conduit'] },
  { id: 'conduit', params: { system: 'emt-075' }, size: [3000, 23.4, 23.4], queries: [] },
  { id: 'conduit-bend', size: [100, 24, 100], queries: ['conduit bend', 'conduit elbow'] },
  { id: 'conduit-bend', params: { system: 'emt-050' }, size: [157, 18, 157], queries: [] },
  { id: 'conduit-coupler', size: [45, 24, 24], queries: ['conduit coupler', 'conduit coupling'] },
  { id: 'box-junction', size: [100, 50, 100], queries: ['junction box', 'adaptable box'] },
  { id: 'box-back', size: [75, 75, 35], queries: ['back box', 'flush box'] },
  { id: 'box-back', params: { style: 'us', depth: 70 }, size: [57, 95, 70], queries: [] },
  { id: 'consumer-unit', size: [370, 250, 110], queries: ['consumer unit', 'breaker panel', 'fuse box', 'load center'] },
  { id: 'consumer-unit', params: { region: 'us', ways: '20' }, size: [362, 597, 95], queries: [] },
  { id: 'switch-light', size: [86, 86, 30], queries: ['light switch'] },
  { id: 'switch-light', params: { style: 'us' }, size: [70, 114, 41], queries: [] },
  { id: 'tray-basket', size: [3000, 54, 300], queries: ['cable tray', 'wire basket', 'basket tray'] },
  { id: 'handlebar-bike', size: [760, 70, 55], queries: ['bike handlebar', 'handlebar', 'bicycle handlebar'] },
  { id: 'handlebar-bike', params: { style: 'flat', width: 680 }, size: [680, 40, 50], queries: [] },
  { id: 'clamp-handlebar', size: [20, 48, 52], queries: ['handlebar clamp', 'bar mount', 'handlebar mount'] },
  { id: 'clamp-scaffold', size: [75, 120, 75], queries: ['scaffold clamp', 'scaffold coupler', 'tube clamp'] },
  { id: 'mount-pole', size: [150, 200, 102], queries: ['pole mount', 'pole bracket'] },
  { id: 'u-bolt', size: [100, 104, 30], queries: ['u-bolt', 'u bolt'] },
  { id: 'p-clip', size: [40, 25, 15], queries: ['p-clip', 'p clip', 'cushioned clip'] },
  { id: 'clamp-hose', size: [12, 43, 33], queries: ['hose clamp', 'jubilee clip'] },
  { id: 'clamp-pipe-rubber', size: [22, 50, 62], queries: ['pipe clamp', 'rubber lined pipe clamp'] },
]

const label = (c: Case) => (c.params ? `${c.id} ${JSON.stringify(c.params)}` : c.id)

describe('site parts', () => {
  it.each(CASES.map((c) => [label(c), c] as const))('%s builds', (_n, c) => {
    const def = getPart(c.id)
    expect(def, `${c.id} is registered`).toBeDefined()
    const built = buildPart(def!, { ...defaultParams(def!), ...(c.params ?? {}) })
    expect(built.meshes.length).toBeGreaterThan(0)
    expect(built.mass).toBeGreaterThan(0)
    expect(def!.price ? def!.price({ ...defaultParams(def!), ...(c.params ?? {}) }) : def!.doc?.price).toBeGreaterThan(0)
  })

  it.each(CASES.map((c) => [label(c), c] as const))('%s is the size of the real thing', (_n, c) => {
    const e = partExtent(c.id, c.params)
    expect(e).not.toBeNull()
    const got = extentSize(e!)
    for (let i = 0; i < 3; i++) {
      const ratio = got[i] / c.size[i]
      expect(ratio, `${label(c)} axis ${'xyz'[i]}: ${got.join(' × ')} against ${c.size.join(' × ')}`).toBeGreaterThan(0.9)
      expect(ratio, `${label(c)} axis ${'xyz'[i]}: ${got.join(' × ')} against ${c.size.join(' × ')}`).toBeLessThan(1.1)
    }
  })

  const queries = CASES.flatMap((c) => c.queries.map((q) => [q, c.id] as const))
  it.each(queries)('"%s" finds %s in the top three', (q, id) => {
    const top = searchParts(q).slice(0, 3).map((d) => d.id)
    expect(top, `top three for "${q}"`).toContain(id)
  })

})

describe('site part behaviour', () => {
  it('a consumer unit gives one fused live per fitted way, and nothing for spares', () => {
    const def = getPart('consumer-unit')!
    const p = { ...defaultParams(def), ways: '8', ratings: '32 16 6' }
    const ids = def.ports(p).map((x) => x.id)
    expect(ids).toEqual(expect.arrayContaining(['l1', 'l2', 'l3', 'n', 'e']))
    expect(ids).not.toContain('l4')
    const switches = def.electrical!.devices(p).filter((d) => d.type === 'switch')
    expect(switches).toHaveLength(3)
  })

  it('a two-way switch hands the live from L1 to L2', () => {
    const def = getPart('switch-light')!
    const on = def.electrical!.devices({ ...defaultParams(def), on: true })
    const off = def.electrical!.devices({ ...defaultParams(def), on: false })
    const closed = (ds: typeof on, b: string) => ds.some((d) => d.type === 'switch' && d.b === b && d.closed)
    expect(closed(on, 'l1')).toBe(true)
    expect(closed(on, 'l2')).toBe(false)
    expect(closed(off, 'l2')).toBe(true)
  })

  it('weighs 41 × 41 strut and a sheet of OSB like the real stock', () => {
    const strut = getPart('strut-channel')!
    expect(buildPart(strut, { ...defaultParams(strut), length: 3000 }).mass / 1000).toBeCloseTo(8.4, 0)
    const osb = getPart('sheet-osb')!
    // 18 mm OSB/3, 2440 × 1220: about 33 kg.
    const kg = buildPart(osb, defaultParams(osb)).mass / 1000
    expect(kg).toBeGreaterThan(30)
    expect(kg).toBeLessThan(36)
  })

  it('sizes the top anchor of a cantilever arm for the moment, not the weight', () => {
    const def = getPart('bracket-cantilever')!
    const r = def.readouts!({ ...defaultParams(def), length: 450 })
    const pull = parseFloat(r.find((x) => x.label === 'Top anchor pulls')!.value.replace(/^about /, ''))
    const tip = parseFloat(r.find((x) => x.label.startsWith('Point load'))!.value)
    expect(pull).toBeGreaterThan(tip * 2)
  })
})
