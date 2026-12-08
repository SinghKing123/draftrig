import { describe, expect, it } from 'vitest'
import '@/parts'
import { STARTERS } from './starters'
import { router } from './router'
import { listInstances } from '@/state/doc'
import { checkFit } from '@/parts/kernel/fit'
import { measure } from '@/ai/drafter/measure'
import { getPart } from '@/parts/kernel/registry'

describe('the CNC router', () => {
  const doc = router()

  it('could be built: nothing in the same place, nothing in mid air', () => {
    expect(checkFit(listInstances(doc))).toEqual({ overlaps: [], inside: [], sunk: [], floating: [] })
  })

  it('runs, inside what its breaker allows', () => {
    const m = measure(doc)
    expect(m.errors).toEqual([])
    const amps = m.amps(doc.order.find((i) => doc.instances[i].defId === 'outlet-mains')!)!
    expect(amps).toBeGreaterThan(5)
    expect(amps).toBeLessThan(20)
  })
})

describe('every design', () => {
  it('is wired to terminals that exist', () => {
    const bad: string[] = []
    for (const s of STARTERS) {
      const d = s.build()
      for (const c of Object.values(d.connections)) {
        for (const e of [c.a, c.b]) {
          const inst = d.instances[e.instanceId]
          const def = inst && getPart(inst.defId)
          if (!def?.ports(inst.params).some((p) => p.id === e.portId)) bad.push(`${s.id}: ${inst?.name}.${e.portId}`)
        }
      }
    }
    expect(bad).toEqual([])
  })
})
