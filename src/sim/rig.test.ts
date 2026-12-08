import { describe, expect, it } from 'vitest'
import '@/parts'
import { motionSimulator } from '@/io/simulator'
import { rover } from '@/io/builds'
import { actuatorRating } from '@/parts/catalog/motionrig'
import { buildNetlist, portKey } from './circuit/netlist'
import { carried, findRig, rigLive } from './rig'
import { cue } from './lap'

const doc = motionSimulator()
const rig = findRig(doc)!
const names = [...rig.riders].map((id) => doc.instances[id].name)

/** Volts at the controller's terminals, from the solved circuit. */
function volts(d: ReturnType<typeof motionSimulator>): Record<string, number> {
  const nl = buildNetlist(d)
  nl.circuit.step(0)
  const out: Record<string, number> = {}
  for (const p of ['v24', 'gnd', 'stop']) {
    const key = portKey(rig.controller!, p)
    const node = nl.nodeOf.get(key)
    out[key] = node === undefined || node < 0 ? 0 : nl.circuit.voltage(node)
  }
  return out
}

describe('a motion platform', () => {
  it('is found with its six legs, and carries the cockpit and nothing else', () => {
    expect(rig.legs).toHaveLength(6)
    for (const n of ['Platform', 'Racing seat', 'Steering wheel', 'Wheel base', 'Pedals']) expect(names).toContain(n)
    for (const n of ['Base frame', 'Screen, centre', 'Screen, left', 'Sim PC', 'Emergency stop', 'Drive 1', 'Lower joint 1']) expect(names).not.toContain(n)
  })

  it('never asks a leg for more than its stroke, or more than its speed', () => {
    const top = actuatorRating({ motor: '750', screw: '1610' }).speed
    const last: number[] = []
    for (let t = 0; t < 120; t += 0.02) {
      const at = carried(rig, t, 1)
      rig.legs.forEach((leg, i) => {
        const out = leg.rod.clone().applyMatrix4(at).distanceTo(leg.foot) - leg.shut
        expect(out).toBeGreaterThan(0)
        expect(out).toBeLessThan(leg.stroke)
        if (t > 0) expect(Math.abs(out - last[i]) / 0.02).toBeLessThan(top)
        last[i] = out
      })
    }
  })

  it('leans into gravity the way the corner pushes', () => {
    // Steering right turns the rim clockwise and lowers the driver's left side... by rolling the right up.
    for (let t = 0; t < 30; t += 0.5) {
      const c = cue(t)
      if (Math.abs(c.steer) > 20) expect(Math.sign(c.roll)).toBe(Math.sign(c.steer))
    }
  })

  it('runs only with the controller powered and the stop released', () => {
    expect(rigLive(rig, volts(doc))).toBe(true)
    const stopped = motionSimulator()
    const stop = stopped.order.find((id) => stopped.instances[id].defId === 'button-estop')!
    stopped.instances[stop].params = { ...stopped.instances[stop].params, pressed: true }
    expect(rigLive(rig, volts(stopped))).toBe(false)
  })

  it('finds nothing in a build without one', () => {
    expect(findRig(rover())).toBeNull()
  })
})
