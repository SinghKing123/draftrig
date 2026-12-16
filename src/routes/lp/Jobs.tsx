import { useState, type CSSProperties, type ReactNode } from 'react'

/**
 * Three jobs from three trades, each worked out live on the page.
 *
 * A contractor's stair stringer, a maker's gear and a job shop's motor
 * plate: the same three parts the adverts show Drafter making. Each one
 * has a number to move and a drawing that follows it, and every figure
 * under a drawing is worked out here with the arithmetic Drafter's own
 * scripts and the program's check use: the stair from the stringer
 * script, the gear from the involute script, the plate's cut length and
 * mass the way `check` adds them up. At the starting values they agree
 * with what the program printed when the adverts were filmed (14 risers
 * at 185.7 mm; 10 holes, 760 mm of cutting, 135 g).
 *
 * The drawings use the program's colours for its layers: outline in ink,
 * dimensions in amber, centre lines in red, notes in green.
 */

/* ------------------------------------------------------------------ */
/* drawing helpers                                                       */
/* ------------------------------------------------------------------ */

const W = 800
const H = 520

type P = [number, number]

/** Millimetres to drawing units: one scale, y up, centred in the box. */
interface Fit {
  x: (v: number) => number
  y: (v: number) => number
  s: number
}

function fit(minX: number, minY: number, maxX: number, maxY: number, pad = 18): Fit {
  const s = Math.min((W - 2 * pad) / (maxX - minX), (H - 2 * pad) / (maxY - minY))
  const ox = (W - (maxX - minX) * s) / 2 - minX * s
  const oy = (H + (maxY - minY) * s) / 2 + minY * s
  return { x: (v) => ox + v * s, y: (v) => oy - v * s, s }
}

const n1 = (v: number): string => (Math.round(v * 10) / 10).toLocaleString('en-US', { maximumFractionDigits: 1 })
const n0 = (v: number): string => Math.round(v).toLocaleString('en-US')

function Arrow({ x, y, dx, dy }: { x: number; y: number; dx: number; dy: number }) {
  const L = 8
  const w = 2.6
  const px = -dy
  const py = dx
  const bx = x - dx * L
  const by = y - dy * L
  return <path className="jb-arrow" d={`M${x},${y}L${bx + px * w},${by + py * w}L${bx - px * w},${by - py * w}Z`} />
}

/** A horizontal dimension between two points, its line at height `at`. */
function HDim({ a, b, at, text }: { a: P; b: P; at: number; text: string }) {
  const up = at < Math.min(a[1], b[1])
  const o = up ? -4 : 4
  return (
    <g>
      <path className="jb-ext" d={`M${a[0]},${a[1] + (up ? -3 : 3)}V${at + o}M${b[0]},${b[1] + (up ? -3 : 3)}V${at + o}`} />
      <path className="jb-dim" d={`M${a[0]},${at}H${b[0]}`} />
      <Arrow x={a[0]} y={at} dx={-1} dy={0} />
      <Arrow x={b[0]} y={at} dx={1} dy={0} />
      <text className="jb-dimt" x={(a[0] + b[0]) / 2} y={at - 6} textAnchor="middle">
        {text}
      </text>
    </g>
  )
}

/** A vertical dimension between two points, its line at `at` across. */
function VDim({ a, b, at, text }: { a: P; b: P; at: number; text: string }) {
  const right = at > Math.max(a[0], b[0])
  const o = right ? 4 : -4
  const mid = (a[1] + b[1]) / 2
  const tx = right ? at + 14 : at - 7
  return (
    <g>
      <path className="jb-ext" d={`M${a[0] + (right ? 3 : -3)},${a[1]}H${at + o}M${b[0] + (right ? 3 : -3)},${b[1]}H${at + o}`} />
      <path className="jb-dim" d={`M${at},${a[1]}V${b[1]}`} />
      <Arrow x={at} y={Math.min(a[1], b[1])} dx={0} dy={-1} />
      <Arrow x={at} y={Math.max(a[1], b[1])} dx={0} dy={1} />
      <text className="jb-dimt" x={tx} y={mid} textAnchor="middle" transform={`rotate(-90 ${tx} ${mid})`}>
        {text}
      </text>
    </g>
  )
}

/** A leader: a line from a point on the part out to a note. */
function Leader({ from, to, text, end = 'start' }: { from: P; to: P; text: string; end?: 'start' | 'end' }) {
  const dir = end === 'start' ? 1 : -1
  const dx = to[0] - from[0]
  const dy = to[1] - from[1]
  const l = Math.hypot(dx, dy) || 1
  return (
    <g>
      <path className="jb-dim" d={`M${from[0]},${from[1]}L${to[0]},${to[1]}h${dir * 10}`} />
      <Arrow x={from[0]} y={from[1]} dx={-dx / l} dy={-dy / l} />
      <text className="jb-dimt" x={to[0] + dir * 14} y={to[1] + 4} textAnchor={end}>
        {text}
      </text>
    </g>
  )
}

function poly(pts: P[], f: Fit, close = true): string {
  return pts.map(([x, y], i) => `${i ? 'L' : 'M'}${f.x(x).toFixed(1)},${f.y(y).toFixed(1)}`).join('') + (close ? 'Z' : '')
}

function circle(cx: number, cy: number, d: number, f: Fit, cls: string) {
  return <circle className={cls} cx={f.x(cx)} cy={f.y(cy)} r={(d / 2) * f.s} />
}

/* ------------------------------------------------------------------ */
/* controls                                                              */
/* ------------------------------------------------------------------ */

function Slider(props: {
  label: string
  value: number
  min: number
  max: number
  step: number
  show: string
  onChange: (v: number) => void
}) {
  const { label, value, min, max, step, show, onChange } = props
  const p = ((value - min) / (max - min)) * 100
  return (
    <label className="dr-ctl jb-ctl">
      <span className="dr-ctl-top">
        <span>{label}</span>
        <b>{show}</b>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--p': `${p}%` } as CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  )
}

function Seg<T extends string | number>(props: {
  label: string
  value: T
  options: { v: T; label: string }[]
  onChange: (v: T) => void
}) {
  const { label, value, options, onChange } = props
  return (
    <div className="jb-seg-wrap">
      <span className="jb-seg-label">{label}</span>
      <div className="jb-seg" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={String(o.v)}
            type="button"
            role="radio"
            aria-checked={o.v === value}
            onClick={() => onChange(o.v)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/** The sentence, in the bar the program sends to Drafter. */
function Ask({ children }: { children: ReactNode }) {
  return (
    <div className="jb-ask">
      <span className="jb-ask-who">
        <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M8 0c.5 3.9 2.6 6.9 8 8-5.4 1.1-7.5 4.1-8 8-.5-3.9-2.6-6.9-8-8 5.4-1.1 7.5-4.1 8-8Z" fill="currentColor" />
        </svg>
        Drafter
      </span>
      <p>{children}</p>
    </div>
  )
}

function Figures({ items }: { items: [string, string][] }) {
  return (
    <dl className="jb-figs">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  )
}

function Job(props: { id: string; title: string; text: string; ask: ReactNode; controls: ReactNode; drawing: ReactNode; label: string; figures: [string, string][] }) {
  return (
    <article className="dr-bench-item jb" id={props.id}>
      <div className="dr-bench-copy">
        <h3>{props.title}</h3>
        <p>{props.text}</p>
        <Ask>{props.ask}</Ask>
        <div className="jb-ctls">{props.controls}</div>
      </div>
      <div className="dr-bench-rig">
        <figure className="dr-plate jb-plate">
          <svg className="jb-ink" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={props.label}>
            {props.drawing}
          </svg>
          <Figures items={props.figures} />
        </figure>
      </div>
    </article>
  )
}

/* ------------------------------------------------------------------ */
/* 1. a stair stringer                                                   */
/* ------------------------------------------------------------------ */

/** Lengths the timber is sold in, in metres. */
const STOCK = [2.4, 3.0, 3.6, 4.2, 4.8, 5.4, 6.0, 6.6, 7.2]

/** The stringer script's arithmetic: tools/reel/cadrig/stair-stringer.js. */
function stringer(total: number, going: number) {
  const board = 300
  const maxRise = 190
  const n = Math.ceil(total / maxRise)
  const rise = total / n
  const treads = n - 1
  const run = treads * going
  const k = rise / going
  const pitch = (Math.atan(k) * 180) / Math.PI
  const notch = (rise * going) / Math.hypot(rise, going)
  const throat = board - notch
  const c = throat * Math.hypot(1, k)
  const pts: P[] = [[0, 0]]
  for (let i = 1; i <= treads; i++) {
    pts.push([(i - 1) * going, i * rise])
    pts.push([i * going, i * rise])
  }
  pts.push([run, k * run - c])
  pts.push([c / k, 0])
  const h = Math.hypot(rise, going)
  const along = pts.map(([x, y]) => (x * going) / h + (y * rise) / h)
  const length = Math.max(...along) - Math.min(...along)
  const stock = STOCK.find((m) => m * 1000 >= length) ?? Math.ceil(length / 600) * 0.6
  return { n, rise, treads, run, pitch, throat, length, stock, pts }
}

function Stair() {
  const [total, setTotal] = useState(2600)
  const [going, setGoing] = useState(250)
  const s = stringer(total, going)
  const f = fit(-0.1 * s.run - 120, -0.12 * total - 130, s.run * 1.1 + 160, total * 1.03 + 60)

  const floor = f.y(0)
  const top = f.y(total)
  const dimBelow = floor + 46
  const right = f.x(s.run) + 0.06 * s.run * f.s + 34
  const first: P = [f.x(0), f.y(s.rise)]
  const note1 = `${s.n} RISERS @ ${n1(s.rise)}   ${s.treads} GOINGS @ ${going}`
  const note2 = `PITCH ${n1(s.pitch)}°   THROAT ${n0(s.throat)}   47 x 300 C24`

  return (
    <Job
      id="stairs"
      title="Stair stringers"
      text="Give it the height and the timber. It works out the risers and the pitch, checks what the notches leave of the board, and draws the stringer with every cut dimensioned."
      ask={
        <>
          A stair stringer for {n0(total)} mm floor to floor, {going} mm goings, cut from 47 × 300 C24. Dimension it and tell me the pitch.
        </>
      }
      controls={
        <>
          <Slider label="Floor to floor" value={total} min={1800} max={3600} step={10} show={`${n0(total)} mm`} onChange={setTotal} />
          <Seg
            label="Going"
            value={going}
            options={[225, 250, 275, 300].map((v) => ({ v, label: String(v) }))}
            onChange={setGoing}
          />
        </>
      }
      label={`A stair stringer drawn for ${total} mm floor to floor: ${note1.toLowerCase()}, pitch ${n1(s.pitch)} degrees.`}
      figures={[
        ['Risers', `${s.n} × ${n1(s.rise)} mm`],
        ['Goings', `${s.treads} × ${going} mm`],
        ['Pitch', `${n1(s.pitch)}°`],
        ['Throat', `${n0(s.throat)} mm`],
        ['Board', `${s.stock.toFixed(1)} m`],
      ]}
      drawing={
        <>
          {/* the floors it spans */}
          <path className="jb-con" d={`M${f.x(-0.08 * s.run)},${floor}H${f.x(s.pts[s.pts.length - 1][0] + 0.12 * s.run)}`} />
          <path className="jb-con" d={`M${f.x(s.run)},${top}H${f.x(s.run * 1.1)}`} />
          <path className="jb-out" d={poly(s.pts, f)} />
          {/* one rise and one going, then the totals */}
          <VDim a={[f.x(0), floor]} b={first} at={f.x(0) - 26} text={n1(s.rise)} />
          <HDim a={first} b={[f.x(going), first[1]]} at={first[1] - 22} text={String(going)} />
          <HDim a={[f.x(0), floor]} b={[f.x(s.run), f.y(s.pts[s.pts.length - 2][1])]} at={dimBelow} text={n0(s.run)} />
          <VDim a={[f.x(s.run), floor]} b={[f.x(s.run), top]} at={right} text={n0(total)} />
          <text className="jb-note" x={f.x(s.run) - 6} y={f.y(total * 0.13)} textAnchor="end">
            {note1}
          </text>
          <text className="jb-note" x={f.x(s.run) - 6} y={f.y(total * 0.13) + 20} textAnchor="end">
            {note2}
          </text>
        </>
      }
    />
  )
}

/* ------------------------------------------------------------------ */
/* 2. a spur gear                                                        */
/* ------------------------------------------------------------------ */

const PA = (20 * Math.PI) / 180

/** The involute script's outline: tools/reel/cadrig/gear-teeth.js. */
function gear(z: number, m: number) {
  const rp = (m * z) / 2
  const ra = rp + m
  const rf = rp - 1.25 * m
  const rb = rp * Math.cos(PA)
  const inv = (a: number): number => Math.tan(a) - a
  const half = (r: number): number => Math.PI / (2 * z) + inv(PA) - inv(Math.acos(Math.min(1, rb / r)))
  const at = (r: number, a: number): P => [r * Math.cos(a), r * Math.sin(a)]
  const pts: P[] = []
  const r0 = Math.max(rb, rf)
  for (let k = 0; k < z; k++) {
    const c = (2 * Math.PI * k) / z
    const hb = half(r0)
    pts.push(at(rf, c - hb))
    for (let i = 0; i <= 8; i++) {
      const r = r0 + ((ra - r0) * i) / 8
      pts.push(at(r, c - half(r)))
    }
    const ha = half(ra)
    for (let i = 1; i < 4; i++) pts.push(at(ra, c - ha + (2 * ha * i) / 4))
    for (let i = 8; i >= 0; i--) {
      const r = r0 + ((ra - r0) * i) / 8
      pts.push(at(r, c + half(r)))
    }
    pts.push(at(rf, c + hb))
    const gap = (2 * Math.PI) / z - 2 * hb
    for (let i = 1; i < 3; i++) pts.push(at(rf, c + hb + (gap * i) / 3))
  }
  /* the area inside the teeth, less the bore and its keyway */
  let area = 0
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i]
    const [x2, y2] = pts[(i + 1) % pts.length]
    area += x1 * y2 - x2 * y1
  }
  area = Math.abs(area) / 2
  const kx = 1.5
  const ky = Math.sqrt(16 - kx * kx)
  const key = 2 * kx * 5.4 - 2 * ((kx / 2) * ky + 8 * Math.asin(kx / 4))
  const bore = Math.PI * 16 + key
  return { rp, ra, rf, pts, area: area - bore, ky }
}

function Gear() {
  const [z, setZ] = useState(24)
  const [m, setM] = useState(2)
  const g = gear(z, m)
  const R = g.ra
  const f = fit(-R * 1.95, -R * 1.18, R * 1.95, R * 1.18)
  const cx = f.x(0)
  const cy = f.y(0)
  const vol = (g.area * 10) / 1000
  const grams = vol * 1.24
  const a = Math.PI / 4
  const kx = 1.5

  return (
    <Job
      id="gears"
      title="Gears"
      text="Name the teeth and the module. The involute flanks are calculated, not traced, and it tells you the mass in what you print it in before the printer starts."
      ask={
        <>
          A {z}-tooth spur gear, module {m}, 10 mm thick, with an 8 mm bore and a keyway. I'll print it in PLA.
        </>
      }
      controls={
        <>
          <Slider label="Teeth" value={z} min={17} max={60} step={1} show={String(z)} onChange={setZ} />
          <Seg
            label="Module"
            value={m}
            options={[1.5, 2, 2.5, 3].map((v) => ({ v, label: String(v) }))}
            onChange={setM}
          />
        </>
      }
      label={`A ${z}-tooth spur gear at module ${m}: ${n1(2 * g.ra)} mm outside, ${n1(2 * g.rp)} mm pitch diameter.`}
      figures={[
        ['Pitch Ø', `${n1(2 * g.rp)} mm`],
        ['Outside Ø', `${n1(2 * g.ra)} mm`],
        ['Root Ø', `${n1(2 * g.rf)} mm`],
        ['Volume', `${n1(vol)} cm³`],
        ['PLA', `${n0(grams)} g`],
      ]}
      drawing={
        <>
          <path className="jb-cen" d={`M${f.x(-R * 1.12)},${cy}H${f.x(R * 1.12)}M${cx},${f.y(R * 1.12)}V${f.y(-R * 1.12)}`} />
          {circle(0, 0, 2 * g.rp, f, 'jb-cen')}
          <path className="jb-out" d={poly(g.pts, f)} />
          <path
            className="jb-out"
            d={`M${f.x(kx)},${f.y(g.ky)}L${f.x(kx)},${f.y(5.4)}L${f.x(-kx)},${f.y(5.4)}L${f.x(-kx)},${f.y(g.ky)}A${4 * f.s},${4 * f.s} 0 1 0 ${f.x(kx)},${f.y(g.ky)}Z`}
          />
          <HDim a={[f.x(-R), cy]} b={[f.x(R), cy]} at={f.y(R) - 16} text={`Ø${n1(2 * g.ra)}`} />
          <Leader
            from={[f.x(g.rp * Math.cos(-a)), f.y(g.rp * Math.sin(-a))]}
            to={[f.x(R * 1.22), f.y(-R * 0.92)]}
            text={`PCD ${n1(2 * g.rp)}`}
          />
          <Leader from={[f.x(-4 * Math.cos(a)), f.y(-4 * Math.sin(a))]} to={[f.x(-R * 1.2), f.y(-R * 0.92)]} text="Ø8 + KEY 3" end="end" />
          <text className="jb-note" x={f.x(R * 1.16)} y={f.y(R * 0.62)}>
            SPUR GEAR
          </text>
          <text className="jb-note" x={f.x(R * 1.16)} y={f.y(R * 0.62) + 20}>
            {`m${m}  z${z}  20° PA`}
          </text>
          <text className="jb-note" x={f.x(R * 1.16)} y={f.y(R * 0.62) + 40}>
            10 THK  PLA
          </text>
        </>
      }
    />
  )
}

/* ------------------------------------------------------------------ */
/* 3. a motor plate for the laser                                        */
/* ------------------------------------------------------------------ */

interface Frame {
  /** The plate's side, its corner radius, and where its fixing holes sit. */
  side: number
  corner: number
  /** The motor's bolt square, its screw clearance and its pilot. */
  bolts: number
  screw: number
  pilot: number
  /** Holes in the corners, to fix the plate. */
  fix: number
  fixAt: number
  /** The belt slot: centre to centre, width, height below the centre. */
  slot: number
  slotW: number
  slotY: number
}

const FRAMES: Record<number, Frame> = {
  17: { side: 70, corner: 5, bolts: 31, screw: 3.4, pilot: 22, fix: 5.5, fixAt: 27, slot: 30, slotW: 6, slotY: -23 },
  23: { side: 100, corner: 6, bolts: 47.14, screw: 5.5, pilot: 38.1, fix: 6.6, fixAt: 42, slot: 40, slotW: 6, slotY: -36 },
  34: { side: 130, corner: 8, bolts: 69.6, screw: 6.6, pilot: 73, fix: 8.6, fixAt: 55, slot: 50, slotW: 8, slotY: -52 },
}

const METALS = {
  al: { name: '6061 aluminium', short: 'AL 6061', density: 2.7 },
  st: { name: 'mild steel', short: 'MILD STEEL', density: 7.85 },
}

/** What `check` adds up: every closed profile's length, and the area left between them. */
function plate(F: Frame, t: number, density: number) {
  const holes = [F.pilot, F.screw, F.screw, F.screw, F.screw, F.fix, F.fix, F.fix, F.fix]
  const outline = 4 * F.side - 8 * F.corner + 2 * Math.PI * F.corner
  const slotLen = 2 * F.slot + Math.PI * F.slotW
  const cut = outline + holes.reduce((s, d) => s + Math.PI * d, 0) + slotLen
  const area =
    F.side * F.side -
    (4 - Math.PI) * F.corner * F.corner -
    holes.reduce((s, d) => s + (Math.PI * d * d) / 4, 0) -
    (F.slot * F.slotW + (Math.PI * F.slotW * F.slotW) / 4)
  const grams = (area * t * density) / 1000
  return { count: holes.length + 1, cut, grams }
}

function Plate() {
  const [size, setSize] = useState<17 | 23 | 34>(23)
  const [t, setT] = useState(6)
  const [metal, setMetal] = useState<'al' | 'st'>('al')
  const F = FRAMES[size]
  const M = METALS[metal]
  const p = plate(F, t, M.density)
  const h = F.side / 2
  const f = fit(-h * 1.9, -h * 1.42, h * 1.9, h * 1.32)
  const b = F.bolts / 2
  const corners: P[] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]
  const r = F.corner
  const outline = `M${f.x(-h + r)},${f.y(-h)}H${f.x(h - r)}A${r * f.s},${r * f.s} 0 0 0 ${f.x(h)},${f.y(-h + r)}V${f.y(h - r)}A${r * f.s},${r * f.s} 0 0 0 ${f.x(h - r)},${f.y(h)}H${f.x(-h + r)}A${r * f.s},${r * f.s} 0 0 0 ${f.x(-h)},${f.y(h - r)}V${f.y(-h + r)}A${r * f.s},${r * f.s} 0 0 0 ${f.x(-h + r)},${f.y(-h)}Z`
  const sw = (F.slotW / 2) * f.s
  const s1 = f.x(-F.slot / 2)
  const s2 = f.x(F.slot / 2)
  const sy = f.y(F.slotY)
  const slot = `M${s1},${sy - sw}H${s2}A${sw},${sw} 0 0 1 ${s2},${sy + sw}H${s1}A${sw},${sw} 0 0 1 ${s1},${sy - sw}Z`
  const fp = Math.PI / 4

  return (
    <Job
      id="plates"
      title="Parts to quote"
      text="A customer's sentence becomes a drawing you can price: the cut length and the mass come with it, and the DXF goes to the laser."
      ask={
        <>
          A motor plate for a NEMA {size} stepper, {F.side} mm square in {t} mm {M.name}, with holes in the corners and a slot for the belt. Dimension it and give me the cut length.
        </>
      }
      controls={
        <>
          <Seg
            label="Motor"
            value={size}
            options={([17, 23, 34] as const).map((v) => ({ v, label: `NEMA ${v}` }))}
            onChange={setSize}
          />
          <Seg label="Thickness" value={t} options={[3, 6, 10].map((v) => ({ v, label: `${v} mm` }))} onChange={setT} />
          <Seg
            label="Material"
            value={metal}
            options={[
              { v: 'al' as const, label: 'Aluminium' },
              { v: 'st' as const, label: 'Steel' },
            ]}
            onChange={setMetal}
          />
        </>
      }
      label={`A NEMA ${size} motor plate, ${F.side} mm square: ${p.count} holes, ${n0(p.cut)} mm of cutting, ${n0(p.grams)} g in ${t} mm ${M.name}.`}
      figures={[
        ['Holes', String(p.count)],
        ['Cut length', `${n0(p.cut)} mm`],
        ['Mass', p.grams >= 1000 ? `${n1(p.grams / 1000)} kg` : `${n0(p.grams)} g`],
        ['Stock', `${t} mm ${metal === 'al' ? '6061' : 'steel'}`],
      ]}
      drawing={
        <>
          <path className="jb-cen" d={`M${f.x(-h * 1.14)},${f.y(0)}H${f.x(h * 1.14)}M${f.x(0)},${f.y(h * 1.14)}V${f.y(-h * 1.14)}`} />
          <path className="jb-out" d={outline} />
          {circle(0, 0, F.pilot, f, 'jb-out')}
          {corners.map(([x, y]) => (
            <g key={`${x}${y}`}>
              {circle(x * b, y * b, F.screw, f, 'jb-out')}
              {circle(x * F.fixAt, y * F.fixAt, F.fix, f, 'jb-out')}
            </g>
          ))}
          <path className="jb-out" d={slot} />
          <HDim a={[f.x(-h), f.y(-h)]} b={[f.x(h), f.y(-h)]} at={f.y(-h) + 30} text={String(F.side)} />
          <VDim a={[f.x(h), f.y(-h)]} b={[f.x(h), f.y(h)]} at={f.x(h) + 30} text={String(F.side)} />
          <HDim a={[f.x(-b), f.y(b)]} b={[f.x(b), f.y(b)]} at={f.y(h) - 18} text={String(F.bolts)} />
          <Leader
            from={[f.x((F.pilot / 2) * Math.cos(fp)), f.y((F.pilot / 2) * Math.sin(-fp))]}
            to={[f.x(h * 1.22), f.y(-h * 0.5)]}
            text={`Ø${n1(F.pilot)}`}
          />
          <Leader
            from={[f.x(-F.fixAt - (F.fix / 2) * Math.cos(fp)), f.y(F.fixAt + (F.fix / 2) * Math.sin(fp))]}
            to={[f.x(-h * 1.22), f.y(h * 1.12)]}
            text={`4x Ø${n1(F.fix)} THRU`}
            end="end"
          />
          <Leader
            from={[f.x(-b - (F.screw / 2) * Math.cos(fp)), f.y(-b - (F.screw / 2) * Math.sin(fp))]}
            to={[f.x(-h * 1.22), f.y(-h * 0.62)]}
            text={`4x Ø${n1(F.screw)} THRU`}
            end="end"
          />
          <text className="jb-note" x={f.x(0)} y={f.y(-h) + 66} textAnchor="middle">
            {`NEMA ${size} MOTOR PLATE   ${t} mm ${M.short}`}
          </text>
        </>
      }
    />
  )
}

export function Jobs() {
  return (
    <div className="dr-bench jb-list">
      <Stair />
      <Gear />
      <Plate />
    </div>
  )
}
