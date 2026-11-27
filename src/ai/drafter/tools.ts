/**
 * What Drafter can do to a document.
 *
 * This is the whole of it. A model with no tools can describe a circuit,
 * and a description is what a chat window already gives you: the thing
 * worth building is an assistant whose output is an edit — parts on the
 * bench, wires between terminals, a value changed — in the document that
 * is open, which you can then undo, drag about and simulate like anything
 * else you placed yourself.
 *
 * So every tool here is a call into the same store the panels write to.
 * There is no second document and no import format in the middle: when
 * Drafter adds a resistor it calls `addPart`, exactly as clicking the
 * catalogue does, and the part that appears is an ordinary part.
 *
 * Three rules hold the set together.
 *
 * Nothing may be invented. A model asked for a 555 will happily call a
 * part `ne555` or `timer-555-dip8`; this catalogue has its own ids and no
 * others, so `add_part` takes an id that came out of `search_parts` and
 * refuses anything else, with the near misses in the error so the next
 * call can be right.
 *
 * Every tool answers with what the next one needs. `add_part` returns the
 * new part's terminals, because the call after it is almost always a wire
 * and the alternative is a round trip to ask what the part's pins are
 * called.
 *
 * Nothing here destroys work. There is no "clear the document" tool, and
 * `remove_parts` only takes ids. A turn can be undone in one go from the
 * panel, which keeps the document before the turn and puts it back.
 */

/*
 * The catalogue registers itself on import, and the editor is not the only
 * place these tools run. At the dashboard nothing else has imported it, and
 * without this line every part id is unknown and every call fails.
 */
import '@/parts/catalog'
import type { Doc } from '@/state/doc'
import { useDoc } from '@/state/doc'
import { useSim } from '@/state/sim'
import {
  allParts, getPart, searchParts, defaultParams, unitPrice, CATEGORY_META,
} from '@/parts/kernel/registry'
import { buildPart } from '@/parts/kernel/build'
import { electricalNets } from './measure'
import { buildNets } from '@/pcb/nets'
import { flatten } from '@/pcb/copper'
import { checkBoard, errorsIn, warningsIn } from '@/pcb/drc'
import { arrange } from '@/pcb/arrange'
import { agentOf } from './agents'
import type { EditorMode } from '@/state/doc'
import type { ParamValue, PartDef, Vec3 } from '@/parts/kernel/types'
import type { ToolSpec } from './protocol'

/* ------------------------------------------------------------------ */
/* Reading the catalogue                                               */
/* ------------------------------------------------------------------ */

interface ParamSummary {
  key: string
  type: string
  default: ParamValue
  unit?: string
  options?: string[]
  min?: number
  max?: number
}

const paramsOf = (def: PartDef): ParamSummary[] =>
  def.params.map((p) => ({
    key: p.key,
    type: p.type,
    default: p.default,
    ...('unit' in p && p.unit ? { unit: p.unit } : {}),
    ...(p.type === 'enum' ? { options: p.options.map((o) => o.value) } : {}),
    ...('min' in p && typeof p.min === 'number' ? { min: p.min } : {}),
    ...('max' in p && typeof p.max === 'number' ? { max: p.max } : {}),
  }))

/**
 * A part's terminals, built the way the editor builds them.
 *
 * `def.ports` is the declaration; `buildPart` is what the viewport and the
 * solver actually use, and for the parts whose terminals come off their
 * geometry — a header's pins, a board's holes — the two are not the same
 * list. Asking the same source the rest of the app asks means a terminal
 * Drafter is told about is a terminal that exists.
 */
const portsOf = (defId: string, params?: Record<string, ParamValue>) => {
  const def = getPart(defId)
  if (!def) return []
  const built = buildPart(def, { ...defaultParams(def), ...(params ?? {}) })
  return built.ports.map((p) => ({
    id: p.id,
    label: p.label,
    kind: p.kind,
    ...(p.role ? { role: p.role } : {}),
  }))
}

const brief = (def: PartDef) => ({
  partId: def.id,
  name: def.name,
  category: def.category,
  what: def.blurb,
  params: paramsOf(def),
})

/* ------------------------------------------------------------------ */
/* Placing things                                                      */
/* ------------------------------------------------------------------ */

/**
 * Somewhere free to put a part that was not given a position.
 *
 * Parts dropped at the origin land inside each other, and a model that is
 * mid-way through a circuit is not thinking about millimetres. A lane 40
 * mm apart is wide enough for anything in the catalogue that is not a
 * desk, and the result is a row you can see all of — which is what you
 * want to look at before you start dragging it into a layout.
 */
function freeSpot(doc: Doc): Vec3 {
  const n = doc.order.length
  const col = n % 6
  const row = Math.floor(n / 6)
  return [(col - 2.5) * 40, 0, (row - 1) * 40]
}

const asVec3 = (v: unknown): Vec3 | null => {
  if (!Array.isArray(v) || v.length !== 3) return null
  const out = v.map((n) => (typeof n === 'number' && Number.isFinite(n) ? n : NaN))
  return out.some(Number.isNaN) ? null : (out as Vec3)
}

/** `"inst:port"`, which is one argument instead of a nested object. */
function parseRef(ref: unknown): { instanceId: string; portId: string } | null {
  if (typeof ref !== 'string') return null
  const cut = ref.lastIndexOf(':')
  if (cut < 1 || cut === ref.length - 1) return null
  return { instanceId: ref.slice(0, cut), portId: ref.slice(cut + 1) }
}

/* ------------------------------------------------------------------ */
/* The tools                                                           */
/* ------------------------------------------------------------------ */

type Args = Record<string, unknown>

export interface Tool {
  spec: ToolSpec
  /** Runs against the live store. Returns anything JSON can carry. */
  run: (args: Args) => unknown | Promise<unknown>
  /** One line for the transcript, in the editor's own register. */
  line: (args: Args, result: unknown) => string
}

const fn = (
  name: string,
  description: string,
  properties: Record<string, unknown>,
  required: string[] = [],
): ToolSpec => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required } },
})

const str = (description: string) => ({ type: 'string', description })
const num = (description: string) => ({ type: 'number', description })
const vec = (description: string) => ({
  type: 'array',
  description,
  items: { type: 'number' },
  minItems: 3,
  maxItems: 3,
})

const name = (id: string): string => useDoc.getState().doc.instances[id]?.name ?? id

export const TOOLS: Record<string, Tool> = {
  /* ---------------------------------------------------------------- */
  search_parts: {
    spec: fn(
      'search_parts',
      'Search the parts catalogue. Returns part ids with their parameters. ' +
        'Every part id used anywhere else must come from here — ids cannot be guessed. ' +
        'Searches names, tags, part numbers, packages and values, so "10k", "2020", ' +
        '"555" and "latching switch" all work.',
      { query: str('What to look for.'), limit: num('How many to return. Default 8.') },
      ['query'],
    ),
    run: ({ query, limit }) => {
      const q = String(query ?? '').trim()
      if (!q) return { error: 'query is empty' }
      const n = Math.min(Math.max(Number(limit) || 8, 1), 24)
      const hits = searchParts(q).slice(0, n)
      return {
        found: hits.length,
        parts: hits.map(brief),
      }
    },
    line: ({ query }, r) => {
      const found = (r as { found?: number }).found ?? 0
      return `search "${String(query)}" · ${found} hit${found === 1 ? '' : 's'}`
    },
  },

  /* ---------------------------------------------------------------- */
  part_detail: {
    spec: fn(
      'part_detail',
      'The parameters and terminals of one catalogue part, before placing it. ' +
        'Terminal ids are what connect() joins.',
      {
        partId: str('An id from search_parts.'),
        params: { type: 'object', description: 'Parameters to resolve terminals for.' },
      },
      ['partId'],
    ),
    run: ({ partId, params }) => {
      const def = getPart(String(partId))
      if (!def) return { error: `no part "${String(partId)}" — use search_parts` }
      return {
        ...brief(def),
        tags: def.tags,
        terminals: portsOf(def.id, params as Record<string, ParamValue>),
      }
    },
    line: ({ partId }) => `read ${String(partId)}`,
  },

  /* ---------------------------------------------------------------- */
  document_state: {
    spec: fn(
      'document_state',
      'What is on the bench now: every part with its terminals and position, ' +
        'and every wire. Read this before changing an existing build.',
      {},
    ),
    run: () => {
      const { doc } = useDoc.getState()
      return {
        parts: doc.order
          .map((id) => doc.instances[id])
          .filter(Boolean)
          .map((inst) => ({
            instanceId: inst.id,
            name: inst.name,
            partId: inst.defId,
            params: inst.params,
            pos: inst.pos,
            rot: inst.rot,
            terminals: portsOf(inst.defId, inst.params).map((p) => `${inst.id}:${p.id}`),
          })),
        wires: Object.values(doc.connections).map((c) => ({
          wireId: c.id,
          kind: c.kind,
          from: `${c.a.instanceId}:${c.a.portId}`,
          to: `${c.b.instanceId}:${c.b.portId}`,
          ...(c.color ? { color: c.color } : {}),
        })),
      }
    },
    line: (_a, r) => {
      const d = r as { parts?: unknown[]; wires?: unknown[] }
      return `read document · ${d.parts?.length ?? 0} parts, ${d.wires?.length ?? 0} wires`
    },
  },

  /* ---------------------------------------------------------------- */
  add_part: {
    spec: fn(
      'add_part',
      'Place a catalogue part on the bench. Returns its instance id and its ' +
        'terminals, ready for connect(). Position is optional — parts are laid ' +
        'out in a row when it is left out.',
      {
        partId: str('An id from search_parts.'),
        params: { type: 'object', description: 'Parameter values, e.g. {"r": 220}.' },
        label: str('A name for this part, e.g. "R1". Optional.'),
        pos: vec('Position in mm, [x, y, z], y up. Optional.'),
        rot: vec('Rotation in degrees, [x, y, z]. Optional.'),
      },
      ['partId'],
    ),
    run: ({ partId, params, label, pos, rot }) => {
      const id = String(partId)
      const def = getPart(id)
      if (!def) {
        const near = searchParts(id).slice(0, 5).map((p) => p.id)
        return {
          error: `no part "${id}"`,
          ...(near.length ? { try: near } : { hint: 'use search_parts first' }),
        }
      }
      const d = useDoc.getState()
      const at = asVec3(pos) ?? freeSpot(d.doc)
      const instanceId = d.addPart(id, at, params as Record<string, ParamValue> | undefined)
      if (!instanceId) return { error: `${id} could not be placed` }
      if (typeof label === 'string' && label.trim()) {
        useDoc.getState().renameInstance(instanceId, label.trim().slice(0, 40))
      }
      const turn = asVec3(rot)
      if (turn) useDoc.getState().rotateInstance(instanceId, turn, true)
      const inst = useDoc.getState().doc.instances[instanceId]
      return {
        instanceId,
        name: inst?.name ?? instanceId,
        partId: id,
        params: inst?.params ?? {},
        pos: at,
        terminals: portsOf(id, inst?.params).map((p) => ({
          ref: `${instanceId}:${p.id}`,
          label: p.label,
          kind: p.kind,
        })),
      }
    },
    line: ({ partId }, r) => {
      const out = r as { error?: string; name?: string }
      return out.error ? `add ${String(partId)} · ${out.error}` : `+ ${out.name}`
    },
  },

  /* ---------------------------------------------------------------- */
  set_param: {
    spec: fn(
      'set_param',
      'Change one parameter of a placed part — a resistance, a voltage, a ' +
        'colour, a package. Keys and types come from search_parts or part_detail.',
      {
        instanceId: str('The part to change.'),
        key: str('Parameter key.'),
        value: {
          description: 'The new value. Number, string or boolean, matching the parameter.',
        },
      },
      ['instanceId', 'key', 'value'],
    ),
    run: ({ instanceId, key, value }) => {
      const id = String(instanceId)
      const d = useDoc.getState()
      const inst = d.doc.instances[id]
      if (!inst) return { error: `no part "${id}" on the bench` }
      const def = getPart(inst.defId)
      const spec = def?.params.find((p) => p.key === String(key))
      if (!spec) {
        return {
          error: `${inst.name} has no parameter "${String(key)}"`,
          has: def?.params.map((p) => p.key) ?? [],
        }
      }
      const v = value
      if (typeof v !== 'number' && typeof v !== 'string' && typeof v !== 'boolean') {
        return { error: 'value must be a number, string or boolean' }
      }
      d.setParam(id, String(key), v)
      return { ok: true, instanceId: id, key: String(key), value: v }
    },
    line: ({ instanceId, key, value }, r) =>
      (r as { error?: string }).error
        ? `set ${String(key)} · ${(r as { error: string }).error}`
        : `${name(String(instanceId))} · ${String(key)} = ${String(value)}`,
  },

  /* ---------------------------------------------------------------- */
  connect: {
    spec: fn(
      'connect',
      'Run a wire between two terminals. Each end is "instanceId:terminalId", ' +
        'as returned by add_part or document_state.',
      {
        from: str('First terminal, e.g. "r1:a".'),
        to: str('Second terminal.'),
        color: str('Wire colour as hex, e.g. "#d33" for a live, "#222" for a ground. Optional.'),
      },
      ['from', 'to'],
    ),
    run: ({ from, to, color }) => {
      const a = parseRef(from)
      const b = parseRef(to)
      if (!a || !b) return { error: 'both ends must be "instanceId:terminalId"' }
      const d = useDoc.getState()
      for (const ref of [a, b]) {
        const inst = d.doc.instances[ref.instanceId]
        if (!inst) return { error: `no part "${ref.instanceId}" on the bench` }
        const has = portsOf(inst.defId, inst.params).some((p) => p.id === ref.portId)
        if (!has) {
          return {
            error: `${inst.name} has no terminal "${ref.portId}"`,
            has: portsOf(inst.defId, inst.params).map((p) => `${ref.instanceId}:${p.id}`),
          }
        }
      }
      const opts = typeof color === 'string' && /^#[0-9a-f]{3,8}$/i.test(color) ? { color } : undefined
      const wireId = d.connect(a, b, opts)
      if (!wireId) {
        return {
          error: 'those two terminals could not be joined — they may already be wired together',
        }
      }
      return { wireId, from: `${a.instanceId}:${a.portId}`, to: `${b.instanceId}:${b.portId}` }
    },
    line: ({ from, to }, r) => {
      const out = r as { error?: string }
      const a = parseRef(from)
      const b = parseRef(to)
      const where = `${a ? name(a.instanceId) : String(from)}:${a?.portId ?? ''} → ${
        b ? name(b.instanceId) : String(to)
      }:${b?.portId ?? ''}`
      return out.error ? `wire ${where} · ${out.error}` : `wire ${where}`
    },
  },

  /* ---------------------------------------------------------------- */
  move_part: {
    spec: fn(
      'move_part',
      'Move or turn a placed part. Millimetres, y up; rotation in degrees.',
      {
        instanceId: str('The part to move.'),
        pos: vec('New position, [x, y, z] in mm.'),
        rot: vec('New rotation, [x, y, z] in degrees. Optional.'),
      },
      ['instanceId'],
    ),
    run: ({ instanceId, pos, rot }) => {
      const id = String(instanceId)
      const d = useDoc.getState()
      if (!d.doc.instances[id]) return { error: `no part "${id}" on the bench` }
      const p = asVec3(pos)
      const r = asVec3(rot)
      if (!p && !r) return { error: 'give pos or rot as three numbers' }
      if (p) d.moveInstance(id, p, true)
      if (r) useDoc.getState().rotateInstance(id, r, true)
      return { ok: true, instanceId: id, pos: p ?? d.doc.instances[id]?.pos, rot: r }
    },
    line: ({ instanceId }, r) =>
      (r as { error?: string }).error
        ? `move · ${(r as { error: string }).error}`
        : `move ${name(String(instanceId))}`,
  },

  /* ---------------------------------------------------------------- */
  remove_parts: {
    spec: fn(
      'remove_parts',
      'Delete placed parts, and the wires that ran to them.',
      {
        instanceIds: { type: 'array', items: { type: 'string' }, description: 'Parts to delete.' },
      },
      ['instanceIds'],
    ),
    run: ({ instanceIds }) => {
      const ids = Array.isArray(instanceIds) ? instanceIds.map(String) : []
      const d = useDoc.getState()
      const live = ids.filter((id) => d.doc.instances[id])
      if (!live.length) return { error: 'none of those parts are on the bench' }
      d.removeInstances(live)
      return { removed: live }
    },
    line: (_a, r) => {
      const out = r as { error?: string; removed?: string[] }
      return out.error ? `remove · ${out.error}` : `− ${out.removed?.length ?? 0} parts`
    },
  },

  /* ---------------------------------------------------------------- */
  disconnect: {
    spec: fn(
      'disconnect',
      'Remove wires by id. Wire ids come from document_state.',
      { wireIds: { type: 'array', items: { type: 'string' }, description: 'Wires to remove.' } },
      ['wireIds'],
    ),
    run: ({ wireIds }) => {
      const ids = Array.isArray(wireIds) ? wireIds.map(String) : []
      const d = useDoc.getState()
      const live = ids.filter((id) => d.doc.connections[id])
      if (!live.length) return { error: 'none of those wires exist' }
      d.disconnect(live)
      return { removed: live }
    },
    line: (_a, r) => {
      const out = r as { error?: string; removed?: string[] }
      return out.error ? `unwire · ${out.error}` : `− ${out.removed?.length ?? 0} wires`
    },
  },

  /* ---------------------------------------------------------------- */
  netlist: {
    spec: fn(
      'netlist',
      'The schematic reading of the build: every net, the terminals on it, and ' +
        'what the solver thinks is wrong with it. This is how a 3D layout is ' +
        'converted to a circuit — read it to check wiring, or to describe the ' +
        'build as a schematic.',
      {},
    ),
    run: () => {
      const { doc } = useDoc.getState()
      const nl = electricalNets(doc)
      const label = (key: string) => {
        const instanceId = key.slice(0, key.lastIndexOf(':'))
        const inst = doc.instances[instanceId]
        return `${inst?.name ?? instanceId}:${key.slice(key.lastIndexOf(':') + 1)}`
      }
      /* Only nets that join something. A lone terminal is not a net, and
         a breadboard has eight hundred of them. */
      let n = 0
      const nets = nl.nets
        .filter((net) => net.members.length >= 2)
        .map((net) => ({ net: net.ground ? 'GND' : `N${++n}`, terminals: net.members.slice(0, 24).map(label) }))
      return {
        nets,
        parts: doc.order.length,
        errors: nl.errors,
        warnings: nl.warnings,
      }
    },
    line: (_a, r) => {
      const out = r as { nets?: unknown[]; errors?: string[] }
      return `netlist · ${out.nets?.length ?? 0} nets, ${out.errors?.length ?? 0} errors`
    },
  },

  /* ---------------------------------------------------------------- */
  run_simulation: {
    spec: fn(
      'run_simulation',
      'Energise the build for a moment and report what the solver found: node ' +
        'voltages, currents, and any part over its rating. Use it to check work ' +
        'rather than claiming a circuit is correct.',
      { seconds: num('Wall-clock seconds to run. 0.5 by default, 3 at most.') },
    ),
    run: async ({ seconds }) => {
      const doc = useDoc.getState().doc
      if (!doc.order.length) return { error: 'nothing on the bench to simulate' }
      const wait = Math.min(Math.max(Number(seconds) || 0.5, 0.1), 3) * 1000
      const sim = useSim.getState()
      const wasRunning = sim.running
      sim.setRunning(true)
      await new Promise((r) => setTimeout(r, wait))
      const s = useSim.getState()
      if (!wasRunning) s.setRunning(false)

      const volts = Object.entries(s.nodeV)
        .slice(0, 40)
        .map(([key, v]) => {
          const instanceId = key.slice(0, key.lastIndexOf(':'))
          const inst = useDoc.getState().doc.instances[instanceId]
          return `${inst?.name ?? instanceId}:${key.slice(key.lastIndexOf(':') + 1)} = ${v.toFixed(3)} V`
        })
      return {
        converged: s.converged,
        time: Number(s.time.toFixed(4)),
        terminals: volts,
        issues: s.issues.map((i) => ({ severity: i.severity, message: i.message })),
      }
    },
    line: (_a, r) => {
      const out = r as { error?: string; converged?: boolean; issues?: unknown[] }
      if (out.error) return `simulate · ${out.error}`
      const n = out.issues?.length ?? 0
      return `simulate · ${out.converged ? 'converged' : 'not converging'} · ${n} issue${n === 1 ? '' : 's'}`
    },
  },

  /* ---------------------------------------------------------------- */
  bill_of_materials: {
    spec: fn(
      'bill_of_materials',
      'What this build contains and what it costs: every part, how many, the unit ' +
        'price and the total. Prices are typical single-unit trade prices, not quotes.',
      {},
    ),
    run: () => {
      const { doc } = useDoc.getState()
      const rows = new Map<string, { partId: string; name: string; qty: number; each: number }>()
      let total = 0
      for (const id of doc.order) {
        const inst = doc.instances[id]
        const def = inst && getPart(inst.defId)
        if (!inst || !def) continue
        /* Grouped by part and configuration, because two 10k resistors are a
           line that says two, and a 10k and a 47k are two lines. */
        const key = `${inst.defId}|${Object.keys(inst.params).sort().map((k) => `${k}=${String(inst.params[k])}`).join(',')}`
        const each = unitPrice(def, inst.params)
        total += each
        const hit = rows.get(key)
        if (hit) hit.qty++
        else rows.set(key, { partId: inst.defId, name: inst.name || def.name, qty: 1, each })
      }
      return {
        lines: [...rows.values()].map((r) => ({ ...r, line: Number((r.each * r.qty).toFixed(2)) })),
        total: Number(total.toFixed(2)),
        currency: 'USD',
      }
    },
    line: (_a, r) => {
      const out = r as { lines?: unknown[]; total?: number }
      return `bill of materials \u00b7 ${out.lines?.length ?? 0} lines \u00b7 $${out.total?.toFixed(2) ?? '0'}`
    },
  },

  /* ---------------------------------------------------------------- */
  arrange_board: {
    spec: fn(
      'arrange_board',
      'Pack every part of the circuit onto the printed board and size the board to ' +
        'fit. Replaces the current placement.',
      {},
    ),
    run: () => {
      const d = useDoc.getState()
      if (!d.doc.order.length) return { error: 'nothing on the bench to arrange' }
      const pcb = d.ensurePcb()
      const a = arrange(useDoc.getState().doc, pcb)
      useDoc.getState().editPcb((b) => {
        b.placements = a.placements
        b.w = a.w
        b.h = a.h
      })
      return {
        placed: Object.keys(a.placements).length,
        dropped: a.dropped,
        board: { w: a.w, h: a.h, units: 'mm' },
      }
    },
    line: (_a, r) => {
      const out = r as { error?: string; placed?: number; board?: { w: number; h: number } }
      return out.error
        ? `arrange \u00b7 ${out.error}`
        : `arrange \u00b7 ${out.placed} parts on ${out.board?.w} \u00d7 ${out.board?.h} mm`
    },
  },

  /* ---------------------------------------------------------------- */
  check_board: {
    spec: fn(
      'check_board',
      'Run the design rule check on the printed board: unrouted nets, clearance, ' +
        'edge keep-out, track widths, overlapping parts.',
      {},
    ),
    run: () => {
      const { doc } = useDoc.getState()
      const pcb = doc.pcb
      if (!pcb) return { error: 'this build has no board yet \u2014 run arrange_board first' }
      const nets = buildNets(doc)
      const flat = flatten(doc, pcb, nets)
      const violations = checkBoard(pcb, flat, nets)
      return {
        errors: errorsIn(violations),
        warnings: warningsIn(violations),
        violations: violations.slice(0, 40).map((v) => ({
          severity: v.severity,
          title: v.title,
          detail: v.detail,
        })),
      }
    },
    line: (_a, r) => {
      const out = r as { error?: string; errors?: number; warnings?: number }
      return out.error
        ? `check board \u00b7 ${out.error}`
        : `check board \u00b7 ${out.errors} errors, ${out.warnings} warnings`
    },
  },

  /* ---------------------------------------------------------------- */
  read_sketch: {
    spec: fn(
      'read_sketch',
      'The program a board is running, and which program it is set to. Returns every ' +
        'programmable board in the build when no instance is named.',
      { instanceId: str('The board to read. Optional.') },
      [],
    ),
    run: ({ instanceId }) => {
      const { doc } = useDoc.getState()
      const boards = doc.order
        .map((id) => doc.instances[id])
        .filter((inst) => {
          if (!inst) return false
          if (instanceId && inst.id !== String(instanceId)) return false
          return Boolean(getPart(inst.defId)?.params.some((pr) => pr.type === 'code'))
        })
      if (!boards.length) {
        return { error: instanceId ? `${String(instanceId)} does not run a program` : 'no programmable board in this build' }
      }
      return {
        boards: boards.map((inst) => ({
          instanceId: inst.id,
          name: inst.name,
          partId: inst.defId,
          program: inst.params.program ?? inst.params.sketch ?? null,
          code: typeof inst.params.code === 'string' ? inst.params.code.slice(0, 8000) : '',
          pins: portsOf(inst.defId, inst.params).map((pt) => `${inst.id}:${pt.id} (${pt.label})`),
        })),
      }
    },
    line: (_args, r) => {
      const out = r as { error?: string; boards?: { name: string }[] }
      if (out.error) return `read program \u00b7 ${out.error}`
      return `read program \u00b7 ${out.boards?.map((b) => b.name).join(', ')}`
    },
  },

  /* ---------------------------------------------------------------- */
  set_sketch: {
    spec: fn(
      'set_sketch',
      'Write the program a board runs. Also switches the board off its stock program ' +
        'onto the custom one, which is what makes the code take effect.',
      {
        instanceId: str('The board to program.'),
        code: str('The whole program. It replaces what is there.'),
      },
      ['instanceId', 'code'],
    ),
    run: ({ instanceId, code }) => {
      const id = String(instanceId)
      const d = useDoc.getState()
      const inst = d.doc.instances[id]
      if (!inst) return { error: `no part "${id}" on the bench` }
      const def = getPart(inst.defId)
      const codeKey = def?.params.find((pr) => pr.type === 'code')?.key
      if (!codeKey) return { error: `${inst.name} does not run a program` }
      const src = String(code ?? '')
      if (!src.trim()) return { error: 'code is empty' }
      d.setParam(id, codeKey, src)
      /* The enum that decides whether the custom program is the one that
         runs. Without this the code is stored and the board keeps blinking
         whatever it shipped with, which looks like the tool failing. */
      const mode = def?.params.find((pr) => pr.type === 'enum' && pr.options.some((o) => o.value === 'custom'))
      if (mode) useDoc.getState().setParam(id, mode.key, 'custom')
      return { ok: true, instanceId: id, bytes: src.length, running: 'custom' }
    },
    line: ({ instanceId }, r) =>
      (r as { error?: string }).error
        ? `write program \u00b7 ${(r as { error: string }).error}`
        : `write program \u2192 ${name(String(instanceId))}`,
  },

  /* ---------------------------------------------------------------- */
  set_workspace: {
    spec: fn(
      'set_workspace',
      'Switch the editor to a workspace so the user is looking at the work: ' +
        'build (3D layout), wire (point to point), pcb (printed board), ' +
        'code (board program), sim (measurement).',
      {
        workspace: { type: 'string', enum: ['build', 'wire', 'pcb', 'code', 'sim'] },
      },
      ['workspace'],
    ),
    run: ({ workspace }) => {
      const modes: EditorMode[] = ['build', 'wire', 'pcb', 'code', 'sim']
      const m = String(workspace) as EditorMode
      if (!modes.includes(m)) return { error: `workspace must be one of ${modes.join(', ')}` }
      useDoc.getState().setMode(m)
      useDoc.getState().requestFrame('all')
      return { ok: true, workspace: m }
    },
    line: ({ workspace }) => `workspace → ${String(workspace)}`,
  },
}

export const TOOL_SPECS: ToolSpec[] = Object.values(TOOLS).map((t) => t.spec)

/**
 * The tools one agent is offered.
 *
 * Filtering here rather than asking the model to behave is the difference
 * between a role and a rule: Buyer is not told to avoid editing the build,
 * it is never shown a tool that could. A name in an agent's list that is
 * not a tool is dropped rather than thrown, so adding an agent cannot
 * break a conversation.
 */
export function specsFor(agentId: string): ToolSpec[] {
  const wanted = new Set(agentOf(agentId).tools)
  return Object.entries(TOOLS)
    .filter(([key]) => wanted.has(key))
    .map(([, t]) => t.spec)
}

/* ------------------------------------------------------------------ */
/* What the model is told it is working with                           */
/* ------------------------------------------------------------------ */

/**
 * The catalogue, as a few lines rather than two hundred and sixty-six.
 *
 * Built from the registry at call time. A list written by hand would be a
 * second catalogue to maintain, and the day somebody registers a part
 * family in a loop it would be wrong — which is the same reason the
 * landing page's index is generated.
 */
function catalogueSummary(): string {
  const parts = allParts()
  const byCat = new Map<string, number>()
  for (const p of parts) byCat.set(p.category, (byCat.get(p.category) ?? 0) + 1)
  const lines = [...byCat.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([cat, n]) => {
      const meta = CATEGORY_META[cat as keyof typeof CATEGORY_META]
      return `  ${meta?.label ?? cat} (${n})`
    })
  return `${parts.length} parts in ${byCat.size} categories:\n${lines.join('\n')}`
}

/**
 * The brief.
 *
 * Written as a specification rather than a personality. What it has to
 * establish is the shape of the document — parts with terminals, wires
 * between terminals, millimetres with y up — and the one discipline that
 * decides whether any of this works: search the catalogue, then use the
 * ids it gave back. The rest is the house voice, which for a tool means
 * stating what was done and what it measured, once, without selling it.
 */
export function systemPrompt(agentId = 'drafter'): string {
  const agent = agentOf(agentId)
  return [
    `You are ${agent.name}, a build assistant inside Draftrig — a browser editor for`,
    'physical builds: 3D layout, point-to-point wiring, a circuit solver and a PCB',
    'workspace. You work by calling tools against the document the user has open.',
    '',
    agent.brief,
    '',
    'The document',
    '  A part is an instance of a catalogue part, with parameters, a position in',
    '  millimetres ([x, y, z], y up, the floor at y = 0) and terminals.',
    '  A wire joins two terminals, each written "instanceId:terminalId".',
    '  A netlist is derived from the wires — that is what "schematic" means here.',
    '',
    catalogueSummary(),
    '',
    'How to work',
    '  Call search_parts before placing anything. Part ids cannot be guessed, and',
    '  an invented one is rejected.',
    '  Wire with the terminal refs that add_part returned.',
    '  When several calls do not depend on each other (placing the parts of a',
    '  build, running its wires), make them together in one turn.',
    '  Leave pos out unless the user asked for a layout; parts are laid out in a row.',
    '  Set values through parameters (set_param), not by choosing a different part.',
    '  Check your work: netlist for the wiring, run_simulation for the behaviour.',
    '  Where a circuit needs a supply and a ground, place them — a build with no',
    '  0 V reference does not solve.',
    '',
    'What to say',
    '  Technical, brief, and only about this build. State what you placed and what',
    '  the checks returned. No preamble, no restating the request, no offers to',
    '  help further. Values in engineering notation (4k7, 220R, 100n, 2M2).',
    '  If a request is outside the catalogue, say what is missing in one line.',
    '  Never claim a circuit works unless run_simulation said so.',
  ].join('\n')
}

/* ------------------------------------------------------------------ */
/* Running one call                                                    */
/* ------------------------------------------------------------------ */

export interface ToolOutcome {
  /** The transcript line for the panel. */
  line: string
  /** JSON for the model. */
  result: unknown
  ok: boolean
}

/**
 * Execute one tool call from the model.
 *
 * Nothing throws. A model that gets an exception back learns nothing and
 * stops; a model that gets `{error: "no part x — try these"}` reads it and
 * calls the right thing next, which is most of what makes the loop work at
 * all.
 */
export async function runTool(toolName: string, rawArgs: string): Promise<ToolOutcome> {
  const tool = TOOLS[toolName]
  if (!tool) {
    return {
      line: `${toolName} · no such tool`,
      result: { error: `no tool "${toolName}"`, tools: Object.keys(TOOLS) },
      ok: false,
    }
  }
  let args: Args = {}
  try {
    args = rawArgs ? (JSON.parse(rawArgs) as Args) : {}
  } catch {
    return {
      line: `${toolName} · arguments were not JSON`,
      result: { error: 'arguments must be a JSON object' },
      ok: false,
    }
  }
  try {
    const result = await tool.run(args)
    const ok = !(typeof result === 'object' && result !== null && 'error' in result)
    return { line: tool.line(args, result), result, ok }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'failed'
    return { line: `${toolName} · ${message}`, result: { error: message }, ok: false }
  }
}
