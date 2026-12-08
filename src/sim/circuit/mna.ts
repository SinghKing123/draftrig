/**
 * Modified Nodal Analysis solver.
 *
 * Handles linear elements directly, non-linear ones (diodes, BJTs, MOSFETs,
 * op-amps) by Newton-Raphson, and reactive ones by backward-Euler companion
 * models. Dense LU with partial pivoting is used because the circuits people
 * actually build in a sandbox are small; sparsity would cost more in
 * bookkeeping than it saves.
 */

export const GROUND = -1

/** Thermal voltage at 300 K. */
const VT = 0.025852
const GMIN = 1e-12

export type SolvedDevice =
  | { k: 'r'; a: number; b: number; r: number }
  | { k: 'i'; a: number; b: number; i: number }
  | { k: 'v'; a: number; b: number; v: number; wave?: WaveSpec }
  | { k: 'c'; a: number; b: number; c: number }
  | { k: 'l'; a: number; b: number; l: number; dcr: number }
  | { k: 'd'; a: number; b: number; is: number; n: number; bv?: number }
  | { k: 'sw'; a: number; b: number; r: number }
  | { k: 'bjt'; c: number; b: number; e: number; pnp: boolean; bf: number; is: number }
  | { k: 'mos'; d: number; g: number; s: number; p: boolean; vth: number; kp: number; rds: number }
  | { k: 'op'; p: number; n: number; o: number; gain: number; vhi: number; vlo: number }

export interface WaveSpec {
  shape: 'dc' | 'sine' | 'square' | 'tri' | 'pulse'
  amp: number
  freq: number
  offset: number
  duty: number
  phase: number
}

export interface CircuitOptions {
  /** Newton iteration cap per timestep. */
  maxIter?: number
  abstol?: number
  reltol?: number
}

export interface StepResult {
  converged: boolean
  iterations: number
  /** Node voltages, indexed by node number. Ground is not included. */
  v: Float64Array
  /** Branch currents for elements that carry an explicit current unknown. */
  branch: Float64Array
}

function equal(a: Float64Array, b: Float64Array): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

export class Circuit {
  readonly nodeCount: number
  readonly devices: SolvedDevice[]
  private readonly opts: Required<CircuitOptions>

  /**
   * Branch unknown index per device, or -1. An array rather than a Map: this
   * is read for every device on every Newton iteration of every timestep.
   */
  private branchIndex: Int32Array
  private extraCount = 0
  private size = 0

  /** Solution state carried between timesteps. */
  private x: Float64Array
  /** Capacitor voltages from the previous accepted step, by device index. */
  private capV: Float64Array
  /** Inductor currents from the previous accepted step, by device index. */
  private indI: Float64Array

  private A: Float64Array
  private rhs: Float64Array

  /**
   * Scratch for the LU solve. Allocating these per iteration was costing more
   * than the arithmetic, a 33-unknown circuit churned ~140 MB/s of garbage
   * and ran at a twelfth of real time.
   */
  private luA: Float64Array
  /** The matrix `luA` holds the factors of, and the row swaps that went into them. */
  private luOf: Float64Array
  private perm: Int32Array
  private factored = false
  private solvedFor: Float64Array
  private luB: Float64Array
  private luX: Float64Array
  private prev: Float64Array
  /** Last accepted junction voltage, per device slot. */
  private vjPrev: Float64Array

  time = 0

  constructor(nodeCount: number, devices: SolvedDevice[], opts: CircuitOptions = {}) {
    this.nodeCount = nodeCount
    this.devices = devices
    this.opts = { maxIter: opts.maxIter ?? 120, abstol: opts.abstol ?? 1e-9, reltol: opts.reltol ?? 1e-4 }

    this.branchIndex = new Int32Array(devices.length).fill(-1)
    for (let i = 0; i < devices.length; i++) {
      const k = devices[i].k
      if (k === 'v' || k === 'l' || k === 'op') this.branchIndex[i] = this.extraCount++
    }

    this.size = nodeCount + this.extraCount
    this.x = new Float64Array(this.size)
    this.capV = new Float64Array(devices.length)
    this.indI = new Float64Array(devices.length)
    this.A = new Float64Array(this.size * this.size)
    this.rhs = new Float64Array(this.size)
    this.luA = new Float64Array(this.size * this.size)
    this.luOf = new Float64Array(this.size * this.size)
    this.perm = new Int32Array(this.size)
    this.solvedFor = new Float64Array(this.size)
    this.luB = new Float64Array(this.size)
    this.luX = new Float64Array(this.size)
    this.prev = new Float64Array(this.size)
    // Two junctions per device is enough: a diode uses one, a BJT both.
    this.vjPrev = new Float64Array(this.devices.length * 2)
  }

  /**
   * LU with partial pivoting, in place on the preallocated workspace.
   * Returns false if the matrix is singular.
   *
   * The factors are kept. A build with nothing in it but wire, loads and
   * supplies has the same matrix on every step, and factorising it is nearly
   * all of the work.
   */
  private solveInto(): boolean {
    const n = this.size
    if (n === 0) return true
    const A = this.luA
    const b = this.luB
    const perm = this.perm

    if (!this.factored || !equal(this.A, this.luOf)) {
      this.factored = false
      A.set(this.A)
      for (let k = 0; k < n; k++) {
        let piv = k
        let best = Math.abs(A[k * n + k])
        for (let r = k + 1; r < n; r++) {
          const v = Math.abs(A[r * n + k])
          if (v > best) {
            best = v
            piv = r
          }
        }
        if (best < 1e-18) return false

        perm[k] = piv
        const rowK = k * n
        if (piv !== k) {
          const rowP = piv * n
          for (let c = 0; c < n; c++) {
            const t = A[rowK + c]
            A[rowK + c] = A[rowP + c]
            A[rowP + c] = t
          }
        }

        const akk = A[rowK + k]
        for (let r = k + 1; r < n; r++) {
          const rowR = r * n
          if (A[rowR + k] === 0) continue
          const f = (A[rowR + k] /= akk)
          for (let c = k + 1; c < n; c++) A[rowR + c] -= f * A[rowK + c]
        }
      }
      this.luOf.set(this.A)
      this.factored = true
    }
    /* The same matrix and the same sources: `luX` is still the answer. */
    else if (equal(this.rhs, this.solvedFor)) return true

    b.set(this.rhs)
    this.solvedFor.set(this.rhs)
    for (let k = 0; k < n; k++) {
      const piv = perm[k]
      if (piv === k) continue
      const t = b[k]
      b[k] = b[piv]
      b[piv] = t
    }
    for (let r = 1; r < n; r++) {
      let sum = b[r]
      const row = r * n
      for (let c = 0; c < r; c++) sum -= A[row + c] * b[c]
      b[r] = sum
    }

    const x = this.luX
    for (let r = n - 1; r >= 0; r--) {
      let s = b[r]
      const row = r * n
      for (let c = r + 1; c < n; c++) s -= A[row + c] * x[c]
      x[r] = s / A[row + r]
    }
    for (let i = 0; i < n; i++) if (!isFinite(x[i])) return false
    return true
  }

  /* ---------------- stamping helpers ---------------- */

  private addA(r: number, c: number, val: number): void {
    if (r < 0 || c < 0) return
    this.A[r * this.size + c] += val
  }

  private addRhs(r: number, val: number): void {
    if (r < 0) return
    this.rhs[r] += val
  }

  private conductance(a: number, b: number, g: number): void {
    this.addA(a, a, g)
    this.addA(b, b, g)
    this.addA(a, b, -g)
    this.addA(b, a, -g)
  }

  private current(a: number, b: number, i: number): void {
    // Positive `i` flows from a to b through the source, i.e. out of node a.
    this.addRhs(a, -i)
    this.addRhs(b, i)
  }

  /**
   * Where a junction is allowed to linearise this iteration, remembering where
   * it linearised last so the limiter can switch itself off near the solution.
   */
  private limitJunction(slot: number, v: number, is: number, n: number): number {
    const nvt = n * VT
    const limited = pnjlim(v, this.vjPrev[slot], nvt, junctionVcrit(is, nvt))
    this.vjPrev[slot] = limited
    return limited
  }

  private nodeV(n: number): number {
    return n === GROUND ? 0 : this.x[n]
  }

  /* ---------------- waveform ---------------- */

  private waveValue(w: WaveSpec | undefined, base: number, t: number): number {
    if (!w || w.shape === 'dc') return base
    const ph = w.phase / 360
    const x = ((t * w.freq + ph) % 1 + 1) % 1
    let s = 0
    switch (w.shape) {
      case 'sine': s = Math.sin(2 * Math.PI * x); break
      case 'square': s = x < w.duty ? 1 : -1; break
      case 'tri': s = x < 0.5 ? 4 * x - 1 : 3 - 4 * x; break
      case 'pulse': s = x < w.duty ? 1 : 0; break
    }
    return w.offset + w.amp * s
  }

  /* ---------------- assembly ---------------- */

  /**
   * @param h timestep in seconds; 0 requests a DC operating point (caps open,
   *          inductors short).
   */
  private assemble(h: number, t: number): void {
    this.A.fill(0)
    this.rhs.fill(0)

    // A tiny conductance to ground on every node keeps floating sub-circuits
    // solvable instead of producing a singular matrix.
    for (let n = 0; n < this.nodeCount; n++) this.addA(n, n, GMIN)

    for (let i = 0; i < this.devices.length; i++) {
      const d = this.devices[i]
      switch (d.k) {
        case 'r': {
          this.conductance(d.a, d.b, 1 / Math.max(d.r, 1e-9))
          break
        }
        case 'sw': {
          this.conductance(d.a, d.b, 1 / Math.max(d.r, 1e-9))
          break
        }
        case 'i': {
          this.current(d.a, d.b, d.i)
          break
        }
        case 'v': {
          const br = this.nodeCount + this.branchIndex[i]
          this.addA(d.a, br, 1)
          this.addA(d.b, br, -1)
          this.addA(br, d.a, 1)
          this.addA(br, d.b, -1)
          this.rhs[br] += this.waveValue(d.wave, d.v, t)
          break
        }
        case 'c': {
          if (h <= 0) break // DC: an ideal capacitor is an open circuit
          const geq = d.c / h
          const ieq = geq * this.capV[i]
          this.conductance(d.a, d.b, geq)
          this.current(d.a, d.b, -ieq)
          break
        }
        case 'l': {
          const br = this.nodeCount + this.branchIndex[i]
          this.addA(d.a, br, 1)
          this.addA(d.b, br, -1)
          this.addA(br, d.a, 1)
          this.addA(br, d.b, -1)
          if (h <= 0) {
            // DC: v = i * dcr
            this.addA(br, br, -d.dcr)
          } else {
            const req = d.l / h
            this.addA(br, br, -(req + d.dcr))
            this.rhs[br] += -req * this.indI[i]
          }
          break
        }
        case 'd': {
          const raw = this.nodeV(d.a) - this.nodeV(d.b)
          const v = this.limitJunction(i * 2, raw, d.is, d.n)
          const { g, ieq } = diodeLinearise(v, d.is, d.n, d.bv)
          this.conductance(d.a, d.b, g)
          this.current(d.a, d.b, ieq)
          break
        }
        case 'bjt': {
          this.stampBjt(d, i * 2)
          break
        }
        case 'mos': {
          this.stampMos(d)
          break
        }
        case 'op': {
          const br = this.nodeCount + this.branchIndex[i]
          // Output branch: current flows out of the op-amp into node o.
          this.addA(d.o, br, 1)
          const vd = this.nodeV(d.p) - this.nodeV(d.n)
          const vout = d.gain * vd
          if (vout >= d.vhi || vout <= d.vlo) {
            // Saturated: output is a fixed voltage source to ground.
            this.addA(br, d.o, 1)
            this.rhs[br] += vout >= d.vhi ? d.vhi : d.vlo
          } else {
            // Linear: v_o - gain*(v_p - v_n) = 0
            this.addA(br, d.o, 1)
            this.addA(br, d.p, -d.gain)
            this.addA(br, d.n, d.gain)
          }
          break
        }
      }
    }
  }

  /**
   * Ebers-Moll transport model. Both junctions are linearised as diodes and the
   * transport current is stamped as two voltage-controlled current sources.
   */
  private stampBjt(d: Extract<SolvedDevice, { k: 'bjt' }>, slot: number): void {
    const sgn = d.pnp ? -1 : 1
    const B = d.b
    const C = d.c
    const E = d.e

    const bf = Math.max(d.bf, 1)
    const br = 1.5 // reverse beta; adequate for forward-active and saturation
    const vbe = sgn * (this.nodeV(B) - this.nodeV(E))
    const vbc = sgn * (this.nodeV(B) - this.nodeV(C))

    const vbeLin = this.limitJunction(slot, vbe, d.is / bf, 1)
    const vbcLin = this.limitJunction(slot + 1, vbc, d.is / br, 1)
    const be = diodeLinearise(vbeLin, d.is / bf, 1)
    const bc = diodeLinearise(vbcLin, d.is / br, 1)

    // Junction conductances plus their Newton residual currents.
    this.conductance(B, E, be.g)
    this.conductance(B, C, bc.g)
    this.current(B, E, sgn * be.ieq)
    this.current(B, C, sgn * bc.ieq)

    // Transport current, collector to emitter: Ict = bf*Ibe - br*Ibc.
    const gmf = bf * be.g
    const gmr = br * bc.g
    const ict = bf * be.i - br * bc.i

    // VCCS: gmf * (V_B - V_E), from C to E.
    this.addA(C, B, gmf)
    this.addA(C, E, -gmf)
    this.addA(E, B, -gmf)
    this.addA(E, E, gmf)
    // VCCS: -gmr * (V_B - V_C), from C to E.
    this.addA(C, B, -gmr)
    this.addA(C, C, gmr)
    this.addA(E, B, gmr)
    this.addA(E, C, -gmr)

    const ieq = ict - gmf * vbeLin + gmr * vbcLin
    this.current(C, E, sgn * ieq)
  }

  private stampMos(d: Extract<SolvedDevice, { k: 'mos' }>): void {
    const sgn = d.p ? -1 : 1
    const vgs = sgn * (this.nodeV(d.g) - this.nodeV(d.s))
    const vds = sgn * (this.nodeV(d.d) - this.nodeV(d.s))
    const vov = vgs - d.vth

    let id = 0
    let gm = 0
    let gds = 0

    if (vov <= 0) {
      // Cut-off, leave only the leakage handled by GMIN.
      gds = 1e-12
    } else if (vds >= vov) {
      // Saturation, with a small channel-length modulation term for stability.
      const lambda = 0.02
      id = 0.5 * d.kp * vov * vov * (1 + lambda * vds)
      gm = d.kp * vov * (1 + lambda * vds)
      gds = 0.5 * d.kp * vov * vov * lambda + 1e-9
    } else {
      // Triode.
      id = d.kp * (vov * vds - 0.5 * vds * vds)
      gm = d.kp * vds
      gds = d.kp * (vov - vds)
    }

    // Bulk-limited by the specified on-resistance.
    if (d.rds > 0 && gds > 0 && 1 / gds < d.rds) gds = 1 / d.rds

    this.conductance(d.d, d.s, gds)
    this.addA(d.d, d.g, gm)
    this.addA(d.d, d.s, -gm)
    this.addA(d.s, d.g, -gm)
    this.addA(d.s, d.s, gm)

    const ieq = id - gm * vgs - gds * vds
    this.current(d.d, d.s, sgn * ieq)
  }

  /* ---------------- solve ---------------- */

  /** One Newton-converged step. `h = 0` gives the DC operating point. */
  step(h: number): StepResult {
    const { maxIter, abstol, reltol } = this.opts
    const prev = this.prev
    const linear = !this.hasNonlinear()
    let iterations = 0
    let converged = false

    for (let it = 0; it < maxIter; it++) {
      iterations = it + 1
      prev.set(this.x)
      this.assemble(h, this.time + h)
      if (!this.solveInto()) break
      const sol = this.luX

      if (linear) {
        // Nothing to iterate: one solve is the answer.
        this.x.set(sol)
        converged = true
        break
      }

      // Damped update keeps exponential junctions from overshooting.
      let maxDelta = 0
      for (let i = 0; i < this.size; i++) {
        let d = sol[i] - prev[i]
        const limit = 0.5
        if (d > limit) d = limit
        else if (d < -limit) d = -limit
        this.x[i] = prev[i] + d
        const tol = abstol + reltol * Math.abs(this.x[i])
        const rel = Math.abs(sol[i] - prev[i]) / tol
        if (rel > maxDelta) maxDelta = rel
      }

      if (maxDelta < 1) {
        this.x.set(sol)
        converged = true
        break
      }
    }

    if (converged && h > 0) {
      for (let i = 0; i < this.devices.length; i++) {
        const d = this.devices[i]
        if (d.k === 'c') this.capV[i] = this.nodeV(d.a) - this.nodeV(d.b)
        else if (d.k === 'l') this.indI[i] = this.x[this.nodeCount + this.branchIndex[i]]
      }
      this.time += h
    }

    return {
      converged,
      iterations,
      v: this.x.subarray(0, this.nodeCount),
      branch: this.x.subarray(this.nodeCount),
    }
  }

  private nonlinearCache: boolean | null = null
  private hasNonlinear(): boolean {
    if (this.nonlinearCache === null) {
      this.nonlinearCache = this.devices.some((d) => d.k === 'd' || d.k === 'bjt' || d.k === 'mos' || d.k === 'op')
    }
    return this.nonlinearCache
  }

  /** Nothing in it stores charge, switches or oscillates, so any step length gives the same answer. */
  get steady(): boolean {
    return (this.steadyCache ??= this.devices.every((d) => d.k === 'r' || d.k === 'sw' || d.k === 'i' || (d.k === 'v' && (!d.wave || d.wave.shape === 'dc'))))
  }
  private steadyCache: boolean | null = null

  /** Reset reactive state and re-seed from a DC operating point. */
  reset(): StepResult {
    this.x.fill(0)
    this.capV.fill(0)
    this.indI.fill(0)
    this.vjPrev.fill(0)
    this.time = 0
    return this.step(0)
  }

  voltage(node: number): number {
    return this.nodeV(node)
  }

  /**
   * Retune a device between timesteps. Behavioural parts drive their pins by
   * adjusting the Norton current and conductance the netlist gave them; the
   * matrix is reassembled from `devices` on every iteration, so a plain field
   * update is all that is needed.
   */
  setSourceValue(index: number, v: number): void {
    const d = this.devices[index]
    if (d?.k === 'v') d.v = v
  }

  setSourceCurrent(index: number, i: number): void {
    const d = this.devices[index]
    if (d?.k === 'i') d.i = i
  }

  setResistance(index: number, r: number): void {
    const d = this.devices[index]
    if (d?.k === 'r' || d?.k === 'sw') d.r = Math.max(r, 1e-4)
  }

  /** Current through a device, amps, positive from its first to second node. */
  deviceCurrent(index: number): number {
    const d = this.devices[index]
    if (!d) return 0
    switch (d.k) {
      case 'r':
      case 'sw':
        return (this.nodeV(d.a) - this.nodeV(d.b)) / Math.max(d.r, 1e-9)
      case 'i':
        return d.i
      case 'v':
      case 'l':
      case 'op':
        return this.x[this.nodeCount + Math.max(this.branchIndex[index], 0)]
      case 'c':
        return 0
      case 'd': {
        const v = this.nodeV(d.a) - this.nodeV(d.b)
        return diodeLinearise(v, d.is, d.n, d.bv).i
      }
      case 'mos': {
        const sgn = d.p ? -1 : 1
        const vgs = sgn * (this.nodeV(d.g) - this.nodeV(d.s))
        const vds = sgn * (this.nodeV(d.d) - this.nodeV(d.s))
        const vov = vgs - d.vth
        if (vov <= 0) return 0
        return sgn * (vds >= vov ? 0.5 * d.kp * vov * vov : d.kp * (vov * vds - 0.5 * vds * vds))
      }
      case 'bjt': {
        const sgn = d.pnp ? -1 : 1
        const vbe = sgn * (this.nodeV(d.b) - this.nodeV(d.e))
        const af = d.bf / (1 + d.bf)
        return sgn * af * diodeLinearise(vbe, d.is / af, 1).i
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Device linearisation                                                */
/* ------------------------------------------------------------------ */

/**
 * One exponential junction, evaluated exactly at `vd`.
 *
 * The only clamp here is on the deep reverse region, where the exponential has
 * long since underflowed and evaluating it further buys nothing. `vd` comes
 * back so the caller can build its companion model about the same point.
 */
function evalJunction(vd: number, is: number, nvt: number): { g: number; i: number; vd: number } {
  const v = vd < -5 * nvt ? -5 * nvt : vd
  const e = Math.exp(Math.min(v / nvt, 80))
  return { i: is * (e - 1), g: Math.max((is / nvt) * e, GMIN), vd: v }
}

/**
 * The junction voltage a Newton step is allowed to move to.
 *
 * A raw Newton step across an exponential overshoots by orders of magnitude,
 * so large forward steps are compressed logarithmically. What matters as much
 * as the compression is that it stops: the rule only applies to steps larger
 * than 2 kT/q, so once the iteration is close the limiter is inert and Newton
 * converges properly. A limiter without that condition never lets go, and the
 * iteration sits in a small cycle around the answer forever.
 *
 * This is SPICE's pnjlim, and it is the reason the backlight of a display
 * settles in a couple of iterations instead of burning the whole budget.
 */
export function pnjlim(vnew: number, vold: number, vt: number, vcrit: number): number {
  if (vnew > vcrit && Math.abs(vnew - vold) > 2 * vt) {
    if (vold > 0) {
      const arg = 1 + (vnew - vold) / vt
      return arg > 0 ? vold + vt * Math.log(arg) : vcrit
    }
    return vt * Math.log(Math.max(vnew / vt, 1e-9))
  }
  return vnew
}

/** Forward voltage above which a junction needs limiting at all. */
export function junctionVcrit(is: number, nvt: number): number {
  return nvt * Math.log(nvt / (Math.SQRT2 * Math.max(is, 1e-40)))
}

/** Saturation current of the reverse breakdown knee. */
const IS_BV = 1e-10

/**
 * Shockley diode linearised about `v`. Passing `bv` adds a reverse breakdown
 * knee, which is what makes a Zener a Zener rather than an open circuit.
 */
export function diodeLinearise(
  v: number,
  is: number,
  n: number,
  bv?: number,
): { g: number; i: number; ieq: number } {
  const nvt = n * VT
  const fwd = evalJunction(v, is, nvt)
  let i = fwd.i
  let g = fwd.g
  let ieq = fwd.i - fwd.g * fwd.vd

  if (bv !== undefined && bv > 0) {
    // A second junction facing the other way, offset by the breakdown voltage.
    const rev = evalJunction(-(v + bv), IS_BV, VT)
    i -= rev.i
    g += rev.g
    // Seen from `v` this branch carries -i_r with slope +g_r, and its own
    // evaluation point maps back to this terminal voltage.
    ieq += -rev.i - rev.g * (-rev.vd - bv)
  }

  return { g, i, ieq }
}

/** Saturation current that puts `vf` volts across the junction at `iref`. */
export function isFromVf(vf: number, n: number, iref = 0.02): number {
  return iref / (Math.exp(vf / (n * VT)) - 1)
}

/* ------------------------------------------------------------------ */
/* Dense LU with partial pivoting                                      */
/* ------------------------------------------------------------------ */

export function luSolve(Ain: Float64Array, bin: Float64Array, n: number): Float64Array | null {
  if (n === 0) return new Float64Array(0)
  const A = Ain.slice()
  const b = bin.slice()

  for (let k = 0; k < n; k++) {
    // Pivot.
    let piv = k
    let best = Math.abs(A[k * n + k])
    for (let r = k + 1; r < n; r++) {
      const v = Math.abs(A[r * n + k])
      if (v > best) {
        best = v
        piv = r
      }
    }
    if (best < 1e-18) return null // singular

    if (piv !== k) {
      for (let c = 0; c < n; c++) {
        const t = A[k * n + c]
        A[k * n + c] = A[piv * n + c]
        A[piv * n + c] = t
      }
      const t = b[k]
      b[k] = b[piv]
      b[piv] = t
    }

    const akk = A[k * n + k]
    for (let r = k + 1; r < n; r++) {
      const f = A[r * n + k] / akk
      if (f === 0) continue
      A[r * n + k] = 0
      for (let c = k + 1; c < n; c++) A[r * n + c] -= f * A[k * n + c]
      b[r] -= f * b[k]
    }
  }

  const x = new Float64Array(n)
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r]
    for (let c = r + 1; c < n; c++) s -= A[r * n + c] * x[c]
    x[r] = s / A[r * n + r]
  }
  for (let i = 0; i < n; i++) if (!isFinite(x[i])) return null
  return x
}
