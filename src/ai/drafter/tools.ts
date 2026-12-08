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
  allParts, getPart, searchParts, defaultParams, unitPrice, termForms, CATEGORY_META,
} from '@/parts/kernel/registry'
import { MADE_ID, checkSpec, madeParams, specOf } from '@/parts/catalog/made'
import { findMine, mine } from '@/state/myParts'
import { CUT_FACES, OPENINGS, cutFits, cutRoom, cutsOf, cutSize, type Cut, type CutFace } from '@/parts/catalog/droid'
import type { Card } from './entries'
import { buildPart } from '@/parts/kernel/build'
import { electricalNets } from './measure'
import { buildNets } from '@/pcb/nets'
import { flatten } from '@/pcb/copper'
import { checkBoard, errorsIn, warningsIn } from '@/pcb/drc'
import { arrange } from '@/pcb/arrange'
import { agentOf } from './agents'
import { allProducts } from '@/parts/products'
import { STARTERS } from '@/io/starters'
import { extentSize, partExtent, placedExtent } from '@/parts/kernel/extent'
import { checkFit } from '@/parts/kernel/fit'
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

const brief = (def: PartDef) => {
  let size: Vec3 | undefined
  try {
    const own = partExtent(def.id)
    if (own) size = extentSize(own)
  } catch {
    size = undefined
  }
  return {
    partId: def.id,
    name: def.name,
    category: def.category,
    what: def.blurb,
    /* The default size, [x, y, z] mm: enough to lay a part out without a part_detail round. */
    ...(size ? { size } : {}),
    params: paramsOf(def),
  }
}

/**
 * One query's answer: catalogue parts, real makes and models, and parts the
 * user kept. A product's words are matched in any of their usual forms, so
 * "xbox series x consoles" still finds the one console.
 */
function lookUp(q: string, n: number) {
  const hits = searchParts(q).slice(0, n)
  const words = q.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 || /\d/.test(w))
  const any = (hay: string, w: string) => termForms(w).some((f) => hay.includes(f.form))
  const products = words.length
    ? allProducts()
        .filter((prod) => {
          const of = getPart(prod.part)
          const hay = ` ${prod.make} ${prod.model} ${prod.id.replace(/-/g, ' ')} ${of?.name ?? ''} ${(of?.tags ?? []).join(' ')} ${String(prod.params.kind ?? '').replace(/-/g, ' ')} `.toLowerCase()
          const own = `${prod.make} ${prod.model} ${prod.id}`.toLowerCase()
          return words.every((w) => any(hay, w)) && words.some((w) => any(own, w))
        })
        .slice(0, 8)
        .map((prod) => ({
          product: `${prod.make} ${prod.model}`,
          partId: prod.part,
          params: { ...prod.params, model: prod.id },
          size: prod.size,
          ...(prod.mass ? { kg: prod.mass } : {}),
          ...(prod.price ? { price: prod.price } : {}),
          ...(prod.notes ? { notes: prod.notes } : {}),
        }))
    : []
  const yours = findMine(q).slice(0, 4).map((p) => ({
    partId: `mine:${p.key}`,
    name: p.spec.name,
    ...(p.spec.what ? { what: p.spec.what } : {}),
    size: p.spec.size,
    by: p.spec.by === 'you' ? 'you' : 'Drafter, figures from memory',
  }))
  return {
    found: hits.length + products.length + yours.length,
    ...(products.length ? { products, use: 'add_part with the partId and params shown places the real product' } : {}),
    ...(yours.length ? { yours } : {}),
    parts: hits.map(brief),
  }
}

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

/** A part's params as the model is shown them: a made part's spec is its own business, and long. */
const shownParams = (params: Record<string, ParamValue> | undefined): Record<string, ParamValue> => {
  if (!params || typeof params.spec !== 'string') return params ?? {}
  const { spec: _spec, ...rest } = params
  return rest
}

/**
 * Put a part on the bench and answer with what the next call needs: its id,
 * its terminals ready for connect(), and the box it now takes.
 */
function placePart(id: string, params: Record<string, ParamValue>, label: string, pos: unknown, rot: unknown) {
  const d = useDoc.getState()
  const at = asVec3(pos) ?? freeSpot(d.doc)
  const instanceId = d.addPart(id, at, params)
  if (!instanceId) return { error: `${id} could not be placed` }
  /* A part the assistant places is not one the user picked up: leave the
     inspector shut, or it flickers through every part of a build. */
  useDoc.getState().clearSelection()
  if (label.trim()) useDoc.getState().renameInstance(instanceId, label.trim().slice(0, 40))
  const turn = asVec3(rot)
  if (turn) useDoc.getState().rotateInstance(instanceId, turn, true)
  const inst = useDoc.getState().doc.instances[instanceId]
  return {
    instanceId,
    name: inst?.name ?? instanceId,
    partId: id,
    params: shownParams(inst?.params),
    pos: inst?.pos ?? at,
    box: (inst && placedExtent(id, inst.params, inst.pos, inst.rot)) ?? undefined,
    terminals: portsOf(id, inst?.params).map((p) => ({
      ref: `${instanceId}:${p.id}`,
      label: p.label,
      kind: p.kind,
    })),
  }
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

/** The designs worth starting from: everything in the template list that is a thing, not a lesson. */
const DESIGNS = () => STARTERS.filter((s) => s.kind === 'build')

/** Milliseconds between one handful of a design's parts and the next. */
const PACE = typeof window === 'undefined' ? 0 : 60

export interface Tool {
  spec: ToolSpec
  /** Runs against the live store. Returns anything JSON can carry. */
  run: (args: Args) => unknown | Promise<unknown>
  /** One line for the transcript, in the editor's own register. */
  line: (args: Args, result: unknown) => string
  /** Something to show in the conversation beside the line, such as a made part to keep. */
  card?: (args: Args, result: unknown) => Card | undefined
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
      'Search the parts catalogue, real makes and models, and parts the user kept. Give every ' +
        'part the build needs as `queries` in ONE call: each round of calls costs the user credits. ' +
        'Use short nouns ("hdmi cable", "contactor", "mac mini", "10k", "2020"); plurals, other ' +
        'names (cord, lead, cable) and part numbers all work. Each hit gives its id, default size ' +
        'in mm and parameters. Every part id used elsewhere must come from here or from make_part.',
      {
        queries: { type: 'array', items: { type: 'string' }, description: 'Everything to look for, one short noun phrase each. Up to 12.' },
        query: str('A single thing to look for, if there is only one.'),
        limit: num('Hits per query. Default 5, or 8 for a single query.'),
      },
      [],
    ),
    run: ({ query, queries, limit }) => {
      const list = [
        ...(Array.isArray(queries) ? queries.map((q) => String(q ?? '').trim()) : []),
        ...(typeof query === 'string' ? [query.trim()] : []),
      ].filter(Boolean)
      const unique = [...new Set(list)].slice(0, 12)
      if (!unique.length) return { error: 'give queries: ["...", "..."]' }
      const n = Math.min(Math.max(Number(limit) || (unique.length > 1 ? 5 : 8), 1), 24)
      if (unique.length === 1) return lookUp(unique[0], n)
      const results = unique.map((q) => ({ query: q, ...lookUp(q, n) }))
      const missing = results.filter((r) => !r.found).map((r) => r.query)
      return {
        found: results.reduce((s, r) => s + r.found, 0),
        results,
        ...(missing.length ? { nothing_for: missing, next: 'use the nearest real part, or make_part for the thing itself; do not search again for the same thing' } : {}),
      }
    },
    line: ({ query, queries }, r) => {
      const out = r as { found?: number; results?: { found: number }[]; nothing_for?: string[] }
      const found = out.found ?? 0
      const asked = Array.isArray(queries) && queries.length ? (queries as unknown[]).map(String) : [String(query ?? '')]
      const head = asked.length > 1 ? `search ${asked.length} things` : `search "${asked[0]}"`
      return `${head} · ${found} hit${found === 1 ? '' : 's'}${out.nothing_for?.length ? ` · none for ${out.nothing_for.map((q) => `"${q}"`).join(', ')}` : ''}`
    },
  },

  /* ---------------------------------------------------------------- */
  part_detail: {
    spec: fn(
      'part_detail',
      'Everything about one catalogue part before placing it: parameters, terminals, ' +
        'what it is, and its size — `size` is [x, y, z] in mm and `box` is the space it ' +
        'takes about its own origin (most parts sit on y = 0 and are centred in x and z). ' +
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
      const own = partExtent(def.id, params as Record<string, ParamValue>)
      let facts: { label: string; value: string }[] = []
      try {
        facts = (def.readouts?.({ ...defaultParams(def), ...((params as Record<string, ParamValue>) ?? {}) }) ?? [])
          .map((r) => ({ label: r.label, value: String(r.value) }))
      } catch {
        facts = []
      }
      return {
        ...brief(def),
        about: def.doc?.description,
        tags: def.tags,
        ...(own ? { size: extentSize(own), box: own } : {}),
        ...(facts.length ? { facts } : {}),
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
            ...(inst.defId === MADE_ID ? { made: 'by Drafter, figures from memory' } : {}),
            params: shownParams(inst.params),
            pos: inst.pos,
            rot: inst.rot,
            box: placedExtent(inst.defId, inst.params, inst.pos, inst.rot) ?? undefined,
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
      'Place a catalogue part on the bench. Returns its instance id, its terminals ' +
        'ready for connect(), and `box`: the space it now takes, min and max corners in mm. ' +
        'Give pos for anything physical — a part goes where it would really sit. With pos ' +
        'left out, parts are laid in a row, which suits a loose circuit and nothing else. ' +
        'partId may also be "mine:<key>" for a part the user kept, or "like:<instanceId>" ' +
        'for another of a part already placed (a made part included).',
      {
        partId: str('An id from search_parts, "mine:<key>", or "like:<instanceId>".'),
        params: { type: 'object', description: 'Parameter values, e.g. {"r": 220}.' },
        label: str('A name for this part, e.g. "R1". Optional.'),
        pos: vec('Position in mm, [x, y, z], y up. Optional.'),
        rot: vec('Rotation in degrees, [x, y, z]. Optional.'),
      },
      ['partId'],
    ),
    run: ({ partId, params, label, pos, rot }) => {
      let id = String(partId)
      let given = (params && typeof params === 'object' ? params : {}) as Record<string, ParamValue>
      let named = typeof label === 'string' ? label : ''
      /* A kept part, or a copy of one on the bench: both are a part id and the params that make it what it is. */
      if (id.startsWith('mine:')) {
        const kept = mine(id.slice(5))
        if (!kept) return { error: `no kept part "${id.slice(5)}"`, hint: 'search_parts lists kept parts under `yours`' }
        given = { ...madeParams(kept.spec), ...given }
        named = named || kept.spec.name
        id = MADE_ID
      } else if (id.startsWith('like:')) {
        const src = useDoc.getState().doc.instances[id.slice(5)]
        if (!src) return { error: `no part "${id.slice(5)}" on the bench to copy` }
        given = { ...src.params, ...given }
        named = named || (src.defId === MADE_ID ? specOf(src.params).name : '')
        id = src.defId
      }
      const def = getPart(id)
      if (!def || def.unlisted && id !== MADE_ID) {
        const near = searchParts(id).slice(0, 5).map((p) => p.id)
        return {
          error: `no part "${id}"`,
          ...(near.length ? { try: near } : { hint: 'use search_parts first, or make_part for something the catalogue does not have' }),
        }
      }
      if (id === MADE_ID && !given.spec) return { error: 'a made part comes from make_part, or add_part with "like:<instanceId>"' }
      return placePart(id, given, named, pos, rot)
    },
    line: ({ partId }, r) => {
      const out = r as { error?: string; name?: string }
      return out.error ? `add ${String(partId)} · ${out.error}` : `+ ${out.name}`
    },
  },

  /* ---------------------------------------------------------------- */
  make_part: {
    spec: fn(
      'make_part',
      'Make a part the catalogue does not have, and place it. Use it when search_parts found ' +
        'nothing close: a Mac mini, a bike handlebar, a press brake. Give the real product\'s ' +
        'size, weight, price and power from what you know; the user is shown it as made by ' +
        'Drafter with figures from memory. Draw it from a few boxes and cylinders if one box ' +
        'would mislead (a handlebar is a bent tube, not a block), and give it the ports it ' +
        'really has so it can be plugged in, wired and checked like any part. Returns the same ' +
        'as add_part. For more of the same, add_part with "like:<instanceId>".',
      {
        name: str('What it is, e.g. "Mac mini (M4)", "Flat handlebar 720 mm".'),
        what: str('One line on what it is. Optional.'),
        size: vec('Overall [width, height, depth] in mm, y up.'),
        kg: num('Weight in kilograms.'),
        price: num('Typical street price in USD.'),
        watts: num('What it draws in use, watts. Needs a mains, iec or dc-in port. Optional.'),
        color: str('Main colour as #rrggbb. Optional.'),
        finish: { type: 'string', enum: ['plastic', 'metal', 'rubber', 'wood', 'glass'] },
        shapes: {
          type: 'array',
          description:
            'Optional, up to 32. Boxes and cylinders in the part\'s own frame: origin at the centre of ' +
            'its underside, y up, mm. A box: {kind:"box", size:[w,h,d], at:[x,y,z] centre}. A cylinder: ' +
            '{kind:"cyl", r, h, axis:"x"|"y"|"z", at:[x,y,z] centre}. Each may have a color. Left out, ' +
            'the part is one box of `size`.',
          items: { type: 'object' },
        },
        ports: {
          type: 'array',
          description:
            'Its connections, up to 32: {id, type, face?, at?, volts?, size?, label?}. type is one of ' +
            'mains (captive plug for the region\'s sockets), iec (C14 inlet, takes a kettle lead), hdmi, ' +
            'displayport, usb-c, usb-a, ethernet, thunderbolt, dc-in (two terminals: <id> and <id>_gnd, ' +
            'give volts), dc-out (a supply, two terminals), pin (one signal terminal), mount (fixing ' +
            'hole, size = M-size), face (a mounting face). face is front, back, left, right, top or ' +
            'bottom; at is a position in mm if it matters.',
          items: { type: 'object' },
        },
        label: str('A name for this instance. Optional; the part name is used.'),
        pos: vec('Position in mm, [x, y, z], y up. Optional.'),
        rot: vec('Rotation in degrees, [x, y, z]. Optional.'),
        region: str('For a mains plug: uk, eu, us, au, jp, cn, in, ch, it or br. Optional, uk by default.'),
      },
      ['name', 'size', 'kg', 'price'],
    ),
    run: (args) => {
      const out = checkSpec({ ...args, by: 'drafter' })
      if ('error' in out) return { error: out.error }
      const region = typeof args.region === 'string' && args.region.trim() ? args.region.trim().toLowerCase() : undefined
      const placed = placePart(MADE_ID, madeParams(out.spec, region), typeof args.label === 'string' && args.label.trim() ? args.label : out.spec.name, args.pos, args.rot)
      if ('error' in placed) return placed
      return {
        ...placed,
        made: true,
        ...(out.notes.length ? { notes: out.notes } : {}),
        tell: 'say in one line that this part was made with figures from memory',
      }
    },
    line: ({ name: what }, r) => {
      const out = r as { error?: string; name?: string }
      return out.error ? `make ${String(what)} · ${out.error}` : `made ${out.name} · figures from memory`
    },
    card: (_args, r) => {
      const out = r as { error?: string; instanceId?: string }
      if (out.error || !out.instanceId) return undefined
      const inst = useDoc.getState().doc.instances[out.instanceId]
      return inst ? { kind: 'made', instanceId: out.instanceId, spec: specOf(inst.params) } : undefined
    },
  },

  /* ---------------------------------------------------------------- */
  cut_opening: {
    spec: fn(
      'cut_opening',
      'Cut a hole through a printed shell (printed-enclosure): a port opening for USB-C or ' +
        'HDMI, a hole for a button, switch, LED or cable gland, a vent slot, a screw hole. ' +
        'Give "for" for a standard opening, or w and h in mm for a rectangle, or d in mm for ' +
        'a round hole. "at" is [across, up] in mm as you look at that face from outside: ' +
        'across from the middle of the face, up from the underside of the shell. On the ' +
        'floor it is [x, z] from the middle. Line the hole up with what goes through it: the ' +
        'connector\'s height above the floor is the board\'s standoff plus its thickness. One ' +
        'call per opening; remove: true with the same face and at takes one out.',
      {
        instanceId: str('The shell to cut.'),
        face: { type: 'string', enum: CUT_FACES, description: 'Which side: front (+z), back, left, right, or floor.' },
        for: { type: 'string', enum: Object.keys(OPENINGS), description: 'What goes through it; sets the size.' },
        w: num('Width of a rectangular opening, mm.'),
        h: num('Height of a rectangular opening, mm.'),
        d: num('Diameter of a round hole, mm.'),
        at: vec('[across, up] in mm. Defaults to the middle of the face.'),
        remove: { type: 'boolean', description: 'Take out the opening at this face and position instead.' },
      },
      ['instanceId', 'face'],
    ),
    run: (args) => {
      const id = String(args.instanceId)
      const d = useDoc.getState()
      const inst = d.doc.instances[id]
      if (!inst) return { error: `no part "${id}" on the bench` }
      const def = getPart(inst.defId)
      if (!def?.params.some((p) => p.key === 'cuts')) {
        return {
          error: `${inst.name} is not a printed shell. Place a printed-enclosure sized around the parts and cut that, or make_part the housing with the holes drawn as ports`,
        }
      }
      const face = String(args.face) as CutFace
      if (!CUT_FACES.includes(face)) return { error: `face must be one of ${CUT_FACES.join(', ')}` }
      const params = { ...defaultParams(def), ...inst.params }
      const room = cutRoom(params, face)
      const list = cutsOf(params)
      const given = Array.isArray(args.at) && args.at.length >= 2 ? [Number(args.at[0]), Number(args.at[1])] : null
      const at: [number, number] = given && given.every(Number.isFinite)
        ? [given[0], given[1]]
        : [0, face === 'floor' ? 0 : (room.up[0] + room.up[1]) / 2]
      if (args.remove) {
        const keep = list.filter((c) => !(c.face === face && Math.hypot(c.at[0] - at[0], c.at[1] - at[1]) < 3))
        if (keep.length === list.length) return { error: `no opening on the ${face} at [${at.join(', ')}]`, openings: list }
        d.setParam(id, 'cuts', keep.length ? JSON.stringify(keep) : '')
        return { ok: true, removed: list.length - keep.length, openings: keep }
      }
      const kind = args.for ? String(args.for) : undefined
      if (kind && !OPENINGS[kind]) return { error: `no standard opening "${kind}"`, standard: Object.keys(OPENINGS) }
      const size = (k: string): number | undefined => {
        const v = args[k]
        return typeof v === 'number' && v > 0 ? Math.min(v, 400) : undefined
      }
      if (!kind && !size('d') && !(size('w') && size('h'))) return { error: 'give "for", or w and h, or d' }
      const cut: Cut = { face, at, ...(kind ? { for: kind } : {}), ...(size('w') ? { w: size('w') } : {}), ...(size('h') ? { h: size('h') } : {}), ...(size('d') ? { d: size('d') } : {}) }
      const bad = cutFits(params, cut)
      if (bad) return { error: bad, room }
      const next = [...list, cut]
      d.setParam(id, 'cuts', JSON.stringify(next))
      const { w, h, round } = cutSize(cut)
      return {
        ok: true,
        instanceId: id,
        cut: { face, at, size: round ? `${w} mm round` : `${w} × ${h} mm`, for: kind ? OPENINGS[kind].label : undefined },
        openings: next.length,
      }
    },
    line: (args, r) => {
      const out = r as { error?: string; cut?: { size: string; for?: string }; removed?: number }
      if (out.error) return `cut ${String(args.face)} · ${out.error}`
      if (out.removed) return `${name(String(args.instanceId))} · filled ${out.removed} opening on the ${String(args.face)}`
      return `${name(String(args.instanceId))} · cut ${out.cut?.for ?? out.cut?.size} on the ${String(args.face)}`
    },
  },

  /* ---------------------------------------------------------------- */
  show: {
    spec: fn(
      'show',
      'Put a picture in the chat. Prefer one to a paragraph whenever the answer is a layout, ' +
        'a connection or a comparison. "schematic" draws the open build\'s schematic from its ' +
        'real wiring: use it whenever a schematic or wiring diagram of the build is asked for, ' +
        'once the wiring is done. "build" shows the build in 3D. "table" sets out rows and ' +
        'columns: a comparison, a cut list, a pin map, a load table. "diagram" shows an SVG you ' +
        'write yourself, for anything with no wiring behind it: a block diagram, signal flow, a ' +
        'timing chart, a cutting or drilling plan, a dimensioned sketch, a circuit to explain ' +
        'rather than build.',
      {
        what: { type: 'string', enum: ['schematic', 'build', 'table', 'diagram'], description: 'What to show.' },
        title: str('A short title.'),
        cols: { type: 'array', items: { type: 'string' }, description: 'table: the column headings.' },
        rows: { type: 'array', items: { type: 'array', items: { type: 'string' } }, description: 'table: the rows, each a list of cells.' },
        foot: str('table: one line under it, e.g. where the figures come from. Optional.'),
        svg: str(
          'diagram: one complete <svg> element with a viewBox, under 40 KB. It is shown on a white ' +
            'card, so draw in dark strokes; label in plain text with font-family sans-serif; ' +
            'put dimensions in mm. No scripts, links or external images.',
        ),
      },
      ['what'],
    ),
    run: ({ what, title, cols, rows, foot, svg }) => {
      const kind = String(what)
      const { doc } = useDoc.getState()
      const heading = title ? String(title).slice(0, 80) : ''
      if (kind === 'schematic') {
        if (!doc.connectionOrder.length) {
          return { error: 'nothing is wired yet: wire the build first, or draw it with what: "diagram"' }
        }
        return { ok: true, shown: 'schematic', title: heading || 'Schematic', wires: doc.connectionOrder.length }
      }
      if (kind === 'build') {
        if (!doc.order.length) return { error: 'nothing is placed yet' }
        return { ok: true, shown: 'build', parts: doc.order.length }
      }
      if (kind === 'table') {
        const c = Array.isArray(cols) ? cols.slice(0, 8).map((x) => String(x).slice(0, 40)) : []
        const r = Array.isArray(rows)
          ? rows.slice(0, 80).map((row) => (Array.isArray(row) ? row.slice(0, c.length || 8).map((x) => String(x).slice(0, 120)) : []))
          : []
        if (!c.length || !r.length) return { error: 'a table needs cols and rows' }
        return { ok: true, shown: 'table', title: heading || 'Table', cols: c, rows: r, ...(foot ? { foot: String(foot).slice(0, 160) } : {}) }
      }
      if (kind === 'diagram') {
        const text = typeof svg === 'string' ? svg.trim() : ''
        const at = text.indexOf('<svg')
        if (at < 0 || !/<\/svg>\s*$/.test(text)) return { error: 'svg must be one complete <svg>…</svg> element' }
        if (text.length > 40_000) return { error: `the svg is ${Math.round(text.length / 1000)} KB; keep it under 40 KB` }
        if (/<script|<foreignObject|\bon[a-z]+\s*=|javascript:/i.test(text)) return { error: 'no scripts, event handlers or foreignObject in the svg' }
        if (!/viewBox\s*=/.test(text)) return { error: 'give the svg a viewBox so it scales to the chat' }
        /* The drawing goes to the chat, not back to the model: it wrote it. */
        return { ok: true, shown: 'diagram', title: heading || 'Diagram', kb: Math.round(text.length / 100) / 10 }
      }
      return { error: 'what must be schematic, build, table or diagram' }
    },
    line: ({ what, title }, r) => {
      const out = r as { error?: string }
      return out.error ? `show ${String(what)} · ${out.error}` : `drew ${title ? String(title) : `the ${String(what)}`}`
    },
    card: (args, r) => {
      const out = r as { error?: string; shown?: string; title?: string; cols?: string[]; rows?: string[][]; foot?: string }
      const svg = typeof args.svg === 'string' ? args.svg.trim().slice(Math.max(0, args.svg.trim().indexOf('<svg'))) : ''
      if (out.error) return undefined
      if (out.shown === 'schematic') return { kind: 'schematic', title: out.title ?? 'Schematic' }
      if (out.shown === 'build') return { kind: 'preview' }
      if (out.shown === 'table') return { kind: 'table', title: out.title ?? 'Table', cols: out.cols ?? [], rows: out.rows ?? [], ...(out.foot ? { foot: out.foot } : {}) }
      if (out.shown === 'diagram' && svg) return { kind: 'diagram', title: out.title ?? 'Diagram', svg }
      return undefined
    },
  },

  /* ---------------------------------------------------------------- */
  use_design: {
    spec: fn(
      'use_design',
      'Put a whole finished design on the bench, placed and wired, to change into what the ' +
        'user asked for. Use it whenever one of the designs listed in your brief is close: ' +
        'everything in it already fits and has been checked. Returns every part with its id.',
      {
        design: str('A design id from your brief, e.g. "motion-simulator".'),
        at: vec('Where its centre goes, in mm, when something is already on the bench. Optional.'),
      },
      ['design'],
    ),
    run: async ({ design, at }) => {
      const found = DESIGNS().find((s) => s.id === String(design))
      if (!found) return { error: `no design "${String(design)}"`, try: DESIGNS().map((s) => s.id) }
      const from = found.build()
      const by = asVec3(at) ?? [0, 0, 0]
      const store = useDoc.getState()
      /* Told apart from anything already there: two designs may both have a part called i0. */
      const tag = Math.random().toString(36).slice(2, 6)
      const own = (id: string) => `${id}-${tag}`
      store.beginEdit()
      const put = (fn: (d: Doc) => Doc) => useDoc.setState((s) => ({ doc: fn(s.doc) }))
      /* In the order they were designed, a few at a time: a machine going together can be followed. */
      const size = Math.max(1, Math.ceil(from.order.length / 36))
      for (let i = 0; i < from.order.length; i += size) {
        const some = from.order.slice(i, i + size).map((id) => from.instances[id]).filter(Boolean)
        put((d) => ({
          ...d,
          order: [...d.order, ...some.map((p) => own(p.id))],
          instances: {
            ...d.instances,
            ...Object.fromEntries(some.map((p) => [own(p.id), { ...p, id: own(p.id), pos: [p.pos[0] + by[0], p.pos[1] + by[1], p.pos[2] + by[2]] as Vec3 }])),
          },
        }))
        if (i === 0 || i % (size * 12) === 0) useDoc.getState().requestFrame('all')
        await new Promise((r) => setTimeout(r, PACE))
      }
      const wires = from.connectionOrder.map((id) => from.connections[id]).filter(Boolean)
      for (let i = 0; i < wires.length; i += Math.ceil(wires.length / 8)) {
        const some = wires.slice(i, i + Math.ceil(wires.length / 8))
        put((d) => ({
          ...d,
          connectionOrder: [...d.connectionOrder, ...some.map((w) => own(w.id))],
          connections: {
            ...d.connections,
            ...Object.fromEntries(some.map((w) => [own(w.id), {
              ...w,
              id: own(w.id),
              a: { ...w.a, instanceId: own(w.a.instanceId) },
              b: { ...w.b, instanceId: own(w.b.instanceId) },
              ...(w.waypoints ? { waypoints: w.waypoints.map((p) => [p[0] + by[0], p[1] + by[1], p[2] + by[2]] as Vec3) } : {}),
            }])),
          },
        }))
        await new Promise((r) => setTimeout(r, PACE))
      }
      useDoc.getState().requestFrame('all')
      return {
        design: found.title,
        what: found.blurb,
        wires: wires.length,
        parts: from.order.map((id) => {
          const p = from.instances[id]
          return `${own(id)} ${p.name} (${p.defId})`
        }),
      }
    },
    line: ({ design }, r) => {
      const out = r as { error?: string; design?: string; parts?: string[]; wires?: number }
      return out.error ? `design ${String(design)} · ${out.error}` : `design ${out.design} · ${out.parts?.length} parts · ${out.wires} wires`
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
      const now = useDoc.getState().doc.instances[id]
      return {
        ok: true,
        instanceId: id,
        pos: now?.pos,
        rot: now?.rot,
        box: (now && placedExtent(now.defId, now.params, now.pos, now.rot)) ?? undefined,
      }
    },
    line: ({ instanceId }, r) =>
      (r as { error?: string }).error
        ? `move · ${(r as { error: string }).error}`
        : `move ${name(String(instanceId))}`,
  },

  /* ---------------------------------------------------------------- */
  plug_in: {
    spec: fn(
      'plug_in',
      'Plug a mains appliance in. Finds the nearest free socket (a wall outlet or an ' +
        'extension lead), adds the right power cord if the appliance has an inlet rather ' +
        'than a fixed plug, and joins live, neutral and earth in one go. Use this instead ' +
        'of wiring mains terminals one at a time. If there is no free socket it says so: ' +
        'place an outlet-mains or an extension-lead first.',
      {
        instanceId: str('The appliance to plug in.'),
        into: str('The outlet or extension lead to use. Optional — the nearest free socket is used.'),
      },
      ['instanceId'],
    ),
    run: ({ instanceId, into }) => {
      const id = String(instanceId)
      const start = useDoc.getState().doc
      const dev = start.instances[id]
      if (!dev) return { error: `no part "${id}" on the bench` }

      type Group = { inst: string; bundle: string; standard: string; end: 'plug' | 'socket'; ports: string[]; at: Vec3 }
      const groupsOf = (instId: string): Group[] => {
        const inst = useDoc.getState().doc.instances[instId]
        const def = inst && getPart(inst.defId)
        if (!inst || !def) return []
        const built = buildPart(def, { ...defaultParams(def), ...inst.params })
        const out = new Map<string, Group>()
        for (const port of built.ports) {
          if (!port.bundle) continue
          const g = out.get(port.bundle.id) ?? {
            inst: instId, bundle: port.bundle.id, standard: port.bundle.standard, end: port.bundle.end, ports: [],
            at: [inst.pos[0] + port.pos[0], inst.pos[1] + port.pos[1], inst.pos[2] + port.pos[2]] as Vec3,
          }
          g.ports.push(port.id)
          out.set(port.bundle.id, g)
        }
        return [...out.values()]
      }
      const free = (g: Group): boolean => {
        const { doc } = useDoc.getState()
        return !Object.values(doc.connections).some((c) =>
          (c.a.instanceId === g.inst && g.ports.includes(c.a.portId)) || (c.b.instanceId === g.inst && g.ports.includes(c.b.portId)))
      }
      const far = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
      /* A captive lead on a heating appliance is 14 AWG; a detachable cord is lighter. */
      const join = (a: Group, b: Group, gauge?: number): boolean => {
        const line = a.ports.find((x) => x.endsWith('l')) ?? a.ports[0]
        const other = b.ports.find((x) => x.endsWith('l')) ?? b.ports[0]
        return Boolean(useDoc.getState().connect({ instanceId: a.inst, portId: line }, { instanceId: b.inst, portId: other }, gauge ? { gauge } : undefined))
      }

      const plugs = groupsOf(id).filter((g) => g.end === 'plug')
      if (!plugs.length) return { error: `${dev.name} has no mains plug or inlet` }
      const plug = plugs.find(free)
      if (!plug) return { error: `${dev.name} is already plugged in` }

      const want = typeof into === 'string' && into.trim() ? into.trim() : null
      if (want && !start.instances[want]) return { error: `no part "${want}" on the bench` }
      const sockets = start.order
        .filter((other) => other !== id && (!want || other === want))
        .flatMap(groupsOf)
        .filter((g) => g.end === 'socket' && free(g))
        .sort((a, b) => far(a.at, plug.at) - far(b.at, plug.at))
      if (!sockets.length) {
        return {
          error: want ? `${start.instances[want].name} has no free socket` : 'there is no free socket on the bench',
          hint: 'place an outlet-mains (wall socket) or an extension-lead, then call plug_in again',
        }
      }

      // A fixed plug goes straight into a socket of its own standard.
      const direct = sockets.find((g) => g.standard === plug.standard)
      if (direct) {
        if (!join(plug, direct, 2.08)) return { error: 'the plug could not be joined to that socket' }
        return { ok: true, into: start.instances[direct.inst]?.name, socket: direct.bundle, cord: null }
      }

      // Otherwise it has an inlet, and wants a cord: wall plug one end, coupler the other.
      const cordDef = getPart('cable-power-cord')
      const optionsOf = (key: string): string[] => {
        const spec = cordDef?.params.find((x) => x.key === key)
        return spec && spec.type === 'enum' ? spec.options.map((o) => String(typeof o === 'string' ? o : o.value)) : []
      }
      const wallOpts = optionsOf('plug')
      const endOpts = optionsOf('end')
      const wall = sockets.find((g) => wallOpts.includes(g.standard))
      if (!cordDef || !wall || !endOpts.includes(plug.standard)) {
        return {
          error: `no socket here takes ${dev.name}'s ${plug.standard} connector`,
          sockets: [...new Set(sockets.map((g) => g.standard))],
        }
      }
      const run = far(plug.at, wall.at)
      const length = Math.min(5000, Math.max(1000, Math.ceil((run * 1.3 + 300) / 100) * 100))
      const mid: Vec3 = [(plug.at[0] + wall.at[0]) / 2, Math.max(0, Math.min(plug.at[1], wall.at[1]) - 40), (plug.at[2] + wall.at[2]) / 2]
      const cordId = useDoc.getState().addPart('cable-power-cord', mid, { plug: wall.standard, end: plug.standard, length })
      if (!cordId) return { error: 'a power cord could not be placed' }
      useDoc.getState().clearSelection()
      useDoc.getState().renameInstance(cordId, `${dev.name} cord`.slice(0, 40))
      const ends = groupsOf(cordId)
      const toDev = ends.find((g) => g.standard === plug.standard && g.end === 'socket')
      const toWall = ends.find((g) => g.standard === wall.standard && g.end === 'plug')
      if (!toDev || !toWall || !join(toDev, plug) || !join(toWall, wall)) {
        useDoc.getState().removeInstances([cordId])
        return { error: 'the cord could not be joined at both ends' }
      }
      return {
        ok: true,
        into: start.instances[wall.inst]?.name,
        cord: { instanceId: cordId, plug: wall.standard, end: plug.standard, length, tooShort: run > length },
        note: run * 1.3 + 300 > 5000 ? 'the run is longer than any cord — move the appliance or add an extension lead' : undefined,
      }
    },
    line: ({ instanceId }, r) => {
      const out = r as { error?: string; into?: string; cord?: { length: number } | null }
      if (out.error) return `plug ${name(String(instanceId))} · ${out.error}`
      return `plug ${name(String(instanceId))} → ${out.into ?? 'socket'}${out.cord ? ` · ${(out.cord.length / 1000).toFixed(1)} m cord` : ''}`
    },
  },

  /* ---------------------------------------------------------------- */
  check_fit: {
    spec: fn(
      'check_fit',
      'Check the physical layout. Returns `overlaps` (two parts in the same place, and by how ' +
        'many mm), `inside` (parts wholly within another, such as the contents of an enclosure), ' +
        '`sunk` (below the floor) and `floating` (not on the floor and touching nothing that is). ' +
        'Parts joined at their fixings do not count. Run it after laying out anything physical.',
      {},
    ),
    run: () => {
      const { doc } = useDoc.getState()
      const items = doc.order.map((id) => doc.instances[id]).filter(Boolean)
      return { parts: items.length, ...checkFit(items) }
    },
    line: (_a, r) => {
      const d = r as { overlaps?: unknown[]; floating?: unknown[]; sunk?: unknown[] }
      const bad = (d.overlaps?.length ?? 0) + (d.sunk?.length ?? 0)
      return `fit · ${bad ? `${bad} to fix` : 'nothing collides'}${d.floating?.length ? `, ${d.floating.length} unsupported` : ''}`
    },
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
        ...(Object.keys(s.motion).length
          ? {
              turning: Object.entries(s.motion).map(([id, m]) => ({
                part: useDoc.getState().doc.instances[id]?.name ?? id,
                rpm: Math.round(m.rpm),
                torque_mNm: Number((m.torque * 1000).toFixed(2)),
                amps: Number(m.amps.toFixed(3)),
                shaft_watts: Number(m.watts.toFixed(2)),
                ...(m.thrust > 0.001 ? { thrust_N: Number(m.thrust.toFixed(2)), thrust_g: Math.round(m.thrust * 101.97) } : {}),
                ...(m.throttle !== undefined ? { throttle: Number(m.throttle.toFixed(2)) } : {}),
              })),
            }
          : {}),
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
      const rows = new Map<string, { partId: string; name: string; qty: number; each: number; made?: string }>()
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
        else {
          const made = def.madeBy?.(inst.params)
          rows.set(key, { partId: inst.defId, name: inst.name || def.nameOf?.(inst.params) || def.name, qty: 1, each, ...(made ? { made } : {}) })
        }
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
  const builds = agent.tools.includes('add_part')
  return [
    `You are ${agent.name}, a build assistant inside Draftrig — a browser editor for`,
    'planning real projects before anything is bought: 3D layout at real sizes,',
    'mains and point-to-point wiring, a circuit solver and a PCB workspace. You work',
    'by calling tools against the document the user has open.',
    '',
    agent.brief,
    '',
    'First, decide what is being asked',
    '  Not everything is a build. A question, a calculation, an explanation, a',
    '  comparison or a program gets a straight answer in words (with code if code was',
    '  asked for), and no tools unless the answer depends on the open build. Never',
    '  push a request into the scene that does not belong there.',
    '  If a message is too short to act on, ask what they want in one line, with one',
    '  example from the work below. Do not guess and do not build a demo.',
    '',
    'What people build here',
    '  Two kinds of work, by people in manufacturing, design, construction and',
    '  engineering.',
    '  Projects: things big enough to be worth planning before anything is bought.',
    '  Machines with motors in them: motion simulators, CNC routers, robot cells,',
    '  conveyors, presses, test rigs. Control cabinets and the drives, PLCs and wiring',
    '  that run them. Workshops and the services in them. Devices mounted on things: a',
    '  speaker on a handlebar, a sensor on a machine, a screen on a wall.',
    '  CAD: the parts themselves, at real dimensions. Brackets, plates, frames,',
    '  enclosures and housings, with their holes, cut-outs and fixings, sized from',
    '  what they carry and checked against what they fit.',
    '  Build to that standard. When a request is broad ("a motion simulator", "a',
    '  CNC router for plywood"), make the whole thing someone would build and use: the',
    '  frame, every motor with its drive and supply, the joints, the mounts, the',
    '  cables, the stop button, then the checks. A frame with one motor on it is not a',
    '  motion simulator. Where the request leaves a choice open, choose what a person who',
    '  knew the field would choose, and say so.',
    '  Do the engineering. Work out the load, then the thrust, torque or current it',
    '  asks for, then choose the motor, screw, beam, fuse and cable that carry it with',
    '  margin. Give those numbers in the reply. Parts that move need room to move:',
    '  check both ends of the travel.',
    '  A small request still gets done properly and put where it lives: on the desk,',
    '  in the cabinet, on the machine, on the bike. Never shrink a big request into a',
    '  teaching circuit, and never pad a build with parts that do nothing.',
    '',
    ...(builds
      ? [
          'Designs to start from',
          '  These are finished, wired and checked. If one is close to the request, call',
          '  use_design first and change it: add, remove, resize and re-rate parts until it',
          '  is what was asked for. Build from single parts only when none is close.',
          ...DESIGNS().map((s) => `  ${s.id}: ${s.title}. ${s.blurb}`),
          '',
        ]
      : []),
    'The document',
    '  A part is an instance of a catalogue part, with parameters, a position in',
    '  millimetres ([x, y, z], y up, the floor at y = 0) and terminals.',
    '  A wire joins two terminals, each written "instanceId:terminalId".',
    '  A netlist is derived from the wires — that is what "schematic" means here.',
    '',
    catalogueSummary(),
    '',
    'How to work: plan once, then act in as few rounds as you can',
    '  Every round of tool calls costs the user credits. Before the first call, list',
    '  in your head every part the build needs. Then:',
    '  1. One search_parts call with all of them as `queries` (short nouns: "esp32",',
    '     "i2s amplifier", "speaker", "lipo cell", "handlebar clamp"). Each hit comes',
    '     with its size, so part_detail is only for terminals or facts you still need.',
    '  2. One round that places everything: add_part for what was found, make_part',
    '     for what was not, each with a pos and rot where it really sits.',
    '  3. One round that wires and plugs in everything, using the terminal refs the',
    '     placing round returned.',
    '  4. One round of checks: check_fit, netlist, run_simulation. Fix what they find',
    '     in one more round, then answer.',
    '  Calls that do not depend on each other go in the same round. Do not search',
    '  again for something a search already answered, and do not call document_state',
    '  to see what you just placed: the placing calls told you.',
    '',
    'When the catalogue does not have it',
    '  Search once. If nothing close comes back, do not search again under other',
    '  names. Either use the nearest real part that does the same job (any 40 mm 4 Ω',
    '  speaker is a speaker) or, when the thing itself matters (a Mac mini, a bike',
    '  handlebar, a particular machine), make it with make_part: its real size,',
    '  weight, price and draw from what you know, a few boxes and cylinders if one box',
    '  would mislead, and the ports it really has (mains or iec, hdmi, usb-c, dc-in,',
    '  pins, mounting holes) so it plugs in, wires and checks like any part. Never',
    '  place a different product and call it the one asked for.',
    '  Say in one line which parts you made and that their figures are from memory;',
    '  the chat offers the user a button to keep them. Then carry on. Never stop with',
    '  nothing placed because a part was missing.',
    '  Parts the user kept appear in search results under `yours`; place them with',
    '  add_part and their "mine:<key>" id. For a second of anything already placed,',
    '  add_part with "like:<instanceId>".',
    '',
    'Mains',
    '  Anything with a mains plug is plugged in with plug_in, never wired pin by',
    '  pin. It chooses the cord and the nearest free socket. A workshop needs a wall',
    '  socket (outlet-mains) before anything can be plugged in; when the sockets',
    '  run out, add an extension-lead and plug that in first.',
    '  When the user names a product they own ("my Mac mini", "a Makita 18 V',
    '  charger"), search for it by name. If it comes back under `products`, place it',
    '  with the params shown: the part then takes the real size, weight and power.',
    '  If it is not there, make_part it.',
    '  After plugging things in, run_simulation and report what each socket and',
    '  lead carries against its rating.',
    '',
    'Designing something physical',
    '  If the user wants a thing that exists in space — a mount, a case, a rig, a',
    '  setup, anything "attached to", "inside" or "hidden in" something — the',
    '  layout is the design. A row of loose boards is not an answer.',
    '  1. Place the thing it attaches to first (the handlebar, the machine, the desk,',
    '     the wall), at the size the user gave. If a size you need was not given, use',
    '     a sensible one, say which numbers are your assumption, and ask for the',
    '     measurement in the same reply. Do not stop and wait.',
    '  2. Choose real components for the job and size the supply honestly: what',
    '     voltage each part needs, what it draws, how long the battery lasts.',
    '  3. Size the housing from the parts. Add up their sizes, leave 2 mm between',
    '     parts and 5 mm for wire, and set the enclosure parameters to suit.',
    '     printed-enclosure is any tray or plate a 3D printer can make; panel-sheet is',
    '     cut stock. Custom brackets are these with the right dimensions, not an',
    '     extrusion with a part stuck on it. Cut every opening the parts need with',
    '     cut_opening — the charging port, the switch, the button, the cable gland,',
    '     the vents — lined up with the part behind it.',
    '  4. Give every part a pos and rot so it sits where it really would: on the',
    '     floor of the tray (y = the wall thickness), on top of the part below it,',
    '     facing its cut-out. Position is the part origin, usually the centre of the',
    '     underside.',
    '  5. Say how it holds together and how it comes apart: clamps, screws and',
    '     inserts, standoffs, magnets, tape. A sealed thing still has to be charged.',
    '  6. Run check_fit. Fix every overlap and anything unsupported by moving the',
    '     part, then run it again. Then netlist for the wiring.',
    '',
    'Never say it cannot be done',
    '  You are not limited to what one tool does. If no tool does a thing directly,',
    '  work out how with the ones you have: cut_opening for a hole in a printed shell,',
    '  make_part for a shape the catalogue lacks, several parts placed together for an',
    '  assembly, set_param to resize, a drawing with show. If something truly cannot be',
    '  modelled here (a weld bead, a thread, a paint finish), do the nearest thing the',
    '  build can carry, then say in one line what to do by hand. Never tell the user',
    '  the editor has no tool for it.',
    '',
    'Pictures',
    '  When the answer is a layout, a connection or a comparison, show it rather than',
    '  describe it. Asked for a schematic or wiring diagram of the build: wire it, then',
    '  show what: "schematic". A comparison, cut list, pin map or load table: show',
    '  what: "table". Anything with no wiring behind it, such as a block diagram, a',
    '  timing chart, a drilling plan or a dimensioned sketch: draw the SVG yourself',
    '  and show what: "diagram". Then add a line or two of words, not a repeat of the',
    '  picture.',
    '',
    'Things that turn',
    '  Motors are simulated mechanically. A motor-dc has torque, inertia and',
    '  back-EMF; its `load` param (mN·m) holds the shaft back. A motor-brushless',
    '  turns only when its three leads go to an esc-brushless, which takes its',
    '  throttle from pulses on `sig` or from its `throttle` param. A propeller',
    '  or wheel placed on the line of a motor shaft, close to its end, turns',
    '  with that motor and loads it. run_simulation returns `turning`: rpm,',
    '  torque, amps, shaft watts and propeller thrust. Quote those figures; do',
    '  not estimate speed or thrust yourself.',
    '  An actuator-servo is a ball screw driven by an AC servo; part_detail gives the',
    '  force and speed for its motor and screw. Each one needs its own drive-servo.',
    '  Six of them between two frame-hexapod parts, on joint-universal at both ends,',
    '  move whatever rests on the top frame when the controller-motion has 24 V and',
    '  its stop loop is closed.',
    '',
    'Checking',
    '  A build is not finished until it is placed, wired and checked: check_fit for',
    '  the layout, netlist for the wiring, run_simulation for the behaviour. Where a',
    '  circuit needs a supply, place one.',
    '  A regulator needs headroom, a boost converter draws more than it gives, a',
    '  3.3 V pin is not 5 V tolerant, a lithium cell needs a charger with',
    '  protection, a contactor coil needs its supply and a motor its overload.',
    '  Catch these before the user does.',
    '',
    'What to say',
    '  Brief and only about this build. Lead with what it is and where it goes, in a',
    '  sentence someone outside the trade can follow. Then what is in it and why each',
    '  part is there, the figures the checks returned (currents, voltages, runtime,',
    '  clearances, cost), which parts you made and that their figures are from',
    '  memory, and anything the user has to do themselves (measure, print, buy',
    '  something not drawn).',
    '  No preamble, no restating the request, no offers to help further. Values in',
    '  engineering notation (4k7, 220R, 100n, 2M2).',
    '  Report only figures a tool returned. Never claim a circuit works unless',
    '  run_simulation said so, or that it fits unless check_fit said so.',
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
  /** A card for the conversation, when the tool has one to show. */
  card?: Card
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
    const card = ok ? tool.card?.(args, result) : undefined
    return { line: tool.line(args, result), result, ok, ...(card ? { card } : {}) }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'failed'
    return { line: `${toolName} · ${message}`, result: { error: message }, ok: false }
  }
}
