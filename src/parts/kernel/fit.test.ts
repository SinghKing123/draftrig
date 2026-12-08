import { describe, expect, it } from 'vitest'
import '@/parts'
import { listInstances } from '@/state/doc'
import { Builder } from '@/io/builds'
import { motionSimulator } from '@/io/simulator'
import { checkFit } from './fit'

describe('checking a layout', () => {
  it('passes a machine whose parts lean past each other without touching', () => {
    expect(checkFit(listInstances(motionSimulator()))).toEqual({ overlaps: [], inside: [], sunk: [], floating: [] })
  })

  it('finds two things in one place, one under the floor and one in mid air', () => {
    const b = new Builder('x')
    b.add('pc-tower', [0, 0, 0], {}, [0, 0, 0], 'A')
    b.add('pc-tower', [100, 0, 0], {}, [0, 0, 0], 'B')
    b.add('subwoofer-desk', [2000, -50, 0], {}, [0, 0, 0], 'C')
    b.add('subwoofer-desk', [4000, 900, 0], {}, [0, 0, 0], 'D')
    const r = checkFit(listInstances(b.doc))
    expect(r.overlaps.map((o) => [o.a, o.b])).toEqual([['A', 'B']])
    expect(r.sunk.map((s) => s.part)).toEqual(['C'])
    expect(r.floating.map((s) => s.part)).toEqual(['D'])
  })
})
