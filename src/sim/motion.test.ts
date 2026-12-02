import { describe, expect, it } from 'vitest'
import '@/parts/catalog'
import { bindMotion, dcMotor, propLoad, wheelLoad } from './motion'
import { getBehaviour, type BehaviourContext } from './behaviour/index'
import { Builder } from '@/io/builds'
import { rover, thrustRig } from '@/io/builds'

/** Run a behaviour against a stiff supply for a while and return its state. */
function spin(evalId: string, params: Record<string, unknown>, volts: Record<string, number>, state: Record<string, unknown>, seconds: number) {
  const fn = getBehaviour(evalId)!
  const dt = 1e-4
  const c: BehaviourContext = {
    t: 0, dt, params: params as never, state,
    read: (pin) => volts[pin] ?? 0,
    drive: () => {}, hiZ: () => {},
    display: (() => { throw new Error('none') }) as never,
  }
  for (let i = 0; i < seconds / dt; i++) {
    c.t = i * dt
    fn(c)
  }
  return state.motion as { omega: number; amps: number; thrust: number; torque: number; stalled: number }
}

describe('a brushed motor', () => {
  const params = { vnom: 6, rpm: 220, rwind: 6 }

  it('reaches just under its no-load speed on its rated voltage', () => {
    const m = spin('motor-dc', params, { p: 6 }, {}, 2)
    const rpm = (m.omega * 60) / (2 * Math.PI)
    expect(rpm).toBeGreaterThan(200)
    expect(rpm).toBeLessThan(220)
    expect(m.amps).toBeLessThan(0.1)
  })

  it('slows and draws more as the load rises', () => {
    const k = dcMotor(params)
    const m = spin('motor-dc', { ...params, load: (k.stallTorque * 1000) / 2 }, { p: 6 }, {}, 2)
    const rpm = (m.omega * 60) / (2 * Math.PI)
    expect(rpm).toBeGreaterThan(80)
    expect(rpm).toBeLessThan(120)
    expect(m.amps).toBeGreaterThan(0.45)
  })

  it('stalls at its stall current when held', () => {
    const m = spin('motor-dc', { ...params, load: 5000 }, { p: 6 }, {}, 1)
    expect(m.omega).toBe(0)
    expect(m.amps).toBeCloseTo(1, 2)
    expect(m.stalled).toBeGreaterThan(0.5)
  })

  it('turns the other way on a reversed supply', () => {
    expect(spin('motor-dc', params, { p: -6 }, {}, 1).omega).toBeLessThan(0)
  })
})

describe('a propeller', () => {
  it('makes about half a kilo of thrust at 6000 rpm for a 10 x 4.5', () => {
    const l = propLoad({ dia: 10, pitch: 4.5, blades: '2' })
    const w = (6000 * 2 * Math.PI) / 60
    const grams = l.kth * w * w * 101.97
    expect(grams).toBeGreaterThan(450)
    expect(grams).toBeLessThan(750)
    const watts = l.kq * w * w * w
    expect(watts).toBeGreaterThan(40)
    expect(watts).toBeLessThan(90)
  })

  it('loads a brushless motor through its speed controller', () => {
    const state: Record<string, unknown> = { motor: { kv: 1000, load: propLoad({ dia: 10, pitch: 4.5 }) } }
    const m = spin('esc', { throttle: 60 }, { bp: 14.8 }, state, 3)
    const rpm = (m.omega * 60) / (2 * Math.PI)
    expect(rpm).toBeGreaterThan(4000)
    expect(rpm).toBeLessThan(8880) // never past kV times the volts it is given
    expect(m.thrust).toBeGreaterThan(2)
  })
})

describe('what is on which shaft', () => {
  it('puts each rover wheel on its own gearmotor', () => {
    const doc = rover()
    const drives = bindMotion(doc, new Map())
    expect(drives).toHaveLength(4)
    for (const d of drives) expect(d.turns.map((t) => doc.instances[t.id].defId)).toEqual(['motor-dc', 'wheel'])
  })

  it('puts the propeller on the thrust rig motor, run by its controller', () => {
    const doc = thrustRig()
    const state = new Map<string, Record<string, unknown>>()
    const [d] = bindMotion(doc, state)
    expect(doc.instances[d.source].defId).toBe('esc-brushless')
    expect(d.turns.map((t) => doc.instances[t.id].defId)).toEqual(['motor-brushless', 'propeller'])
    expect((state.get(d.source)!.motor as { load?: unknown }).load).toBeTruthy()
  })

  it('leaves a wheel beside a motor alone', () => {
    const b = new Builder('x')
    b.add('motor-dc', [0, 0, 0], {}, [0, 0, 0], 'M')
    b.add('wheel', [40, 40, 60], {}, [0, 0, 0], 'W')
    expect(bindMotion(b.doc, new Map())[0].turns).toHaveLength(1)
    expect(wheelLoad({}).J).toBeGreaterThan(0)
  })
})
