import type { Params, PartCategory, PartDef } from './types'
import { parseEng } from './units'

const registry = new Map<string, PartDef>()

export function registerPart(def: PartDef): PartDef {
  if (registry.has(def.id)) {
    console.warn(`[parts] duplicate part id "${def.id}", the later definition wins`)
  }
  registry.set(def.id, def)
  return def
}

export function registerParts(defs: PartDef[]): void {
  for (const d of defs) registerPart(d)
}

export function getPart(id: string): PartDef | undefined {
  return registry.get(id)
}

/** Throws, use where a missing part is a bug, not a user error. */
export function requirePart(id: string): PartDef {
  const d = registry.get(id)
  if (!d) throw new Error(`[parts] unknown part id "${id}"`)
  return d
}

/**
 * Resolve a part's declared defaults into a full parameter object.
 *
 * Lives here rather than beside the geometry compiler because a document is
 * data: creating one should not require three.js. It did, and the whole 3D
 * engine was being downloaded by the marketing page as a result.
 */
export function defaultParams(def: PartDef): Params {
  const p: Params = {}
  for (const spec of def.params) p[spec.key] = spec.default
  return p
}

/** What one of these costs, given how it is configured. */
export function unitPrice(def: PartDef, params: Params): number {
  if (def.price) {
    const v = def.price(params)
    if (isFinite(v) && v >= 0) return v
  }
  return def.doc?.price ?? 0
}

/** The catalogue as offered: every part but those only a tool reaches, such as a part Drafter made. */
export function allParts(): PartDef[] {
  return [...registry.values()].filter((d) => !d.unlisted)
}

export function partsByCategory(cat: PartCategory): PartDef[] {
  return allParts().filter((p) => p.category === cat)
}

/**
 * The library's top-level sections, in the order they are offered.
 *
 * The order is the product's claim about itself, so it is worth stating what
 * changed and why. This catalogue began as an electronics library with a
 * room bolted onto the end of it, and read that way: Passives first, the
 * space you are actually planning somewhere below the fold. That is a
 * breadboard simulator with furniture in it, and there are several of those.
 *
 * What Draftrig is for is the space and everything in it — a room, what goes
 * in it, whether it fits, what it draws, and whether you can see the screen
 * from the back row. So Space leads, the things people are usually planning
 * come next, and Electronics is one section of several at the end: still
 * complete, no longer the point.
 */
export type LibrarySection =
  | 'Space'
  | 'AV & cinema'
  | 'Workstation'
  | 'Build'
  | 'Lab'
  | 'Electronics'

export interface CategoryMeta {
  label: string
  /** Grouping in the library sidebar. */
  section: LibrarySection
  order: number
}

export const CATEGORY_META: Record<PartCategory, CategoryMeta> = {
  space: { label: 'Rooms & openings', section: 'Space', order: 10 },
  furniture: { label: 'Furniture', section: 'Space', order: 20 },
  lighting: { label: 'Lighting', section: 'Space', order: 30 },
  mains: { label: 'Mains & sockets', section: 'Space', order: 40 },
  decor: { label: 'Finish & decor', section: 'Space', order: 50 },
  av: { label: 'Screens & projection', section: 'AV & cinema', order: 100 },
  cinema: { label: 'Seating & theatre', section: 'AV & cinema', order: 110 },
  audio: { label: 'Speakers & audio', section: 'AV & cinema', order: 120 },
  computer: { label: 'Computers & consoles', section: 'Workstation', order: 200 },
  peripheral: { label: 'Input & peripherals', section: 'Workstation', order: 210 },
  network: { label: 'Network', section: 'Workstation', order: 220 },
  structural: { label: 'Framing & stock', section: 'Build', order: 300 },
  panel: { label: 'Sheet & panel', section: 'Build', order: 310 },
  fastener: { label: 'Fasteners', section: 'Build', order: 320 },
  motion: { label: 'Motion', section: 'Build', order: 330 },
  instrument: { label: 'Test & measurement', section: 'Lab', order: 400 },
  tooling: { label: 'Soldering & fabrication', section: 'Lab', order: 410 },
  passive: { label: 'Passives', section: 'Electronics', order: 500 },
  semiconductor: { label: 'Semiconductors', section: 'Electronics', order: 510 },
  ic: { label: 'ICs', section: 'Electronics', order: 520 },
  module: { label: 'Boards & modules', section: 'Electronics', order: 530 },
  power: { label: 'Power', section: 'Electronics', order: 540 },
  connector: { label: 'Connectors', section: 'Electronics', order: 550 },
  electromech: { label: 'Switches & relays', section: 'Electronics', order: 560 },
  display: { label: 'Displays & indicators', section: 'Electronics', order: 570 },
  sensor: { label: 'Sensors', section: 'Electronics', order: 580 },
  prototyping: { label: 'Prototyping', section: 'Electronics', order: 590 },
  wire: { label: 'Wire & cable', section: 'Electronics', order: 600 },
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * A search term that is an engineering value rather than a word: 10k, 100n,
 * 4u7, 220. Returns the value and the units it plausibly belongs to.
 *
 * The suffix alone is ambiguous, since "10k" is a sane resistance and an insane
 * capacitance, so the magnitude decides which units are worth offering.
 */
export interface ValueTerm {
  value: number
  /** Units this magnitude makes sense as, best first. */
  units: string[]
}

export function parseValueTerm(term: string): ValueTerm | null {
  if (!/\d/.test(term)) return null
  // Reject part numbers like 74HC00, which are words, not values.
  if (/^[a-z]{2,}/i.test(term)) return null
  // And ones shaped like 1N4148 or 2N3904. A digit, a letter and then three
  // or more digits is a part number every time; as a value it would have to
  // be read as "1 nano" with four stray digits after it, which is what used
  // to put a 100 nF capacitor at the top of a search for a diode.
  if (/\d[a-z]\d{3,}/i.test(term)) return null
  const v = parseEng(term)
  if (!isFinite(v) || v <= 0) return null

  const units: string[] = []
  if (v >= 0.1 && v <= 1e9) units.push('Ω')
  if (v <= 1e-2) units.push('F')
  if (v <= 10 && v >= 1e-9) units.push('H')
  if (v >= 1 && v <= 1000) units.push('V')
  if (v <= 100) units.push('A')
  if (v >= 1 && v <= 5000) units.push('mm')
  return units.length ? { value: v, units } : null
}

/** The `eng` numeric parameters a part exposes, by unit. */
function valueParams(def: PartDef): { key: string; unit: string }[] {
  return def.params
    .filter((p): p is Extract<typeof p, { type: 'number' }> => p.type === 'number' && !!p.eng)
    .map((p) => ({ key: p.key, unit: p.unit ?? '' }))
}

/**
 * The part and parameter a value term should be applied to, if any. Lets the
 * library place a 10k resistor when someone searches "10k" and clicks it.
 */
export function valueTargetFor(def: PartDef, query: string): { key: string; value: number } | null {
  for (const term of query.trim().toLowerCase().split(/\s+/)) {
    const parsed = parseValueTerm(term)
    if (!parsed) continue
    for (const unit of parsed.units) {
      const hit = valueParams(def).find((p) => p.unit === unit)
      if (hit) return { key: hit.key, value: parsed.value }
    }
  }
  return null
}

/* ------------------------------------------------------------------ */
/* What people type                                                    */
/* ------------------------------------------------------------------ */

/*
 * Search used to demand that every word of a query be somewhere in a part.
 * That is right for "motor driver" and wrong for nearly everything people
 * actually type: "hdmi cord" found nothing because the cable calls itself a
 * lead and a cable, "monitors" found desk speakers, and an assistant that
 * gets nothing back searches again, and again, at the user's expense.
 *
 * So a query is read the way a person at a trade counter reads it. Words that
 * carry nothing are dropped, a plural is its singular, a word has the other
 * names the trade uses for it, a phrase has its regional equivalents, and a
 * part that answers most of a long query is still worth showing after the
 * parts that answer all of it.
 */

/** Words that say nothing about which part is wanted. */
const STOP = new Set(['a', 'an', 'the', 'for', 'with', 'and', 'or', 'of', 'to', 'in', 'on', 'my', 'some', 'using', 'that', 'this', 'into', 'from', 'by', 'at', 'type'])

/**
 * Other names for one word, as the trade uses them. A synonym scores a little
 * under the word itself, so a part that uses the exact word still comes first.
 * Spellings of one word are listed with weight 1: they are not other names.
 */
const WORD_GROUPS: [string[], number][] = [
  [['cord', 'lead', 'cable'], 0.85],
  [['tv', 'television'], 0.9],
  [['bike', 'bicycle', 'cycle'], 0.9],
  [['loudspeaker', 'speaker'], 0.9],
  [['amp', 'amplifier'], 0.9],
  [['prox', 'proximity'], 0.9],
  [['enclosure', 'case', 'housing', 'cabinet'], 0.8],
  [['monitor', 'display', 'screen'], 0.8],
  [['laptop', 'notebook'], 0.9],
  [['computer', 'pc'], 0.85],
  [['beeper', 'buzzer', 'sounder', 'piezo', 'horn', 'siren', 'bell'], 0.8],
  [['button', 'pushbutton'], 0.9],
  [['estop', 'e-stop'], 1],
  [['vfd', 'inverter'], 0.85],
  [['gearbox', 'reducer', 'gearhead'], 0.85],
  [['clamp', 'clip'], 0.8],
  [['mount', 'bracket', 'holder'], 0.75],
  [['outlet', 'socket', 'receptacle'], 0.9],
  [['camera', 'cam', 'webcam'], 0.85],
  [['mic', 'microphone'], 0.9],
  [['headphone', 'headset'], 0.85],
  [['bulb', 'lamp'], 0.8],
  [['fan', 'blower'], 0.8],
  [['fridge', 'refrigerator'], 0.95],
  [['sensor', 'detector'], 0.8],
  [['psu', 'supply'], 0.8],
  [['aluminium', 'aluminum'], 1],
  [['colour', 'color'], 1],
  [['grey', 'gray'], 1],
  [['fibre', 'fiber'], 1],
  [['metre', 'meter'], 1],
  [['centre', 'center'], 1],
  [['tyre', 'tire'], 1],
]

/** Whole phrases that name the same thing, where no single word does. */
const PHRASE_GROUPS: string[][] = [
  ['power strip', 'extension lead', 'power bar', 'surge protector', 'multi plug', 'gang socket', 'extension cord', 'plug board'],
  ['mini pc', 'small form factor', 'micro pc', 'nuc'],
  ['power supply', 'psu'],
  ['emergency stop', 'e-stop', 'kill switch'],
  ['proximity sensor', 'prox sensor', 'inductive sensor', 'proximity switch'],
  ['ups', 'battery backup', 'uninterruptible power supply'],
  ['vfd', 'variable frequency drive', 'inverter drive', 'ac drive', 'frequency inverter'],
  ['consumer unit', 'breaker panel', 'fuse box', 'load centre', 'distribution board', 'panelboard'],
  ['pneumatic cylinder', 'air cylinder', 'pneumatic actuator'],
  ['wall socket', 'power outlet', 'wall outlet', 'plug socket'],
  ['usb c', 'usb-c', 'type c', 'usbc'],
  ['display port', 'displayport'],
  ['standing desk', 'sit stand desk', 'height adjustable desk'],
  ['gaming chair', 'office chair', 'desk chair', 'task chair'],
  ['monitor arm', 'monitor mount'],
  ['ethernet cable', 'network cable', 'lan cable', 'patch cable'],
  ['gear motor', 'gearmotor'],
  ['circuit breaker', 'mcb'],
  ['3d printer', 'fdm printer'],
]

const SYNONYMS = new Map<string, { form: string; weight: number }[]>()
for (const [group, weight] of WORD_GROUPS) {
  for (const w of group) {
    const list = SYNONYMS.get(w) ?? []
    for (const other of group) if (other !== w) list.push({ form: other, weight })
    SYNONYMS.set(w, list)
  }
}

/** "cables" is "cable", "batteries" is "battery", "boxes" is "box"; short words are left alone ("ups", "bus"). */
export function singular(t: string): string {
  if (t.length <= 3 || /\d/.test(t)) return t
  if (t === 'mice') return 'mouse'
  if (t.endsWith('ies') && t.length > 4) return `${t.slice(0, -3)}y`
  if (t.endsWith('sses')) return t.slice(0, -2)
  if (/(x|z|ch|sh)es$/.test(t)) return t.slice(0, -2)
  if (t.endsWith('s') && !t.endsWith('ss') && !t.endsWith('us') && !t.endsWith('is')) return t.slice(0, -1)
  return t
}

/** Every form a query word may match, with what a match on it is worth relative to the word itself. */
export function termForms(t: string): { form: string; weight: number }[] {
  const out = new Map<string, number>([[t, 1]])
  const one = singular(t)
  if (one !== t) out.set(one, 1)
  for (const base of [t, one]) {
    for (const s of SYNONYMS.get(base) ?? []) {
      if ((out.get(s.form) ?? 0) < s.weight) out.set(s.form, s.weight)
    }
  }
  return [...out].map(([form, weight]) => ({ form, weight }))
}

const has = (hay: string, phrase: string): boolean => new RegExp(`(^|[^a-z0-9])${escapeRe(phrase)}($|[^a-z0-9])`).test(hay)

/**
 * The query, and the same query with each phrase swapped for the names the
 * trade also uses for it. "power strip" is also asked as "extension lead".
 */
function readings(q: string): { text: string; weight: number }[] {
  const out = new Map<string, number>([[q, 1]])
  for (const group of PHRASE_GROUPS) {
    for (const phrase of group) {
      if (!has(q, phrase)) continue
      for (const other of group) {
        if (other === phrase) continue
        const text = q.replace(new RegExp(`(^|[^a-z0-9])${escapeRe(phrase)}($|[^a-z0-9])`), `$1${other}$2`).trim()
        /* Below the words as typed: a part that is called what was asked for
           beats one that is called a synonym of it. */
        if (!out.has(text) && out.size < 16) out.set(text, 0.8)
      }
    }
  }
  return [...out].map(([text, weight]) => ({ text, weight }))
}

/**
 * Ranked search over name, tags, part number and blurb.
 *
 * Whole-word matches are scored far above bare substrings, otherwise
 * searching "led" surfaces the perfboard, because "drilled" contains it.
 * A term that reads as a value matches on the parameters a part accepts, so
 * "10k" finds the resistor and "100n" finds the capacitors.
 *
 * Parts that answer every word of the query come first, ranked as they always
 * were. After them come parts that answer most of it, so a long description
 * still finds the thing it describes instead of nothing.
 */
export function searchParts(query: string): PartDef[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, ' ')
  if (!q) return allParts()

  /* Each reading's terms, with every form each term may match, prepared once. */
  const prepared = readings(q).map((r) => {
    const raw = r.text.split(' ').filter(Boolean)
    const kept = raw.filter((t) => !STOP.has(t))
    const terms = (kept.length ? kept : raw).map((t) => ({
      t,
      value: parseValueTerm(t),
      forms: termForms(t).map((f) => ({ ...f, word: new RegExp(`\\b${escapeRe(f.form)}`), exact: new RegExp(`\\b${escapeRe(f.form)}\\b`) })),
    }))
    return { ...r, phrase: terms.map((x) => x.t).join(' '), terms }
  })

  const scored: { def: PartDef; score: number }[] = []

  for (const def of allParts()) {
    const name = def.name.toLowerCase()
    const tags = def.tags.map((t) => t.toLowerCase())
    const mpn = (def.doc?.mpn ?? '').toLowerCase()
    const rest = [def.blurb, def.doc?.manufacturer ?? '', def.doc?.description ?? ''].join(' ').toLowerCase()

    const units = valueParams(def)

    /* What one form of one word is worth against this part. */
    const formScore = (t: string, word: RegExp, exact: RegExp): number => {
      // A term that is also in the part's own name is a stronger match than one
      // that only appears in its tags. A servo tags itself "motor" because it
      // contains one; a DC motor is called one. Without this the tie fell to
      // whichever category happened to sort first, which is meaningless here.
      const inName = word.test(name)

      // Where in the tag list the term sits. The first tag is what a part
      // primarily is; later ones are things it merely involves. An LED, a
      // matrix display and a bar graph all tag themselves "led", and this is
      // what makes searching "led" hand back the LED rather than one of the
      // things made out of them.
      const tagRank = tags.indexOf(t)

      // An exact part number is an identifier, not a description. Nothing
      // else in the catalog can legitimately outrank it.
      if (mpn === t) return 460
      if (name === t) return 400
      // An exact tag outranks a name prefix: tags are curated statements that
      // a part *is* the thing, whereas "Motor driver" merely starts with the
      // word someone typed when they were looking for a motor.
      // Tag position dominates the name bonus, because it is the stronger
      // statement. "Arduino Nano" has the word in its name and tags itself a
      // nano first; the Uno-style board tags itself an arduino first. Asked
      // for "arduino", the one that says it is one should come back.
      if (tagRank >= 0) return 260 - Math.min(tagRank, 4) * 30 + (inName ? 10 : 0)
      // Starting with the whole word, not with the first letters of another one:
      // "stud" is not the start of a studio monitor.
      if (name.startsWith(t) && exact.test(name.slice(0, t.length + 1))) return 220
      if (mpn.includes(t)) return 180 + (inName ? 40 : 0)
      // A whole word beats the start of a longer one: "stud" is a stud, not a studio monitor.
      if (inName) return exact.test(name) ? 140 : 110
      if (tags.some((tag) => word.test(tag))) return tags.some((tag) => exact.test(tag)) ? 90 : 70
      if (word.test(rest)) return exact.test(rest) ? 40 : 30
      if (name.includes(t)) return 25
      if (rest.includes(t) || tags.some((tag) => tag.includes(t))) return 5
      return 0
    }

    let best = -Infinity
    for (const reading of prepared) {
      let score = 0
      let matched = 0
      let strong = 0
      for (const term of reading.terms) {
        // A value term is answered by the parameters a part accepts, not by its
        // prose. Rank by how well the magnitude suits the unit.
        //
        // Scored just below an exact tag, because a part that names a number in
        // its tags is claiming to be that thing, where a resistor merely has a
        // parameter the number could go in. "2020" is a profile and a plausible
        // resistance, and the extrusion is what anyone typing it wants.
        if (term.value && units.length) {
          const rank = term.value.units.findIndex((u) => units.some((p) => p.unit === u))
          if (rank >= 0) {
            score += 225 - rank * 45
            matched++
            strong++
            continue
          }
        }
        let s = 0
        let named = false
        for (const f of term.forms) {
          const v = formScore(f.form, f.word, f.exact) * f.weight
          if (v > s) s = v
          if (!named && (f.exact.test(name) || tags.some((tag) => f.exact.test(tag)))) named = true
        }
        if (s > 0) matched++
        // What counts towards a part answering most of a query: the word, whole,
        // in its name or tags. A prefix ("mac" in "macropad") or a mention in
        // the prose is not the part saying it is that thing.
        if (named) strong++
        score += s
      }
      const n = reading.terms.length
      // The words together, as a phrase: a part tagged "proximity sensor" is
      // one, where a part that mentions proximity and is a sensor may not be.
      if (n > 1) {
        const ph = reading.phrase
        if (name === ph) score += 400
        else if (tags[0] === ph) score += 360
        else if (tags.includes(ph)) score += 300
        else if (has(name, ph)) score += 150
        else if (tags.some((tag) => has(tag, ph))) score += 120
      }
      // Every word answered is a tier of its own; the weight of a reworded
      // reading only orders parts within a tier. Part answers are for
      // descriptions, three words and up: of two words, one is usually the
      // whole point ("mac mini" is not anything that is mini).
      let total: number
      if (matched === n) total = 10_000 + score * reading.weight
      else if (n >= 3 && strong >= Math.ceil(n / 2)) total = ((score * strong) / n) * reading.weight
      else continue
      best = Math.max(best, total)
    }
    if (best > -Infinity) scored.push({ def, score: best })
  }

  // On a tie, prefer the primary stock over its accessories: searching "2020"
  // wants the extrusion, not the bracket that bolts to it.
  return scored
    .sort(
      (a, b) =>
        b.score - a.score ||
        CATEGORY_META[a.def.category].order - CATEGORY_META[b.def.category].order ||
        a.def.name.localeCompare(b.def.name),
    )
    .map((s) => s.def)
}
