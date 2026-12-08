/**
 * What a transcript is made of.
 *
 * Kept apart from the store so the loop, the demo and the panels can all
 * name these shapes without importing each other.
 *
 * Most of a reply is lines: something asked, something done, something
 * said. A card is the other kind of reply — a piece of the build you can
 * operate from inside the conversation. A slider that moves a resistor's
 * value, a schematic of what was just wired, a test you can run. They are
 * bound to the live document rather than describing it, so a card three
 * replies up still shows the build as it is now.
 */

import type { Doc } from '@/state/doc'
import type { MadeSpec } from '@/parts/catalog/made'

export interface Attachment {
  name: string
  /** Bytes, as the file system reported them. */
  size: number
  kind: 'text' | 'image'
  /** Text content, or a data URL for an image. */
  body: string
  /** Set when the file was longer than what is sent. */
  truncated?: boolean
}

/** One parameter of one part, offered as a control. */
export interface ControlSpec {
  instanceId: string
  key: string
  /** Overrides the parameter's own label. */
  label?: string
  /** Narrower than the parameter allows, where the sensible range is. */
  min?: number
  max?: number
  step?: number
}

/** One thing to measure, and optionally what counts as passing. */
export interface ProbeSpec {
  label: string
  kind: 'amps' | 'volts'
  instanceId: string
  /** For volts: the terminal. */
  portId?: string
  min?: number
  max?: number
}

export type Card =
  /** The build is on the bench: go and look at it. */
  | { kind: 'workspace'; text: string }
  /** The build itself, in 3D, to turn and look at where you are. */
  | { kind: 'preview'; shot?: string }
  /** Parameters to adjust, and the readings they move. */
  | { kind: 'controls'; title: string; controls: ControlSpec[]; probes: ProbeSpec[] }
  /** The wiring, drawn as a schematic from the live netlist. */
  | { kind: 'schematic'; title: string }
  /** Readings with limits, and a button that takes them. */
  | { kind: 'test'; title: string; probes: ProbeSpec[] }
  | { kind: 'table'; title: string; cols: string[]; rows: string[][]; foot?: string }
  /** A part Drafter made for this build, with its figures and the offer to keep it. */
  | { kind: 'made'; instanceId: string; spec: MadeSpec }
  /** A drawing the model made itself, as SVG: a block diagram, a timing chart, a cutting plan. */
  | { kind: 'diagram'; title: string; svg: string }

export type Entry =
  /**
   * Something the user asked for, with the two things needed to take it
   * back: the document as it was, and how long the model's history was
   * before the request went on it.
   */
  | { id: string; kind: 'ask'; text: string; files: Attachment[]; before?: Doc; historyAt: number; about?: string[] }
  /** What the user changed in the canvas by hand since the agent last looked. */
  | { id: string; kind: 'edit'; lines: string[] }
  /** Something the agent said. */
  | { id: string; kind: 'say'; text: string }
  /** Something the agent did to the document. */
  | { id: string; kind: 'did'; text: string; ok: boolean }
  /** Something the editor has to tell you: a failure, a limit, a setup step. */
  | { id: string; kind: 'note'; text: string; code?: string }
  /** A piece of the build to operate from the conversation. */
  | { id: string; kind: 'card'; card: Card }

/** An entry before it has been given an id. */
export type Draft =
  | { kind: 'say'; text: string }
  | { kind: 'did'; text: string; ok: boolean }
  | { kind: 'note'; text: string; code?: string }
  | { kind: 'card'; card: Card }
