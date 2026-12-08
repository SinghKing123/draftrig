/**
 * BUILDsim part kernel, type definitions.
 *
 * Design rule: a part is DATA, not a mesh file. Every part is a pure function
 * from parameters -> declarative solids + ports + models. That makes parts
 * tiny, diffable, infinitely variable, and cheap to author in bulk.
 *
 * Units (internal, non-negotiable):
 *   length   millimetres (mm)
 *   angle    degrees in specs, radians at runtime
 *   mass     grams (g)
 *   voltage  volts, current amps, resistance ohms, capacitance farads
 */

export type Vec3 = [number, number, number]
export type Vec2 = [number, number]

/* ------------------------------------------------------------------ */
/* Parameters                                                          */
/* ------------------------------------------------------------------ */

interface ParamBase {
  key: string
  label: string
  /** Group heading in the inspector, e.g. "Body", "Electrical". */
  group?: string
  help?: string
  /** Hide unless another param has a given value. */
  showIf?: (p: Params) => boolean
}

export type ParamSpec =
  | (ParamBase & {
      type: 'number'
      default: number
      unit?: string
      min?: number
      max?: number
      step?: number
      /** Render as an engineering value (4k7, 100n, 2M2). */
      eng?: boolean
    })
  | (ParamBase & { type: 'enum'; default: string; options: { value: string; label: string }[] })
  | (ParamBase & { type: 'bool'; default: boolean })
  | (ParamBase & { type: 'color'; default: string })
  | (ParamBase & { type: 'text'; default: string })
  /**
   * A block of source. Same value type as text; a different type only because
   * one line of input is the wrong shape for a program, and the inspector has
   * to know to give it an editor instead of a field.
   */
  | (ParamBase & { type: 'code'; default: string; language?: 'javascript' })

export type ParamValue = number | string | boolean
export type Params = Record<string, ParamValue>

/* ------------------------------------------------------------------ */
/* Materials                                                           */
/* ------------------------------------------------------------------ */

export interface Material {
  /** Base colour, hex. */
  color: string
  /** 0 = dielectric, 1 = metal. */
  metal?: number
  /** 0 = mirror, 1 = fully diffuse. */
  rough?: number
  /** Emissive colour for LEDs, displays, hot parts. */
  emissive?: string
  emissiveIntensity?: number
  opacity?: number
  transmission?: number
  /** Clearcoat for glossy plastics / conformal coat. */
  clearcoat?: number
  /** g / cm^3, used for mass properties and physics. */
  density?: number
  name?: string
}

/** Reference into the material library, or an inline override. */
export type MatRef = string | Material

/* ------------------------------------------------------------------ */
/* Solids, the declarative geometry language                          */
/* ------------------------------------------------------------------ */

interface SolidBase {
  mat: MatRef
  /** Local translation (mm). */
  at?: Vec3
  /** Local rotation (degrees, XYZ order). */
  rot?: Vec3
  /** Exclude from collision shape generation (decals, silkscreen). */
  noCollide?: boolean
  /** Tag for runtime lookup, e.g. an LED lens that must glow. */
  tag?: string
  /**
   * Still drawn while the part's model is shown, and left out of the box the
   * model is fitted into.
   *
   * For the pieces a fixed mesh cannot show: a flex as long as the parameter
   * says, a boom mic that is fitted or not. Without this a part had two bad
   * choices — a mesh with a coiled cable baked in that ignored the length it
   * was given, or the cable counted into the fitting box, which shrank the
   * mesh to make room for a coil it then did not draw.
   */
  withModel?: boolean
}

export interface Profile {
  /** Closed outline, mm. */
  outline: Vec2[]
  /** Closed holes, mm. */
  holes?: Vec2[][]
}

export type Solid =
  | (SolidBase & { kind: 'box'; size: Vec3; bevel?: number })
  | (SolidBase & {
      kind: 'cyl'
      r: number
      h: number
      r2?: number
      seg?: number
      capped?: boolean
      /** Break the end edges by this much. Real parts have no sharp arrises. */
      chamfer?: number
      /** Partial revolution as [startDeg, sweepDeg], sleeves, stripes, D-shafts. */
      phi?: Vec2
    })
  | (SolidBase & { kind: 'sphere'; r: number; seg?: number })
  | (SolidBase & { kind: 'torus'; r: number; tube: number; seg?: number })
  | (SolidBase & { kind: 'extrude'; profile: Profile; depth: number; bevel?: number })
  | (SolidBase & { kind: 'lathe'; points: Vec2[]; seg?: number; phi?: Vec2 })
  /** Polyline swept as a round tube, leads, wires, bends. */
  | (SolidBase & { kind: 'tube'; path: Vec3[]; r: number; seg?: number })
  /** A flat quad used for silkscreen / labels / decals. */
  | (SolidBase & { kind: 'plane'; size: Vec2 })
  /**
   * A whole silkscreen layer baked into one texture.
   *
   * Real silkscreen is one printing pass, and modelling it that way is also
   * the only affordable way to draw it: an Uno has about sixty legends on it,
   * and sixty textured quads would be sixty draw calls for something that is
   * physically a single layer of white ink. Coordinates are millimetres in the
   * plane, origin at the centre, +x right and +y up.
   */
  | (SolidBase & {
      kind: 'silk'
      size: Vec2
      items: SilkItem[]
      /** Ink colour. Defaults to silkscreen white. */
      ink?: string
      /** Texture resolution, pixels per mm. */
      px?: number
    })
  /**
   * A live display surface. The pixels come from the simulation, not from the
   * part definition, so the geometry compiler only records where the surface
   * is and how big it is. `screen` names the framebuffer the owning part's
   * behaviour writes into.
   */
  | (SolidBase & {
      kind: 'screen'; size: Vec2; screen: string
      /** A picture it always shows, in place of one a behaviour writes. `fold` is degrees round from straight ahead. */
      picture?: { show: 'race'; fold: number }
    })
  /** Nested group so generators can compose sub-assemblies. */
  | (SolidBase & { kind: 'group'; children: Solid[] })

/* ------------------------------------------------------------------ */
/* Silkscreen                                                          */
/* ------------------------------------------------------------------ */

export type SilkItem =
  | { t: 'text'; at: Vec2; text: string; size: number; align?: 'left' | 'center' | 'right'; rot?: number; bold?: boolean; mono?: boolean }
  | { t: 'rect'; at: Vec2; size: Vec2; fill?: boolean; w?: number; r?: number }
  | { t: 'circle'; at: Vec2; r: number; fill?: boolean; w?: number }
  | { t: 'line'; from: Vec2; to: Vec2; w?: number }
  /** A run of pad outlines, the dotted look of a header footprint. */
  | { t: 'pads'; at: Vec2; n: number; pitch: number; r: number; vertical?: boolean }

/* ------------------------------------------------------------------ */
/* Ports, where parts connect to the world                            */
/* ------------------------------------------------------------------ */

export type PortKind =
  /** Carries current. Participates in the circuit solver. */
  | 'electrical'
  /** Physical attachment: screw hole, t-slot, stud, magnet, flat face. */
  | 'mechanical'

export type SignalRole = 'power' | 'gnd' | 'io' | 'analog' | 'passive' | 'shield'

export type MateType =
  | 'hole' // through hole, `size` = diameter
  | 'thread' // tapped hole, `size` = nominal M size
  | 'stud' // protruding screw / boss
  | 'tslot' // extrusion channel, `size` = slot width
  | 'face' // flat mounting surface
  | 'rail' // DIN rail / drawer slide
  | 'peg' // breadboard / perfboard hole

/**
 * One terminal's membership of a multi-conductor connector.
 *
 * Mains is three conductors that always travel together and only ever
 * go in one way round, and modelling it as three loose terminals made
 * plugging a monitor in a six-click wiring job — three at the wall and
 * three at the back of the monitor. That is circuit work, and a power
 * lead is not circuit work: it is one action with a shape that either
 * fits the socket or does not.
 *
 * So the conductors keep their own terminals, because the solver needs
 * three nodes and a build needs to be able to show a broken earth, but
 * they also say which connector they belong to. `connect` joins the
 * whole connector when both halves agree, and leaves everything else
 * exactly as it was.
 *
 * `standard` names the coupling rather than either half of it — the
 * pair C13/C14 is `iec-c14` on both sides — and `end` says which half
 * this is. Two connectors mate when the standards match and the ends
 * are opposite, which is the whole of the compatibility rule and the
 * reason a kettle lead will not go into a wall.
 */
export interface PortBundle {
  /** Groups the terminals of one connector on one part. */
  id: string
  /** The coupling standard: bs1363, schuko, iec-c14, and so on. */
  standard: string
  /** Which conductor, matched across the two halves. */
  line: 'l' | 'n' | 'e'
  /** The pins, or the holes they go into. */
  end: 'plug' | 'socket'
}

export interface Port {
  id: string
  label: string
  kind: PortKind
  /** The multi-conductor connector this terminal is part of, if any. */
  bundle?: PortBundle
  /** Local position, mm. */
  pos: Vec3
  /** Outward direction, used for wire launch angle and mate alignment. */
  dir: Vec3
  /* electrical */
  role?: SignalRole
  /** Maximum continuous current, amps. Used for wire-gauge warnings. */
  imax?: number
  /**
   * How far a lead sinks past this terminal when it snaps into it, mm.
   *
   * Only a board sets it, and only on the holes it is drilled with. A hole is
   * marked on the face you can see, because that is where the pad is and where
   * a wire should land — but a lead put into it does not stop on the surface,
   * it goes through and is soldered on the other side. Without this the whole
   * build sits a lead-length proud of the board it is supposedly in, which is
   * visible the moment you look at it from underneath.
   */
  insert?: number
  /* mechanical */
  mate?: {
    type: MateType
    size?: number
    depth?: number
    /**
     * Keyed compatibility, where the standard rather than a dimension decides
     * whether two things go together. An AM5 chip does not drop into an LGA
     * socket however well the sizes happen to line up.
     */
    key?: string
  }
  /** Ports with the same groupId are interchangeable (e.g. a breadboard column). */
  groupId?: string
  /**
   * A plated hole that a joint is made in, rather than a contact that grips.
   *
   * The distinction is real and worth keeping: a perfboard hole gets a fillet
   * of solder around whatever is in it, and a breadboard hole never does.
   */
  solderable?: boolean
}

/* ------------------------------------------------------------------ */
/* Electrical model, what the solver stamps                           */
/* ------------------------------------------------------------------ */

export interface Waveform {
  shape: 'dc' | 'sine' | 'square' | 'tri' | 'pulse'
  amp?: number
  freq?: number
  offset?: number
  duty?: number
  phase?: number
}

export type DeviceModel =
  | { type: 'resistor'; r: number; a: string; b: string; power?: number }
  | { type: 'capacitor'; c: number; a: string; b: string; esr?: number; vmax?: number; polarized?: boolean }
  | { type: 'inductor'; l: number; a: string; b: string; dcr?: number }
  | { type: 'vsource'; v: number; a: string; b: string; rint?: number; wave?: Waveform }
  | { type: 'isource'; i: number; a: string; b: string }
  | { type: 'diode'; a: string; c: string; is?: number; n?: number; vf?: number; rs?: number; luminous?: boolean }
  | { type: 'switch'; a: string; b: string; closed: boolean; ron?: number; roff?: number }
  | { type: 'bjt'; c: string; b: string; e: string; pnp?: boolean; bf?: number; is?: number }
  | { type: 'mosfet'; d: string; g: string; s: string; p?: boolean; vth?: number; k?: number; rds?: number }
  | { type: 'opamp'; inp: string; inn: string; out: string; vcc?: string; vee?: string; gain?: number }
  /** Ideal wire / net tie. */
  | { type: 'short'; a: string; b: string }
  /**
   * Block evaluated in JS each timestep (MCU, 555, logic IC). Each listed pin
   * becomes a Thevenin source referenced to `ref`, which the behaviour drives
   * or releases. Omit `ref` to reference global ground.
   */
  | {
      type: 'behavioral'
      pins: string[]
      evalId: string
      ref?: string
      /**
       * Unconnected pins may be folded into `ref` rather than given nodes.
       *
       * Set this only where a terminal with nothing attached is genuinely a
       * don't-care. It is true of a board with thirty headers and a sketch
       * using three, and it is false of a part that reads a pin it does not
       * drive — a 555 left with CTRL open behaves differently from one with
       * CTRL grounded, and a display driver scanning open segments is not
       * the same as one scanning grounded ones.
       */
      sparsePins?: boolean
    }

export interface ElectricalSpec {
  /** Devices this part contributes. Node names are port ids, or `#internal`. */
  devices: (p: Params) => DeviceModel[]
  /**
   * Pins this part can source a rail from, if any.
   *
   * A board's 5 V pin is a behavioural output rather than a voltage source, so
   * there is no way to tell from the device list alone that the part can power
   * anything. Without this, a board driving a display looked to the rule
   * checker like a circuit with no supply in it.
   */
  supplies?: string[]
  /** Absolute maximums, for the rule checker. */
  limits?: { vmax?: number; imax?: number; pmax?: number; tmax?: number }
}

/* ------------------------------------------------------------------ */
/* Part definition                                                     */
/* ------------------------------------------------------------------ */

export type PartCategory =
  | 'passive'
  | 'semiconductor'
  | 'ic'
  | 'module'
  | 'power'
  | 'connector'
  | 'electromech'
  | 'display'
  | 'sensor'
  | 'prototyping'
  | 'wire'
  | 'structural'
  | 'fastener'
  | 'panel'
  | 'motion'
  /*
   * The room the bench is in.
   *
   * Mains, screens, computers and the furniture they sit on. They are a
   * section of their own rather than more electronics because they answer a
   * different question — not "what does this circuit do" but "does all of
   * this fit, and can that one socket run it".
   */
  | 'mains'
  | 'av'
  | 'computer'
  | 'furniture'
  /*
   * Everything else on a technical desk.
   *
   * The catalogue was a circuit library with a room bolted on, and the room
   * was nine things. A workstation is not nine things: it is the machine, the
   * screens, what you touch, what you hear, what feeds it a network, what
   * lights it, what is on the wall behind it, and the instruments beside it.
   * Each of these is a category rather than a tag because they answer
   * different questions — a peripheral asks whether your hands reach it, a
   * network part asks whether the cable run does, a light asks what it draws
   * and what it covers, decor asks what space is left.
   *
   * `decor` is the one with no electrical content at all, and it is here
   * deliberately: a shelf, a panel and a plant take up the volume that
   * decides whether the rest of the layout is real.
   */
  /*
   * The space itself, and the things that define it rather than sit in it.
   *
   * A room was one part in the furniture category, which had it the wrong
   * way round: the room is not something you put in a plan, it is the plan.
   * Walls, openings and the swing of a door decide what else can exist, and
   * nothing else in the catalogue can answer a question about them.
   */
  | 'space'
  /* Projection, seating and the geometry between them. */
  | 'cinema'
  | 'peripheral'
  | 'audio'
  | 'network'
  | 'lighting'
  | 'decor'
  | 'instrument'
  | 'tooling'

export interface PartDoc {
  manufacturer?: string
  mpn?: string
  datasheet?: string
  description?: string
  /** Typical unit price in USD, for the BOM. */
  price?: number
  supplierSku?: Record<string, string>
}

/* ------------------------------------------------------------------ */
/* External models                                                     */
/* ------------------------------------------------------------------ */

/**
 * A mesh file standing in for a part's appearance.
 *
 * The rule at the top of this file still holds: a part is data. Ports, mass,
 * price, bounds and everything the simulator touches keep coming from the
 * declarative solids, and a part with a model must still define solids that
 * are the right size and shape to seat, snap and wire correctly. The file
 * replaces what you see and nothing else.
 *
 * That split is what makes external models safe to use at all. A downloaded
 * mesh has no idea where this project's terminals are, so it is never asked:
 * it is scaled and centred into the bounding box the part already declared,
 * and the ports carry on sitting exactly where the part says they do. If the
 * file is missing, blocked or slow, the procedural solids are simply drawn
 * instead, and the only thing lost is the nicer silhouette.
 */
export interface ModelCredit {
  /** The work's own title, as its author gave it. */
  title: string
  author: string
  /** SPDX-style short name, e.g. "CC0-1.0", "CC-BY-4.0". */
  license: string
  /** Where it came from, so an attribution can be checked. */
  source: string
}

export interface ModelSpec {
  /** Path relative to the site root, e.g. "models/steel-desk/desk.gltf". */
  url: string
  /**
   * How the file is fitted to the part.
   *
   * 'bbox' scales uniformly and centres so the model fills the bounding box of
   * the declared solids, which is what makes a model interchangeable with the
   * geometry it replaces. 'raw' places it at the part origin untouched, for a
   * file already authored in millimetres against this project's conventions.
   */
  fit?: 'bbox' | 'raw'
  /** Rotation applied before fitting, degrees. Most exports are Z-up. */
  rot?: Vec3
  /** Attribution. Required, including for CC0, so credit is never lost. */
  credit: ModelCredit
  /**
   * How each axis of the mesh meets the box, after `rot`. Unlisted axes scale
   * uniformly with the others.
   *
   * 'fill' scales that axis on its own to fill the box: right for a dimension
   * that is a plain extrusion, such as a television's depth. A pair of
   * fractions [a, b] stretches only the band between them, measured from the
   * mesh's low side, and moves what lies outside it rigidly: a desk widens
   * through its top while the legs keep their section, and rises through its
   * columns while the feet and top keep their thickness.
   *
   * Without this a parametric box could only be met by scaling the whole mesh
   * until its tightest axis fitted, so a desk asked to stand at 1250 mm drew
   * as a desk half its width.
   */
  axes?: Partial<Record<'x' | 'y' | 'z', 'fill' | [number, number]>>
  /**
   * Material changes for this configuration, matched by a case-insensitive
   * substring of the mesh's material names. How a screen goes dark when the
   * part is off, and a lamp's bulb lights when it is on.
   */
  paint?: ModelPaint[]
  /**
   * Node or material names (case-insensitive substrings) left out for this
   * configuration, before fitting. One file can then serve a part with and
   * without an accessory the file models separately.
   */
  hide?: string[]
}

export interface ModelPaint {
  match: string
  color?: string
  emissive?: string
  emissiveIntensity?: number
  /** False drops the material's colour texture, for a picture on a screen that is off. */
  map?: false
}

export interface PartDef {
  /** Stable id, kebab-case, e.g. "resistor-axial-thru". */
  id: string
  name: string
  category: PartCategory
  /** Short line shown under the name in the library. */
  blurb: string
  tags: string[]
  doc?: PartDoc
  params: ParamSpec[]
  /** Geometry generator. Must be pure. */
  solids: (p: Params) => Solid[]
  /**
   * The axis this part turns about when the simulation spins it, in its own
   * frame. With `whole` the entire part turns, as a propeller does; without
   * it only the solids tagged `spin` do, as a motor's shaft does.
   */
  spin?: (p: Params) => { at: Vec3; axis: Vec3; whole?: boolean }
  /**
   * An external mesh to draw in place of the solids, where the real object is
   * a shape nobody wants to write out as boxes and lathes. The solids are
   * still required, and still define everything but the picture.
   *
   * A function instead of a bare spec lets a parametric part answer per
   * configuration: a console shows its photoscan upright but falls back to the
   * built-in box when stood on its side, rather than wearing a mesh that no
   * longer matches the shape the parameters describe. Returning undefined for a
   * configuration is how a part says "draw the solids for this one".
   */
  model?: ModelSpec | ((p: Params) => ModelSpec | undefined)
  /** Connection points. Must be pure. */
  ports: (p: Params) => Port[]
  electrical?: ElectricalSpec
  /** Override the computed mass (grams) when the solid tree is a simplification. */
  mass?: (p: Params) => number
  /**
   * Unit price in dollars, when it depends on the parameters.
   *
   * `doc.price` is one number for the whole part, which is right for a resistor
   * and useless for a graphics card: the model is the price. Falls back to
   * `doc.price` when this is absent.
   */
  price?: (p: Params) => number
  /** Extra derived readouts shown in the inspector. */
  readouts?: (p: Params) => { label: string; value: string }[]
  /**
   * The name of what this configuration is, where one part stands for many
   * things. A part Drafter made is one definition carrying its own spec in
   * its params, and "Made part" on every line of a parts list would say
   * nothing about which one.
   */
  nameOf?: (p: Params) => string
  /**
   * Who vouches for the figures, when it is not the catalogue.
   *
   * Set for a part Drafter made on the spot: its size, weight, price and
   * draw are what the model remembers of the product, not data anyone has
   * checked. The inspector and the parts list show this beside the name so
   * nobody orders against it thinking otherwise.
   */
  madeBy?: (p: Params) => string | undefined
  /** Kept out of the library and search: reached only through a tool. */
  unlisted?: boolean
}

/* ------------------------------------------------------------------ */
/* Instances, a part placed in a document                             */
/* ------------------------------------------------------------------ */

export interface Instance {
  id: string
  defId: string
  name: string
  params: Params
  pos: Vec3
  /** Rotation in degrees, XYZ. */
  rot: Vec3
  /** Locked instances cannot be moved or deleted by drag. */
  locked?: boolean
  hidden?: boolean
  /** Parent instance id for assemblies. */
  parent?: string
}

/** Fully-qualified reference to one port on one instance. */
export interface PortRef {
  instanceId: string
  portId: string
}

export interface Connection {
  id: string
  kind: 'wire' | 'mate'
  a: PortRef
  b: PortRef
  /**
   * The connector this conductor was plugged in as part of.
   *
   * Shared by every conductor of one plug action, so that unplugging
   * takes the whole lead out rather than leaving a live and a neutral
   * joined and the earth hanging.
   */
  link?: string
  /** Wire colour, hex. */
  color?: string
  /** Conductor cross-section, mm^2 (0.2 ~ 24AWG, 0.5 ~ 20AWG). */
  gauge?: number
  /**
   * What the insulation is rated to stand, volts.
   *
   * Separate from the conductor, because they fail differently and for
   * different reasons. Too thin a conductor runs hot under current; too thin
   * an insulator breaks down under voltage, and it does that at no current at
   * all. Hook-up wire is 300 V, mains flex is 500 V, and running 230 V down a
   * 300 V jumper is the mistake this exists to show.
   */
  insulationV?: number
  /** Optional user-dragged midpoints, world mm. */
  waypoints?: Vec3[]
}
