/**
 * The agents.
 *
 * One model, four jobs. A build goes through genuinely separate stages —
 * lay it out and wire it, turn the wiring into copper, write the program
 * the board runs, decide what to buy — and they want different things
 * from an assistant. The one that is routing a board should not be
 * placing furniture, and the one pricing a build should not be able to
 * change it at all.
 *
 * So an agent is two things and no more: a brief that says what it is
 * working on, and the subset of tools it may call. There is no separate
 * model behind any of them and nothing is simulated: picking "Buyer"
 * genuinely removes `add_part` from what the model is offered, which is
 * why it cannot quietly redesign your build while costing it.
 *
 * They are deliberately few. Four names a person can hold in their head
 * beat a directory of twenty, and every one here maps to a workspace that
 * already exists in the editor.
 */

export type AgentId = 'drafter' | 'board' | 'firmware' | 'buyer'

export interface Agent {
  id: AgentId
  name: string
  /** One line, in the sidebar under the name. */
  blurb: string
  /** What the editor should be showing while this agent works. */
  workspace: 'build' | 'wire' | 'pcb' | 'code' | 'sim'
  /** Added to the standing brief. */
  brief: string
  /** Tools this agent may call. Anything else is not offered to it. */
  tools: string[]
  /** Three things worth asking it, for an empty conversation. */
  openers: string[]
}

/** Reading the document. Every agent gets these. */
const READ = ['search_parts', 'part_detail', 'document_state', 'netlist', 'bill_of_materials']

export const AGENTS: Record<AgentId, Agent> = {
  drafter: {
    id: 'drafter',
    name: 'Drafter',
    blurb: 'Lays out builds and wires them',
    workspace: 'build',
    brief: [
      'You are laying out and wiring builds: placing parts, setting their values and',
      'running conductors between terminals. Check wiring with netlist and behaviour',
      'with run_simulation before you call anything finished.',
    ].join('\n'),
    tools: [
      ...READ,
      'add_part',
      'set_param',
      'connect',
      'move_part',
      'remove_parts',
      'disconnect',
      'run_simulation',
      'set_workspace',
    ],
    openers: [
      '555 astable blinking a red LED at 2 Hz, from 9 V',
      'Add a 10k pull-up from the Uno D2 pin to 5 V',
      'A quadcopter with four motors, four ESCs and a flight controller',
    ],
  },

  board: {
    id: 'board',
    name: 'Board',
    blurb: 'Turns wiring into a printed board',
    workspace: 'pcb',
    brief: [
      'You work on the printed board: placement, copper and the design rules.',
      'The netlist comes from the wiring in the build — you do not change that wiring,',
      'you realise it in copper. Run check_board and report what it says rather than',
      'declaring a board finished. A board that exports with errors fabricates as drawn.',
    ].join('\n'),
    tools: [...READ, 'arrange_board', 'check_board', 'set_workspace'],
    openers: [
      'Arrange this circuit on a board and check it',
      'What is failing the design rules?',
      'How big does the board need to be?',
    ],
  },

  firmware: {
    id: 'firmware',
    name: 'Firmware',
    blurb: 'Writes the program the board runs',
    workspace: 'code',
    brief: [
      'You write the program for a microcontroller board in this build. Read the wiring',
      'first — which pin goes to what decides the program. Write to the board with',
      'set_sketch, which also switches it off its stock program, then run_simulation to',
      'see the pins move. Keep programs short and commented where a pin number is not',
      'self-explanatory.',
    ].join('\n'),
    tools: [...READ, 'read_sketch', 'set_sketch', 'run_simulation', 'set_param', 'set_workspace'],
    openers: [
      'Write a sketch that fades the LED on D9',
      'Read the current program and explain what it does',
      'Debounce the button on D2 and toggle the LED',
    ],
  },

  buyer: {
    id: 'buyer',
    name: 'Buyer',
    blurb: 'Prices the build and finds substitutes',
    workspace: 'build',
    /*
     * The one that cannot write.
     *
     * Its answer is advice about what to order, and advice you can act on
     * is worth more than an edit you did not ask for. It proposes changes
     * in words; you make them, or you hand the same sentence to Drafter.
     */
    brief: [
      'You price builds and advise on what to order. You cannot change this build —',
      'no tool you have writes to it. Where a part is a poor choice, say what to',
      'replace it with and what that saves, in one line. Prices in the catalogue are',
      'typical single-unit trade prices and are indicative, not quotes: say so when',
      'a total is the point of the answer.',
    ].join('\n'),
    tools: READ,
    openers: [
      'What does this build cost, and what is the expensive part?',
      'Cheaper substitutes for anything over $20',
      'What do I still need to buy to finish this?',
    ],
  },
}

export const AGENT_LIST: Agent[] = [AGENTS.drafter, AGENTS.board, AGENTS.firmware, AGENTS.buyer]

export const DEFAULT_AGENT: AgentId = 'drafter'

export const agentOf = (id: string | undefined): Agent => AGENTS[(id as AgentId) ?? DEFAULT_AGENT] ?? AGENTS.drafter
