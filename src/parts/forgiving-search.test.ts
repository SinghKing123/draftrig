import { describe, expect, it } from 'vitest'
import '@/parts'
import { searchParts, singular, termForms } from '@/parts/kernel/registry'

/**
 * How people actually ask for parts: the word they use at home, plurals,
 * a spelling from the other side of the Atlantic, a longer phrase than the
 * part's name. Each must put the right part first.
 */
const FIRST: [string, string][] = [
  ['hdmi cord', 'cable-hdmi'],
  ['hdmi lead', 'cable-hdmi'],
  ['hdmi cables', 'cable-hdmi'],
  ['monitors', 'monitor-panel'],
  ['motors', 'motor-dc'],
  ['stepper motors', 'motor-stepper'],
  ['power strip', 'extension-lead'],
  ['extension cord', 'extension-lead'],
  ['television', 'tv-set'],
  ['emergency stop', 'button-estop'],
  ['e-stop', 'button-estop'],
  ['ball screw', 'axis-ballscrew'],
  ['speakers', 'speaker-cone'],
  ['esp32 boards', 'esp-board'],
  ['i2s amplifier', 'amp-i2s-max98357'],
  ['resistors', 'resistor-axial'],
  ['leds', 'led-5mm'],
  ['bearings', 'bearing-ball'],
  ['aluminium extrusion', 'extrusion-tslot'],
  ['aluminum extrusion', 'extrusion-tslot'],
  // The parts the owner found missing, and the trades the catalogue now covers.
  ['mac mini', 'mac-mini'],
  ['mini pc', 'mini-pc'],
  ['surge protector', 'surge-protector'],
  ['ups', 'ups-desktop'],
  ['kvm switch', 'kvm-switch'],
  ['displayport cable', 'cable-displayport'],
  ['plc', 'plc-compact'],
  ['contactor', 'contactor'],
  ['limit switch', 'switch-limit-industrial'],
  ['proximity sensor', 'sensor-inductive'],
  ['encoder', 'encoder-incremental'],
  ['pneumatic cylinder', 'cylinder-iso15552'],
  ['vfd', 'vfd'],
  ['bike handlebar', 'handlebar-bike'],
  ['handlebar mount', 'clamp-handlebar'],
  ['osb', 'sheet-osb'],
  ['wedge anchor', 'anchor-wedge'],
  ['junction box', 'box-junction'],
  ['unistrut', 'strut-channel'],
  ['consumer unit', 'consumer-unit'],
  ['fuse box', 'consumer-unit'],
]

describe('forgiving search', () => {
  it.each(FIRST)('"%s" finds %s first', (query, id) => {
    expect(searchParts(query)[0]?.id).toBe(id)
  })

  it('reads "stud" as framing, not as the start of "studio"', () => {
    const top = searchParts('stud').slice(0, 3).map((p) => p.id)
    expect(top).toEqual(expect.arrayContaining(['timber-joist', 'lumber']))
    expect(top).not.toContain('monitor-studio')
  })

  it('reads plurals as the word they are plurals of', () => {
    expect(singular('cables')).toBe('cable')
    expect(singular('batteries')).toBe('battery')
    expect(singular('switches')).toBe('switch')
    expect(singular('boxes')).toBe('box')
    expect(singular('glands')).toBe('gland')
    expect(singular('bus')).toBe('bus')
    expect(singular('glass')).toBe('glass')
    expect(singular('ups')).toBe('ups')
    expect(singular('m3')).toBe('m3')
  })

  it('knows the other names for a thing', () => {
    const forms = (t: string) => termForms(t).map((f) => f.form)
    expect(forms('cord')).toEqual(expect.arrayContaining(['cable', 'lead']))
    expect(forms('colour')).toEqual(expect.arrayContaining(['color']))
  })

  it('gives partial credit to a long request, but not to a single stray word', () => {
    // Three words, two of them the part's own: still found.
    expect(searchParts('red e-stop mushroom button').map((p) => p.id)).toContain('button-estop')
    // A word that names nothing is not padded out with a guess.
    expect(searchParts('zzzz flux capacitor')).toEqual([])
  })

  it('does not reach a made part, which only the tools place', () => {
    expect(searchParts('made part').some((p) => p.id === 'made-part')).toBe(false)
  })
})
