import { describe, expect, it } from 'vitest'
import '@/parts'
import { useDoc } from '@/state/doc'
import type { Draft, Entry } from './entries'
import { designFor, runDemoTurn } from './demo'

describe('the prepared replies', () => {
  it('start from the machine that was asked for', () => {
    expect(designFor('build me a 6dof motion simulator').id).toBe('motion-simulator')
    expect(designFor('a CNC router for plywood').id).toBe('cnc-router')
    expect(designFor('home cinema in my basement').id).toBe('home-theatre')
    expect(designFor('a drone').id).toBe('quadcopter')
    expect(designFor('something cool').id).toBe('motion-simulator')
  })

  it('build it for real, measure what they say, and have something to add four more times', async () => {
    useDoc.getState().newDoc()
    const out: Draft[] = []
    const turn = (said: string) =>
      runDemoTurn(out.map((d, i) => ({ ...d, id: String(i) }) as Entry), (d) => out.push(d), said)
    const said = () => out.filter((d) => d.kind === 'say').map((d) => (d as { text: string }).text).join('\n')
    const cards = () => out.filter((d) => d.kind === 'card').map((d) => (d as { card: { kind: string } }).card.kind)

    await turn('a motion simulator')
    expect(useDoc.getState().doc.order.length).toBeGreaterThan(60)
    expect(said()).toMatch(/Nothing collides/)
    expect(said()).toMatch(/each leg holds \d+ N/)

    for (let i = 0; i < 4; i++) await turn('go on')
    expect(cards()).toEqual(['preview', 'controls', 'schematic', 'test', 'table'])
  }, 60000)
})
