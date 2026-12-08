import { describe, expect, it } from 'vitest'
import '@/parts'
import { getPart, searchParts } from '@/parts/kernel/registry'
import { buildPart, defaultParams } from '@/parts/kernel/build'
import { extentSize, partExtent } from '@/parts/kernel/extent'
import type { Vec3 } from '@/parts/kernel/types'

/**
 * Each automation part at its default size: the box it takes (x, y, z in mm,
 * from the class of real product it stands for) and what an engineer would
 * type to find it.
 */
const CASES: { id: string; size: Vec3; queries: string[] }[] = [
  { id: 'plc-compact', size: [110, 100, 75], queries: ['plc', 'programmable logic controller', 's7-1200'] },
  { id: 'plc-io-module', size: [45, 100, 75], queries: ['io module', 'signal module'] },
  { id: 'hmi-panel', size: [214, 39, 158], queries: ['hmi', 'touch panel'] },
  { id: 'contactor', size: [45, 77, 86], queries: ['contactor', 'motor contactor'] },
  { id: 'overload-relay', size: [45, 70, 75], queries: ['overload relay', 'thermal overload'] },
  { id: 'mpcb', size: [45, 90, 80], queries: ['mpcb', 'motor protection circuit breaker'] },
  { id: 'relay-interface', size: [27, 80, 75], queries: ['interface relay', 'relay socket'] },
  { id: 'relay-safety', size: [22.5, 100, 120], queries: ['safety relay'] },
  { id: 'isolator-rotary', size: [85, 130, 96], queries: ['isolator', 'rotary isolator'] },
  { id: 'pilot-22mm', size: [30, 56, 40], queries: ['pushbutton', 'pilot light', 'selector switch'] },
  { id: 'stack-light', size: [60, 199.5, 60], queries: ['stack light', 'signal tower'] },
  { id: 'switch-limit-industrial', size: [31, 119, 40], queries: ['limit switch', 'position switch'] },
  { id: 'terminal-din', size: [73.2, 42.5, 47], queries: ['terminal block', 'din terminal'] },
  { id: 'wiring-duct', size: [500, 40, 60], queries: ['wiring duct', 'trunking'] },
  { id: 'cable-gland', size: [27.7, 34, 27.7], queries: ['cable gland', 'gland'] },
  { id: 'enclosure-steel', size: [400, 500, 200], queries: ['enclosure', 'control cabinet'] },
  { id: 'motor-induction', size: [285, 210, 158], queries: ['induction motor', 'three phase motor'] },
  { id: 'vfd', size: [72, 142, 130], queries: ['vfd', 'variable frequency drive'] },
  { id: 'gearbox-worm', size: [132, 100, 78], queries: ['gearbox', 'worm gearbox'] },
  { id: 'gearbox-planetary', size: [158, 90, 90], queries: ['planetary gearbox'] },
  { id: 'coupling-jaw', size: [54.4, 44.5, 44.5], queries: ['jaw coupling'] },
  { id: 'cylinder-iso15552', size: [275, 64, 64], queries: ['pneumatic cylinder', 'iso 15552'] },
  { id: 'cylinder-iso6432', size: [153, 27.7, 27.7], queries: ['round cylinder', 'iso 6432'] },
  { id: 'valve-solenoid-52', size: [114, 55, 28], queries: ['solenoid valve', '5/2 valve'] },
  { id: 'frl-unit', size: [40, 161, 62], queries: ['frl', 'filter regulator'] },
  { id: 'compressor-air', size: [760, 690, 330], queries: ['air compressor', 'compressor'] },
  { id: 'sensor-inductive', size: [19.6, 60, 19.6], queries: ['proximity sensor', 'inductive sensor'] },
  { id: 'sensor-photoelectric', size: [11, 31, 30.5], queries: ['photoelectric sensor', 'photo eye'] },
  { id: 'encoder-incremental', size: [99, 58, 58], queries: ['incremental encoder', 'encoder'] },
  { id: 'load-cell-s-type', size: [51, 76, 19], queries: ['s-type load cell'] },
  { id: 'light-curtain-safety', size: [630, 636, 34], queries: ['light curtain', 'safety light curtain'] },
  { id: 'guard-mesh-panel', size: [1190, 2200, 100], queries: ['machine guard', 'safety fence'] },
]

describe('automation parts', () => {
  it.each(CASES.map((c) => [c.id, c] as const))('%s builds', (id) => {
    const def = getPart(id)
    expect(def, id).toBeDefined()
    const built = buildPart(def!, defaultParams(def!))
    expect(built.meshes.length).toBeGreaterThan(0)
    expect(built.ports.length).toBeGreaterThan(0)
    expect(Number.isFinite(built.mass)).toBe(true)
  })

  it.each(CASES.map((c) => [c.id, c] as const))('%s is the size of the real thing', (id, c) => {
    const e = partExtent(id)
    expect(e, id).not.toBeNull()
    const got = extentSize(e!)
    for (let k = 0; k < 3; k++) {
      const want = c.size[k]
      expect(Math.abs(got[k] - want) / want, `${id} axis ${'xyz'[k]}: got ${got[k]}, want about ${want}`).toBeLessThanOrEqual(0.1)
    }
  })

  it.each(CASES.flatMap((c) => c.queries.map((q) => [q, c.id] as const)))('"%s" finds %s in the top 3', (q, id) => {
    const top = searchParts(q).slice(0, 3).map((d) => d.id)
    expect(top, `"${q}" gave ${top.join(', ')}`).toContain(id)
  })

  it('every part has a price, a first tag and a one-line blurb', () => {
    for (const { id } of CASES) {
      const def = getPart(id)!
      const p = defaultParams(def)
      const price = def.price ? def.price(p) : def.doc?.price
      expect(price, id).toBeGreaterThan(0)
      expect(def.tags[0], id).toBe(def.tags[0].toLowerCase())
      expect(def.blurb.includes('\n'), id).toBe(false)
    }
  })

  it('contactor contacts follow the coil', () => {
    const def = getPart('contactor')!
    const devs = (on: boolean) => def.electrical!.devices({ ...defaultParams(def), energised: on })
    const closed = (on: boolean, a: string) => devs(on).find((d) => d.type === 'switch' && d.a === a)
    expect(closed(false, '1L1')).toMatchObject({ closed: false })
    expect(closed(true, '1L1')).toMatchObject({ closed: true })
    expect(closed(true, '21')).toMatchObject({ closed: false })
  })

  it('a forced PLC output closes its switch', () => {
    const def = getPart('plc-compact')!
    const devs = def.electrical!.devices({ ...defaultParams(def), forced: 'q0.1 Q1.1' })
    const out = (id: string) => devs.find((d) => d.type === 'switch' && d.b === id)
    expect(out('Q0.0')).toMatchObject({ closed: false })
    expect(out('Q0.1')).toMatchObject({ closed: true })
    expect(out('Q1.1')).toMatchObject({ closed: true })
  })
})
