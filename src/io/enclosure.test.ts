import { describe, expect, it } from 'vitest'
import '@/parts'
import { printerEnclosure } from './enclosure'
import { listInstances } from '@/state/doc'
import { checkFit } from '@/parts/kernel/fit'
import { measure } from '@/ai/drafter/measure'
import { getPart } from '@/parts/kernel/registry'

describe('the printer enclosure', () => {
  const doc = printerEnclosure()

  it('could be built: nothing in the same place, nothing in mid air', () => {
    expect(checkFit(listInstances(doc))).toEqual({ overlaps: [], inside: [], sunk: [], floating: [] })
  })

  it('is wired to terminals that exist', () => {
    const bad: string[] = []
    for (const c of Object.values(doc.connections)) {
      for (const e of [c.a, c.b]) {
        const inst = doc.instances[e.instanceId]
        const def = inst && getPart(inst.defId)
        if (!def?.ports(inst.params).some((p) => p.id === e.portId)) bad.push(`${inst?.name}.${e.portId}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('runs, well inside one socket', () => {
    const m = measure(doc)
    expect(m.errors).toEqual([])
    const amps = m.amps(doc.order.find((i) => doc.instances[i].defId === 'outlet-mains')!)!
    expect(amps).toBeGreaterThan(0.1)
    expect(amps).toBeLessThan(13)
  })
})
