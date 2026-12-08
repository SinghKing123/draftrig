import { beforeEach, describe, expect, it } from 'vitest'
import '@/parts'
import { requirePart, searchParts } from '@/parts/kernel/registry'
import { buildPart, defaultParams } from '@/parts/kernel/build'
import { extentSize, partExtent } from '@/parts/kernel/extent'
import type { Params, Vec3 } from '@/parts/kernel/types'
import { useDoc } from '@/state/doc'
import { measure } from '@/ai/drafter/measure'

/**
 * The workstation and rack parts.
 *
 * These exist to be the real thing at the real size, so the checks are
 * the ones that would catch a part that is not: it builds, it is the size
 * the maker says within a tenth, and asking for it by its common name
 * finds it. Then the mains parts are plugged together and run, because a
 * strip or a UPS that `plug_in` cannot use is not finished.
 */

const IDS = [
  'mac-mini', 'mac-studio', 'macbook', 'imac', 'mini-pc', 'pc-sff',
  'dock-thunderbolt', 'kvm-switch', 'adapter-usbc-video', 'capture-card',
  'hdmi-switch', 'hdmi-splitter', 'extender-hdbaset', 'switcher-video', 'camera-ptz', 'video-bar',
  'surge-protector', 'ups-desktop', 'ups-rack', 'pdu-rack', 'rack-shelf',
  'egpu-enclosure', 'cable-displayport', 'cable-thunderbolt', 'cable-sdi',
]

describe('workstation parts build', () => {
  it.each(IDS)('%s builds with its defaults', (id) => {
    const def = requirePart(id)
    const built = buildPart(def, defaultParams(def))
    expect(built.meshes.length).toBeGreaterThan(0)
    expect(built.mass).toBeGreaterThan(0)
    expect(def.tags[0]).toBe(def.tags[0].toLowerCase())
  })
})

/*
 * Width, height, depth in mm, standing as the part stands, and where the
 * figure comes from. Generic parts are checked against the size of the
 * product class they are drawn from.
 */
const REAL: [string, Params, Vec3, string][] = [
  ['mac-mini', {}, [127, 50, 127], 'Apple, Mac mini specs'],
  ['mac-mini', { chip: 'm4-pro' }, [127, 50, 127], 'Apple, Mac mini specs'],
  ['mac-studio', {}, [197, 95, 197], 'Apple, Mac Studio specs'],
  ['macbook', { model: 'air13', lid: 0 }, [304.1, 11.3, 215], 'Apple, MacBook Air specs'],
  ['macbook', { model: 'air15', lid: 0 }, [340.4, 11.5, 237.6], 'Apple, MacBook Air specs'],
  ['macbook', { model: 'pro14', lid: 0 }, [312.6, 15.5, 221.2], 'Apple, MacBook Pro specs'],
  ['macbook', { model: 'pro16', lid: 0 }, [355.7, 16.8, 248.1], 'Apple, MacBook Pro specs'],
  ['imac', {}, [547, 461, 147], 'Apple, iMac specs'],
  ['mini-pc', { form: 'slim' }, [117, 37, 112], 'Intel NUC 13 Pro, slim'],
  ['mini-pc', { form: 'tall' }, [117, 54, 112], 'Intel NUC 13 Pro, tall'],
  ['mini-pc', { form: 'tiny' }, [182, 36, 178], 'Dell OptiPlex Micro'],
  ['pc-sff', { stand: 'upright' }, [92.6, 290, 292.8], 'Dell OptiPlex SFF'],
  ['pc-sff', { stand: 'flat' }, [290, 92.6, 292.8], 'Dell OptiPlex SFF'],
  ['dock-thunderbolt', {}, [42, 141, 113], 'CalDigit TS4'],
  ['capture-card', { form: 'box' }, [112, 18, 75], 'Elgato HD60 X class'],
  ['switcher-video', { inputs: '4' }, [237.5, 35, 103.5], 'Blackmagic ATEM Mini Pro'],
  ['switcher-video', { inputs: '8' }, [370, 39.6, 136.6], 'Blackmagic ATEM Mini Extreme'],
  ['camera-ptz', {}, [141.5, 164.5, 168.4], 'PTZOptics Move 4K'],
  ['video-bar', {}, [910, 164, 130.5], 'Logitech Rally Bar'],
  ['ups-desktop', { va: '1500' }, [100, 260, 368], 'APC Back-UPS Pro BR1500MS2'],
  ['ups-rack', { va: '1500' }, [482.6, 86, 477], 'APC Smart-UPS 1500 2U, with ears'],
  ['ups-rack', { va: '3000' }, [482.6, 86, 683], 'APC Smart-UPS 3000 2U, with ears'],
  ['pdu-rack', { form: '1u' }, [482.6, 44, 100], '1U rack strip'],
  ['rack-shelf', { units: '1', depth: 254 }, [482.6, 44.45, 254], '1U cantilever shelf, 10 in'],
  ['rack-shelf', { units: '2', depth: 400 }, [482.6, 88.9, 400], '2U cantilever shelf'],
  ['egpu-enclosure', {}, [168, 230, 374], 'Razer Core X'],
  ['extender-hdbaset', {}, [108, 24, 78], 'HDBaseT transmitter'],
  ['adapter-usbc-video', {}, [160, 11, 24], 'USB-C to HDMI dongle with tail'],
]

describe('workstation parts are the size of the real thing', () => {
  it.each(REAL)('%s %j is %j (%s)', (id, params, real) => {
    const e = partExtent(id, params)
    expect(e, `${id} has no extent`).toBeTruthy()
    const size = extentSize(e!)
    for (let i = 0; i < 3; i++) {
      expect(Math.abs(size[i] - real[i]) / real[i], `${id} axis ${'xyz'[i]}: ${size[i]} against ${real[i]}`).toBeLessThan(0.1)
    }
  })

  it('opens the lid upward and keeps the footprint', () => {
    const shut = extentSize(partExtent('macbook', { model: 'pro14', lid: 0 })!)
    const open = extentSize(partExtent('macbook', { model: 'pro14', lid: 110 })!)
    expect(open[1]).toBeGreaterThan(200)
    expect(open[0]).toBeCloseTo(shut[0], 0)
  })

  it('draws cables at the length they are set to', () => {
    for (const [id, params, mm] of [
      ['cable-displayport', { length: 1800 }, 1800],
      ['cable-displayport', { ends: 'usbc-dp', length: 2000 }, 2000],
      ['cable-thunderbolt', { length: '800' }, 800],
      ['cable-sdi', { length: 5000 }, 5000],
    ] as [string, Params, number][]) {
      const x = extentSize(partExtent(id, params)!)[0]
      expect(Math.abs(x - mm) / mm, `${id} is ${x} mm`).toBeLessThan(0.02)
    }
  })
})

/*
 * The query someone would type, and the part it has to find in the first
 * three. Search ranking is being reworked elsewhere; a failure here that is
 * only about rank is a search problem, not a part problem.
 */
const QUERIES: [string, string][] = [
  ['mac mini', 'mac-mini'],
  ['mac studio', 'mac-studio'],
  ['macbook', 'macbook'],
  ['macbook pro', 'macbook'],
  ['macbook air', 'macbook'],
  ['imac', 'imac'],
  ['mini pc', 'mini-pc'],
  ['nuc', 'mini-pc'],
  ['sff', 'pc-sff'],
  ['office pc', 'pc-sff'],
  ['thunderbolt dock', 'dock-thunderbolt'],
  ['kvm', 'kvm-switch'],
  ['kvm switch', 'kvm-switch'],
  ['usb-c to hdmi', 'adapter-usbc-video'],
  ['capture card', 'capture-card'],
  ['hdmi switch', 'hdmi-switch'],
  ['hdmi splitter', 'hdmi-splitter'],
  ['hdmi extender', 'extender-hdbaset'],
  ['hdbaset', 'extender-hdbaset'],
  ['atem', 'switcher-video'],
  ['video switcher', 'switcher-video'],
  ['ptz camera', 'camera-ptz'],
  ['video bar', 'video-bar'],
  ['surge protector', 'surge-protector'],
  ['power strip', 'surge-protector'],
  ['power bar', 'surge-protector'],
  ['ups', 'ups-desktop'],
  ['ups', 'ups-rack'],
  ['battery backup', 'ups-desktop'],
  ['rack ups', 'ups-rack'],
  ['pdu', 'pdu-rack'],
  ['rack shelf', 'rack-shelf'],
  ['egpu', 'egpu-enclosure'],
  ['displayport cable', 'cable-displayport'],
  ['dp cable', 'cable-displayport'],
  ['thunderbolt cable', 'cable-thunderbolt'],
  ['sdi cable', 'cable-sdi'],
]

describe('workstation parts can be found', () => {
  it.each(QUERIES)('"%s" finds %s in the top three', (query, id) => {
    const top = searchParts(query).slice(0, 3).map((d) => d.id)
    expect(top, `"${query}" gave ${top.join(', ')}`).toContain(id)
  })
})

/* ------------------------------------------------------------------ */
/* Plugged together                                                    */
/* ------------------------------------------------------------------ */

const doc = () => useDoc.getState()

function put(defId: string, params: Params = {}): string {
  const id = doc().addPart(defId, [0, 0, 0], { ...defaultParams(requirePart(defId)), ...params })
  if (!id) throw new Error(`could not place ${defId}`)
  return id
}

const plug = (a: [string, string], b: [string, string]): void => {
  doc().connect({ instanceId: a[0], portId: a[1] }, { instanceId: b[0], portId: b[1] })
}

beforeEach(() => {
  useDoc.getState().newDoc()
})

describe('the mains parts carry a load', () => {
  it('a Mac mini on a surge strip draws its watts from the wall', () => {
    const wall = put('outlet-mains', { region: 'uk' })
    const strip = put('surge-protector', { region: 'uk' })
    const cord = put('cable-power-cord', { plug: 'bs1363', end: 'iec-c8' })
    const mini = put('mac-mini', { region: 'uk', chip: 'm4', load: 100 })
    plug([strip, 'l'], [wall, 'al'])
    plug([cord, 'a_l'], [strip, '3l'])
    plug([cord, 'b_l'], [mini, 'l'])
    // Each plug went in as one connector: three conductors and two at the C7.
    expect(doc().doc.connectionOrder.length).toBe(3 + 3 + 2)
    const m = measure(doc().doc)
    expect(m.errors).toEqual([])
    const a = m.amps(wall)!
    // 65 W at 230 V, plus the strip's own lamp.
    expect(a).toBeGreaterThan(0.25)
    expect(a).toBeLessThan(0.32)
  })

  it('switching the strip off takes the load off the wall', () => {
    const wall = put('outlet-mains', { region: 'uk' })
    const strip = put('surge-protector', { region: 'uk', on: false })
    const cord = put('cable-power-cord', { plug: 'bs1363', end: 'iec-c14' })
    const pc = put('pc-sff', { region: 'uk', load: 100 })
    plug([strip, 'l'], [wall, 'al'])
    plug([cord, 'a_l'], [strip, '1l'])
    plug([cord, 'b_l'], [pc, 'l'])
    expect(measure(doc().doc).amps(wall)!).toBeLessThan(0.01)
  })

  it('a desktop UPS on battery runs what is on its battery sockets and not the others', () => {
    const ups = put('ups-desktop', { region: 'uk', mode: 'battery' })
    const cordA = put('cable-power-cord', { plug: 'bs1363', end: 'iec-c6' })
    const studio = put('mac-studio', { region: 'uk', load: 100 })
    plug([cordA, 'a_l'], [ups, 'b1l'])
    plug([cordA, 'b_l'], [studio, 'l'])
    const cordB = put('cable-power-cord', { plug: 'bs1363', end: 'iec-c14' })
    const pc = put('pc-sff', { region: 'uk', load: 100 })
    plug([cordB, 'a_l'], [ups, 's1l'])
    plug([cordB, 'b_l'], [pc, 'l'])
    const m = measure(doc().doc)
    expect(m.errors).toEqual([])
    // 145 W at 230 V on the battery socket; nothing on the surge-only one.
    expect(m.amps(studio)!).toBeGreaterThan(0.55)
    expect(m.amps(studio)!).toBeLessThan(0.7)
    expect(m.amps(pc)!).toBeLessThan(0.01)
  })

  it('a rack PDU on a rack UPS takes a C14 inlet straight into a C13', () => {
    const wall = put('outlet-mains', { region: 'uk' })
    const cord = put('cable-power-cord', { plug: 'bs1363', end: 'iec-c14' })
    const ups = put('ups-rack', { region: 'uk', va: '1500' })
    const pdu = put('pdu-rack', { region: 'uk', input: 'c14' })
    const pc = put('pc-sff', { region: 'uk', load: 100 })
    plug([cord, 'a_l'], [wall, 'al'])
    plug([cord, 'b_l'], [ups, 'l'])
    plug([pdu, 'l'], [ups, 'o1l'])
    plug([pc, 'l'], [pdu, 'o2l'])
    const m = measure(doc().doc)
    expect(m.errors).toEqual([])
    // 95 W of PC and 25 W of UPS charger, at 230 V.
    const a = m.amps(wall)!
    expect(a).toBeGreaterThan(0.45)
    expect(a).toBeLessThan(0.6)
  })

  it('gives every socket as a bundle plug_in can find', () => {
    for (const [id, params, want] of [
      ['surge-protector', { ways: '8' }, 8],
      ['ups-desktop', { va: '1500' }, 10],
      ['ups-rack', { va: '3000' }, 9],
      ['pdu-rack', { form: '0u', outlets: '24' }, 27],
    ] as [string, Params, number][]) {
      const def = requirePart(id)
      const ports = def.ports({ ...defaultParams(def), ...params })
      const sockets = new Set(ports.filter((p) => p.bundle?.end === 'socket').map((p) => p.bundle!.id))
      const plugs = new Set(ports.filter((p) => p.bundle?.end === 'plug').map((p) => p.bundle!.id))
      expect(sockets.size, id).toBe(want)
      expect(plugs.size, id).toBe(1)
    }
  })
})
