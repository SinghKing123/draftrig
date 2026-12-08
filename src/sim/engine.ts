import { buildNetlist, portKey, type Netlist } from './circuit/netlist'
import { BehaviourRunner } from './behaviour/runner'
import '@/sim/behaviour/library'
import '@/sim/behaviour/displays'
import '@/sim/behaviour/oled'
import { bindMotion, dcMotor, type Drive, type Motion } from './motion'
import { GROUND } from './circuit/mna'
import { clearFramebuffers } from './display/framebuffer'
import { useDoc, type Doc } from '@/state/doc'
import { useSim, type SimIssue } from '@/state/sim'
import { getPart } from '@/parts/kernel/registry'
import { eng } from '@/parts/kernel/units'

/**
 * Simulation driver.
 *
 * Owns the compiled circuit, advances it in real time, and publishes a single
 * flattened snapshot to the store each display frame. Trace history lives here
 * in ring buffers rather than in React state, the scope reads it directly.
 */

const TRACE_LEN = 4096
/**
 * Milliseconds of wall clock the solver may spend inside one tick. Bounding by
 * time rather than step count is what keeps a slow frame from turning into a
 * death spiral: we fall behind real time instead of locking up.
 */
const STEP_BUDGET_MS = 7
/** How often the solver wakes up, independent of the render loop. */
const TICK_MS = 8
/** Store writes per second. Decoupled from the integration rate. */
const PUBLISH_HZ = 30

export interface Trace {
  key: string
  kind: 'voltage' | 'current'
  t: Float32Array
  y: Float32Array
  head: number
  count: number
}

class SimEngine {
  private netlist: Netlist | null = null
  private timer: ReturnType<typeof setTimeout> | 0 = 0
  private lastFrame = 0
  private lastPublish = 0
  private dirty = true
  private traces = new Map<string, Trace>()
  /** Wall-clock time carried over when a tick could not fully catch up. */
  private debt = 0
  /** Fraction of requested simulation time actually delivered, 0..1. */
  private realtimeRatio = 1
  /**
   * Behaviour state lives here rather than in the netlist so a 555 keeps
   * oscillating when the user nudges a part and the circuit is recompiled.
   */
  private behaviourState = new Map<string, Record<string, unknown>>()
  /**
   * What each instance looked like at the last compile.
   *
   * Keeping behaviour state across a recompile is what lets a 555 go on
   * oscillating while a part is nudged somewhere else on the bench. It is
   * also how a bus gets corrupted: the rebuild wipes the circuit, but a
   * driver halfway through clocking a byte out is not wiped, so it carries
   * on from a phase the other end no longer agrees with. A character panel
   * left like that fills with garbage and switches itself off, and the only
   * clue is that it happened the instant something was changed.
   *
   * So state is kept for the parts that did not change and dropped for the
   * ones that did. A part whose wiring or parameters have just changed is a
   * part that should be starting again anyway.
   */
  private signatures = new Map<string, string>()
  /** Rebuilt whenever the netlist is. */
  private behaviours: BehaviourRunner | null = null
  private drives: Drive[] = []

  /* ---------------- lifecycle ---------------- */

  markDirty(): void {
    this.dirty = true
  }

  /**
   * The solver runs on its own timer rather than inside requestAnimationFrame.
   * Tying it to the render loop meant a heavy scene starved the simulation.
   * A circuit would run slow simply because the viewport was busy, which is
   * exactly backwards.
   */
  start(): void {
    if (this.timer) return
    this.lastFrame = performance.now()
    this.debt = 0
    const loop = () => {
      this.timer = setTimeout(loop, TICK_MS)
      this.frame(performance.now())
    }
    this.timer = setTimeout(loop, TICK_MS)
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = 0
  }

  reset(): void {
    this.dirty = true
    this.traces.clear()
    this.behaviourState.clear()
    this.signatures.clear()
    clearFramebuffers()
    this.debt = 0
    useSim.getState().resetOutputs()
    this.rebuild(useDoc.getState().doc)
    this.publish(true)
  }

  getTraces(): Map<string, Trace> {
    return this.traces
  }

  /* ---------------- compile ---------------- */

  /** Enough of an instance to tell whether it has to start over. */
  private signature(doc: Doc, id: string): string {
    const inst = doc.instances[id]
    if (!inst) return ''
    const links: string[] = []
    for (const cid of doc.connectionOrder) {
      const c = doc.connections[cid]
      if (!c) continue
      if (c.a.instanceId === id) links.push(c.a.portId + '>' + c.b.instanceId + ':' + c.b.portId)
      else if (c.b.instanceId === id) links.push(c.b.portId + '>' + c.a.instanceId + ':' + c.a.portId)
    }
    links.sort()
    return inst.defId + '|' + JSON.stringify(inst.params) + '|' + links.join(',')
  }

  /** Forget the state of everything whose wiring or parameters have changed. */
  private forgetChanged(doc: Doc): void {
    const next = new Map<string, string>()
    for (const id of doc.order) next.set(id, this.signature(doc, id))
    for (const [id, sig] of next) {
      const was = this.signatures.get(id)
      if (was !== undefined && was !== sig) this.behaviourState.delete(id)
    }
    // A part that has gone takes its state with it, or the map grows for the
    // life of the session and a re-added id inherits a stranger's state.
    for (const id of this.signatures.keys()) if (!next.has(id)) this.behaviourState.delete(id)
    this.signatures = next
  }

  private rebuild(doc: Doc): void {
    this.forgetChanged(doc)
    const nl = buildNetlist(doc)
    this.netlist = nl
    this.bindBehaviours(nl)
    this.drives = bindMotion(doc, this.behaviourState)
    nl.circuit.reset()
    this.dirty = false
  }

  private bindBehaviours(nl: Netlist): void {
    this.behaviours = new BehaviourRunner(
      nl,
      this.behaviourState,
      // Read parameters live so inspector controls take effect immediately
      // instead of waiting for the next netlist rebuild.
      (id) => useDoc.getState().doc.instances[id]?.params,
    )
  }

  /* ---------------- step ---------------- */

  private frame(now: number): void {
    const sim = useSim.getState()
    const doc = useDoc.getState().doc

    if (this.dirty) this.rebuild(doc)
    const nl = this.netlist
    if (!nl) return

    const wall = Math.min((now - this.lastFrame) / 1000, 0.1)
    this.lastFrame = now

    if (sim.running) {
      // Live parameters are picked up once per tick, not once per timestep.
      this.behaviours?.refreshParams()
      const target = wall * sim.speed + this.debt
      /* A machine that is only supplies, wire and loads can take the whole frame in one go. */
      const dt = nl.circuit.steady && !nl.behaviours.length ? Math.max(sim.dt, target) : sim.dt
      const steps = Math.floor(target / dt)
      this.debt = target - steps * dt

      const deadline = now + STEP_BUDGET_MS
      let done = 0
      for (; done < steps; done++) {
        this.behaviours?.run(nl.circuit.time, dt)
        const r = nl.circuit.step(dt)
        if (!r.converged) break
        this.sample(nl)
        // Every step: on a big machine one step is most of a millisecond, and
        // looking only now and then ran several times over the budget.
        if (performance.now() > deadline) {
          done++
          break
        }
      }
      // Whatever we could not do this tick is dropped, not banked. Banking it
      // would make the next tick even more expensive.
      if (done < steps) this.debt = 0
      this.realtimeRatio = steps > 0 ? done / steps : 1
    } else if (nl.circuit.time === 0) {
      // Settle the operating point: solve, let the behaviours react to what
      // they see, then solve again so their outputs are reflected.
      this.behaviours?.run(0, 0)
      nl.circuit.step(0)
      this.behaviours?.run(0, 0)
      nl.circuit.step(0)
    }

    if (now - this.lastPublish > 1000 / PUBLISH_HZ) {
      this.lastPublish = now
      this.publish(false)
    }
  }

  /* ---------------- probe sampling ---------------- */

  private sample(nl: Netlist): void {
    const probes = useSim.getState().probes
    if (!probes.length) return
    const t = nl.circuit.time
    for (const p of probes) {
      let trace = this.traces.get(p.id)
      if (!trace) {
        trace = { key: p.key, kind: p.kind, t: new Float32Array(TRACE_LEN), y: new Float32Array(TRACE_LEN), head: 0, count: 0 }
        this.traces.set(p.id, trace)
      }
      let value = 0
      if (p.kind === 'voltage') {
        const node = nl.nodeOf.get(p.key)
        value = node === undefined ? 0 : node === GROUND ? 0 : nl.circuit.voltage(node)
      } else {
        const w = nl.wires.find((x) => x.connectionId === p.key)
        if (w) value = nl.circuit.deviceCurrent(w.index)
      }
      trace.t[trace.head] = t
      trace.y[trace.head] = value
      trace.head = (trace.head + 1) % TRACE_LEN
      trace.count = Math.min(trace.count + 1, TRACE_LEN)
    }
  }

  /* ---------------- publish ---------------- */

  private publish(force: boolean): void {
    const nl = this.netlist
    if (!nl) return
    void force

    const doc = useDoc.getState().doc
    const nodeV: Record<string, number> = {}
    const wireI: Record<string, number> = {}
    const instI: Record<string, number> = {}
    const power: Record<string, number> = {}
    const glow: Record<string, number> = {}
    const issues: SimIssue[] = []

    for (const [key, node] of nl.nodeOf) {
      if (!key.includes(':')) continue
      nodeV[key] = node === GROUND ? 0 : nl.circuit.voltage(node)
    }

    for (const w of nl.wires) {
      const i = nl.circuit.deviceCurrent(w.index)
      wireI[w.connectionId] = i
      if (Math.abs(i) > w.ampacity) {
        issues.push({
          severity: 'error',
          connectionId: w.connectionId,
          message: `Overcurrent — ${eng(Math.abs(i), 'A')} through a ${eng(w.ampacity, 'A')} conductor`,
        })
      }
    }

    for (const d of nl.devices) {
      const i = nl.circuit.deviceCurrent(d.index)
      const prev = instI[d.instanceId]
      if (prev === undefined || Math.abs(i) > Math.abs(prev)) instI[d.instanceId] = i

      if (d.model.type === 'resistor') {
        const p = i * i * d.model.r
        power[d.instanceId] = (power[d.instanceId] ?? 0) + p
      }

      if (d.luminous) {
        // Perceived brightness tracks current with a strong knee: an LED at
        // 1 mA is visibly lit but dim, at 20 mA it is at full output.
        const drive = Math.max(0, i)
        // Rounded to what an eye can tell apart, so a steady lamp is not redrawn.
        glow[d.instanceId] = Math.round(Math.min(2.6, Math.pow(drive / 0.02, 0.45) * 1.6) * 50) / 50
        if (drive > 0.03) {
          issues.push({
            severity: 'error',
            instanceId: d.instanceId,
            message: `LED overcurrent — ${eng(drive, 'A')}, 30 mA maximum · add or raise the series resistor`,
          })
        }
      }
    }

    // Part-level rule checks.
    for (const id of doc.order) {
      const inst = doc.instances[id]
      if (!inst) continue
      const def = getPart(inst.defId)
      if (!def) continue

      const p = power[id]
      if (p !== undefined && def.id === 'resistor-axial') {
        const rating = parseFloat(String(inst.params.watt ?? '0.25'))
        if (p > rating) {
          issues.push({
            severity: 'error',
            instanceId: id,
            message: `Overpower — ${eng(p, 'W')} in a ${rating} W part`,
          })
        } else if (p > rating * 0.7) {
          issues.push({
            severity: 'warning',
            instanceId: id,
            message: `${Math.round((p / rating) * 100)} % of power rating`,
          })
        }
      }

      /*
       * A part carrying more than it is rated for.
       *
       * Generic, on purpose. Thirteen amps through a socket, ten through an
       * extension lead and sixteen through a breaker are the same fault, and
       * before this the only thing in the build that knew its own rating was
       * the wire. A setup is mostly a question about this — one socket, a
       * lead, a tower, a television, a console and a kettle — and the answer
       * has to come from the solver rather than from arithmetic in somebody's
       * head.
       *
       * Measured at the part's own worst device, which for a socket is the
       * source and for a lead is whichever conductor carries the lot.
       */
      const rated = def.electrical?.limits?.imax
      const carried = instI[id]
      if (rated !== undefined && carried !== undefined && def.category === 'mains') {
        const a = Math.abs(carried)
        if (a > rated) {
          issues.push({
            severity: 'error',
            instanceId: id,
            message: `Overcurrent — ${eng(a, 'A')} through a ${rated} A rating`,
          })
        } else if (a > rated * 0.8) {
          issues.push({
            severity: 'warning',
            instanceId: id,
            message: `${Math.round((a / rated) * 100)} % of ${rated} A rating`,
          })
        }
      }

      if (def.id === 'capacitor-electrolytic') {
        const vp = nodeV[portKey(id, 'p')] ?? 0
        const vn = nodeV[portKey(id, 'n')] ?? 0
        const v = vp - vn
        const vmax = Number(inst.params.vmax ?? 25)
        if (v < -0.5) {
          issues.push({
            severity: 'error',
            instanceId: id,
            message: `Reverse bias — ${eng(-v, 'V')} on a polarised capacitor`,
          })
        } else if (v > vmax) {
          issues.push({
            severity: 'error',
            instanceId: id,
            message: `Overvoltage — ${eng(v, 'V')} across a ${vmax} V part`,
          })
        }
      }
    }

    /* Shafts: what each motor is doing, and what is turning with it. */
    const motion: Record<string, import('@/state/sim').Spin> = {}
    for (const d of this.drives) {
      const m = this.behaviourState.get(d.source)?.motion as Motion | undefined
      if (!m) continue
      for (const t of d.turns) {
        const omega = m.omega * t.sense
        motion[t.id] = { omega, rpm: (omega * 60) / (2 * Math.PI), torque: m.torque, thrust: m.thrust, amps: m.amps, watts: m.watts, throttle: m.throttle }
      }
      if (d.source !== d.motor) motion[d.source] = { ...motion[d.motor] }
      instI[d.motor] = m.amps
      const inst = doc.instances[d.source]
      if (!inst) continue
      if (inst.defId === 'motor-dc') {
        const k = dcMotor(inst.params)
        power[d.source] = m.amps * m.amps * k.R
        if (m.stalled > 0.25) {
          issues.push({ severity: 'warning', instanceId: d.source, message: `Stalled — ${eng(Math.abs(m.amps), 'A')} in a winding that is not turning; it will overheat` })
        }
      } else {
        const rated = parseFloat(String(inst.params.amps ?? '30')) || 30
        if (m.amps > rated) {
          issues.push({ severity: 'error', instanceId: d.source, message: `Overcurrent — ${eng(m.amps, 'A')} through a ${rated} A speed controller` })
        }
      }
    }

    for (const w of nl.warnings) issues.push({ severity: 'warning', message: w })
    for (const e of nl.errors) issues.push({ severity: 'error', message: e })

    /* The same list while it says the same things, so nothing showing it redraws. */
    const was = useSim.getState().issues
    const same = was.length === issues.length && was.every((w, i) => w.message === issues[i].message && w.instanceId === issues[i].instanceId && w.severity === issues[i].severity)

    useSim.getState().publish({
      realtimeRatio: this.realtimeRatio,
      time: nl.circuit.time,
      nodeV,
      wireI,
      instI,
      power,
      glow,
      motion,
      issues: same ? was : issues,
      converged: true,
    })
  }
}

export const engine = new SimEngine()

/** Rebuild whenever the document changes structurally. */
let lastDocRef: Doc | null = null
useDoc.subscribe((s) => {
  if (s.doc !== lastDocRef) {
    lastDocRef = s.doc
    engine.markDirty()
  }
})
