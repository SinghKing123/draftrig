/**
 * Conversations with an agent, and the builds they are making.
 *
 * One store, two surfaces. The dashboard is a conversation with the
 * workspace out of sight; the editor is the workspace with the
 * conversation down one side. They are the same chat — you describe a
 * build at the dashboard, press Open workspace, and the transcript is
 * there in the panel with the parts it placed on the bench beside it.
 * Nothing is handed over or re-created, because there was only ever one
 * of it.
 *
 * A chat owns a build. That is the part worth being deliberate about: a
 * conversation whose output is an edit has to be attached to the thing it
 * edits, or two chats quietly fight over one document. So each chat keeps
 * its own document, opening a chat loads that document, and the document
 * on the bench always belongs to the chat you are in.
 *
 * Three things here are not what a chat window would do, and all three
 * are because the output is an edit rather than a message.
 *
 * The transcript keeps tool lines, not a hidden log. When an agent places
 * six parts and runs nine wires, those lines are the useful part of the
 * answer — what changed in your build, in order.
 *
 * Every request keeps the document as it was before it, so one press puts
 * it back. Fifteen store edits is otherwise fifteen undos.
 *
 * And an agent is a tool list, not a personality. See `ai/drafter/agents`:
 * picking Buyer genuinely removes `add_part` from what the model is
 * offered, rather than asking it nicely not to redesign your build.
 */

import { describeEdits } from '@/ai/drafter/edits'
import { create } from 'zustand'
import type { Doc } from '@/state/doc'
import { useDoc } from '@/state/doc'
import type { ChatMessage, ContentPart, DrafterHealth } from '@/ai/drafter/protocol'
import { checkHealth, runTurn } from '@/ai/drafter/session'
import { useAccount } from '@/state/account'
import { DEFAULT_AGENT, agentOf, type AgentId } from '@/ai/drafter/agents'
import { runDemoTurn } from '@/ai/drafter/demo'
import type { Attachment, Entry } from '@/ai/drafter/entries'
import { projects } from '@/cloud/projects'
import { setThumb } from '@/cloud/thumbs'

/** Fired on `window` whenever a chat writes a build, so lists can refresh. */
export const PROJECTS_EVENT = 'draftrig:projects'

export type { Attachment, Card, ControlSpec, Entry, ProbeSpec } from '@/ai/drafter/entries'

const OPEN_KEY = 'draftrig.drafter.open.v1'
const CHATS_KEY = 'draftrig.chats.v1'

/* ------------------------------------------------------------------ */
/* Attachments                                                         */
/* ------------------------------------------------------------------ */

/** Text we will read as text whatever the browser calls it. */
const TEXTUAL = /\.(txt|md|csv|tsv|json|net|cir|sp|spice|asc|kicad_net|ino|c|h|cpp|py|ya?ml|log|drf|twinbench|buildsim)$/i

const MAX_FILES = 4
const MAX_IMAGE = 4 * 1024 * 1024
const MAX_TEXT_BYTES = 400 * 1024
/** Characters of a file that are sent. A datasheet is longer than a turn. */
const MAX_TEXT_CHARS = 20_000

const readAsText = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result ?? ''))
    r.onerror = () => reject(new Error(`${file.name} could not be read`))
    r.readAsText(file)
  })

const readAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result ?? ''))
    r.onerror = () => reject(new Error(`${file.name} could not be read`))
    r.readAsDataURL(file)
  })

/**
 * Turn a dropped file into something a model can be given.
 *
 * Only two kinds, because only two kinds mean anything here: a picture of
 * a circuit, a board or a hand-drawn schematic, and text — a netlist, a
 * bill of materials, a sketch, the pin table out of a datasheet. Anything
 * else is refused by name rather than sent as bytes the model will
 * describe as unreadable.
 */
async function readAttachment(file: File): Promise<Attachment> {
  if (file.type.startsWith('image/')) {
    if (file.size > MAX_IMAGE) {
      throw new Error(`${file.name} is ${Math.round(file.size / 1e6)} MB; images are limited to 4 MB`)
    }
    return { name: file.name, size: file.size, kind: 'image', body: await readAsDataUrl(file) }
  }
  const textual = file.type.startsWith('text/') || file.type === 'application/json' || TEXTUAL.test(file.name)
  if (!textual) throw new Error(`${file.name} is not text or an image`)
  if (file.size > MAX_TEXT_BYTES) {
    throw new Error(`${file.name} is ${Math.round(file.size / 1024)} kB; text files are limited to 400 kB`)
  }
  const raw = await readAsText(file)
  const body = raw.slice(0, MAX_TEXT_CHARS)
  return {
    name: file.name,
    size: file.size,
    kind: 'text',
    body,
    ...(body.length < raw.length ? { truncated: true } : {}),
  }
}

/**
 * A model that can look at a picture, out of the ones this key can see.
 *
 * Groq's lineup is not ours to pin down: the text model that serves every
 * other turn here does not take images at all, and which vision model is
 * available changes. So the health check lists what the key can see and
 * this picks from that list by name. When nothing matches, the image is
 * not sent and the panel says so — which is better than a request that
 * comes back as an upstream 400 the user has to interpret.
 */
const VISION = /(vision|scout|maverick|llava|-vl|vl-|omni)/i

const visionModel = (health: DrafterHealth | null): string | null =>
  (health?.models ?? []).find((id) => VISION.test(id)) ?? null

/* ------------------------------------------------------------------ */
/* The transcript                                                      */
/* ------------------------------------------------------------------ */

export interface Chat {
  id: string
  title: string
  agent: AgentId
  /** Kept at the top of the list, whatever its age. */
  pinned?: boolean
  /**
   * The project this chat's build is saved as.
   *
   * What a chat makes is one of your builds: it is in Your builds, it
   * opens in the editor, and the editor saves back to the same place.
   * Set the first time there is something to save.
   */
  projectId?: string
  entries: Entry[]
  /** What the model is shown next turn. Not the same as `entries`. */
  history: ChatMessage[]
  /**
   * The build this chat has made.
   *
   * Null until the first edit. Kept here rather than in the document
   * store because the document store holds one document and this holds
   * every chat: opening a chat is what puts its build on the bench.
   */
  doc: Doc | null
  createdAt: string
  updatedAt: string
}

let seq = 0
const nextId = (): string => `e${Date.now().toString(36)}${(++seq).toString(36)}`

/** A chat's name, taken from the first thing asked of it. */
function titleFrom(text: string): string {
  const line = text.trim().split('\n')[0] ?? ''
  if (!line) return 'New chat'
  return line.length > 46 ? `${line.slice(0, 46).trimEnd()}…` : line
}

/* ------------------------------------------------------------------ */
/* Keeping them                                                        */
/* ------------------------------------------------------------------ */

/** Chats kept across reloads. Older ones fall off the end. */
const KEEP = 24

/**
 * Written to localStorage without the undo snapshots.
 *
 * `before` is a whole document per request, and a long chat would be a
 * dozen copies of a build in a store meant for a few hundred kilobytes.
 * Reverting is a within-session action; what has to survive a reload is
 * the conversation and the build it arrived at.
 */
function persist(chats: Chat[], activeId: string | null): void {
  try {
    const slim = chats.slice(0, KEEP).map((c) => ({
      ...c,
      entries: c.entries.map((e) => (e.kind === 'ask' ? { ...e, before: undefined } : e)),
    }))
    localStorage.setItem(CHATS_KEY, JSON.stringify({ chats: slim, activeId }))
  } catch {
    /*
     * Out of room, or a private window. Shed what costs least first:
     * snapshots in old transcripts and the model's copy of older
     * conversations. Then the builds that are also filed in Your builds,
     * which a chat fetches back when it is opened. Only as a last resort
     * every build, keeping the transcripts: losing the conversation as
     * well would be worse.
     */
    const shed = (keepDocs: boolean) =>
      chats.slice(0, KEEP).map((c, i) => ({
        ...c,
        history: i < 3 ? c.history : [],
        doc: keepDocs || !c.projectId ? c.doc : null,
        entries: c.entries.map((e) =>
          e.kind === 'ask' ? { ...e, before: undefined } : e.kind === 'card' && e.card.kind === 'preview' ? { ...e, card: { kind: 'preview' as const } } : e,
        ),
      }))
    for (const keepDocs of [true, false]) {
      try {
        localStorage.setItem(CHATS_KEY, JSON.stringify({ chats: shed(keepDocs), activeId }))
        return
      } catch {
        /* Still too big: shed more. */
      }
    }
    try {
      const lighter = chats.slice(0, 8).map((c) => ({
        ...c,
        doc: null,
        entries: c.entries.map((e) => (e.kind === 'ask' ? { ...e, before: undefined } : e)),
      }))
      localStorage.setItem(CHATS_KEY, JSON.stringify({ chats: lighter, activeId }))
    } catch {
      /* Nothing more to try, and nothing worth saying to the user. */
    }
  }
}

function restore(): { chats: Chat[]; activeId: string | null } {
  try {
    const raw = localStorage.getItem(CHATS_KEY)
    if (!raw) return { chats: [], activeId: null }
    const parsed = JSON.parse(raw) as { chats?: Chat[]; activeId?: string | null }
    const chats = Array.isArray(parsed.chats) ? parsed.chats.filter((c) => c && c.id) : []
    return { chats, activeId: parsed.activeId ?? null }
  } catch {
    return { chats: [], activeId: null }
  }
}

const readOpen = (): boolean => {
  try {
    return localStorage.getItem(OPEN_KEY) === '1'
  } catch {
    return false
  }
}

const rememberOpen = (open: boolean): void => {
  try {
    localStorage.setItem(OPEN_KEY, open ? '1' : '0')
  } catch {
    /* Private window, or storage refused. Not worth a word to the user. */
  }
}

/* ------------------------------------------------------------------ */
/* The store                                                           */
/* ------------------------------------------------------------------ */

interface DrafterState {
  /** Is the editor's side panel showing. */
  open: boolean
  /**
   * The project the editor has open, while it has one.
   *
   * In the editor the bench already belongs to a project and the editor
   * saves it. A chat held there joins that project rather than starting
   * a second copy of the same build.
   */
  boundProject: string | null
  bindProject: (id: string | null) => void
  busy: boolean
  staged: Attachment[]
  health: DrafterHealth | null
  tokens: { prompt: number; completion: number }

  chats: Chat[]
  activeId: string | null

  setOpen: (open: boolean) => void
  toggle: () => void
  /** Asks the route whether a model is connected. Safe to call repeatedly. */
  refreshHealth: () => Promise<void>

  /** Start one, and make it the one in front of you. Returns its id. */
  newChat: (agent?: AgentId) => string
  /** Make this the current chat, and put its build on the bench. */
  openChat: (id: string) => void
  renameChat: (id: string, title: string) => void
  deleteChat: (id: string) => void
  /** Keep a chat at the top of the list, or let it go again. */
  pinChat: (id: string) => void
  /** Put a deleted chat back. What the Undo on a delete calls. */
  restoreChat: (chat: Chat) => void
  /** Change who the current chat is talking to. */
  setAgent: (agent: AgentId) => void
  /** Store the document as this chat's build. Called after every turn. */
  captureDoc: (id?: string) => void

  stage: (files: FileList | File[]) => Promise<void>
  unstage: (name: string) => void
  send: (text: string) => Promise<void>
  /** Keep a still of the build on the reply that built it. */
  setShot: (entryId: string, shot: string) => void
  /** Put the document back as it was before that request. */
  revert: (entryId: string) => void
  /** Empty the current chat, keeping it open. */
  clear: () => void
}

const saved = restore()

/*
 * The build as the agent last saw it, per chat.
 *
 * `chat.doc` cannot be used for this: it is saved a moment after every
 * change, by hand or not, so it is always the build as it is now. This is
 * only moved on when a turn ends, and what differs from it at the next
 * request is what was done by hand in between. Not kept across a reload:
 * a chat opened fresh starts from what is on the bench.
 */
const seen = new Map<string, Doc>()

/** What has been changed by hand in a chat's build since its agent last looked. */
export function editsSince(chatId: string | null | undefined): string[] {
  if (!chatId) return []
  const now = useDoc.getState().doc
  const was = seen.get(chatId)
  if (!was) {
    seen.set(chatId, now)
    return []
  }
  return describeEdits(was, now)
}

/*
 * Which chat's build is on the bench.
 *
 * A chat files the bench as its build only when the bench is its own: it
 * was opened from that chat, or that chat's turn built on it. Without this
 * a chat shown beside a bench it did not fill (an empty one after a reload,
 * say) filed that bench over the build it had made, and coming back to the
 * chat showed nothing built.
 */
let benchFor: string | null = null

const hasParts = (doc: Doc | null | undefined): doc is Doc =>
  !!doc && (doc.order.length > 0 || doc.connectionOrder.length > 0)

/*
 * A chat whose own copy of its build is gone — overwritten by the bug above,
 * or dropped when the browser ran out of room — still has it in Your builds.
 * Fetch it from there, if nobody has started building in the meantime.
 */
async function recoverBuild(chatId: string, projectId: string): Promise<void> {
  const rec = await projects.load(projectId).catch(() => null)
  if (!hasParts(rec?.doc)) return
  const s = useDrafter.getState()
  if (s.activeId !== chatId || benchFor !== chatId || s.busy || hasParts(useDoc.getState().doc)) return
  useDoc.getState().loadDoc(rec.doc)
  useDoc.getState().requestFrame('all')
  const doc = useDoc.getState().doc
  seen.set(chatId, doc)
  const chats = useDrafter.getState().chats.map((c) => (c.id === chatId ? { ...c, doc } : c))
  useDrafter.setState({ chats })
  persist(chats, useDrafter.getState().activeId)
}

export const useDrafter = create<DrafterState>((set, get) => ({
  open: readOpen(),
  boundProject: null,
  bindProject: (id) => set({ boundProject: id }),
  busy: false,
  staged: [],
  health: null,
  tokens: { prompt: 0, completion: 0 },
  chats: saved.chats,
  // A visit starts on a blank chat; earlier ones stay in the list.
  activeId: null,

  setOpen: (open) => {
    rememberOpen(open)
    set({ open })
    if (open && !get().health) void get().refreshHealth()
  },

  toggle: () => get().setOpen(!get().open),

  refreshHealth: async () => set({ health: await checkHealth() }),

  newChat: (agent = DEFAULT_AGENT) => {
    const now = new Date().toISOString()
    const chat: Chat = {
      id: nextId(),
      title: 'New chat',
      agent,
      entries: [],
      history: [],
      doc: null,
      createdAt: now,
      updatedAt: now,
    }
    /* In the editor the bench is the project's, and a new chat works on it.
       On the dashboard it is the last chat's build, and a new chat starts
       clear rather than building on top of something it never made. */
    if (!get().boundProject && hasParts(useDoc.getState().doc)) useDoc.getState().newDoc()
    benchFor = chat.id
    const chats = [chat, ...get().chats]
    set({ chats, activeId: chat.id })
    persist(chats, chat.id)
    return chat.id
  },

  openChat: (id) => {
    const chat = get().chats.find((c) => c.id === id)
    if (!chat) return
    set({ activeId: id })
    /* The build comes with the conversation. A chat you reopen shows the
       parts it placed, not whatever was last on the bench. */
    if (hasParts(chat.doc)) useDoc.getState().loadDoc(chat.doc)
    else if (!get().boundProject) useDoc.getState().newDoc()
    benchFor = id
    seen.set(id, useDoc.getState().doc)
    persist(get().chats, id)
    if (!hasParts(chat.doc) && chat.projectId && !get().boundProject) void recoverBuild(id, chat.projectId)
  },

  renameChat: (id, title) => {
    const chats = get().chats.map((c) => (c.id === id ? { ...c, title: title.slice(0, 80) } : c))
    set({ chats })
    persist(chats, get().activeId)
  },

  deleteChat: (id) => {
    const chats = get().chats.filter((c) => c.id !== id)
    /* The open chat going takes its build off the bench with it, and leaves
       a fresh chat, not the next one in the list beside a build it never made. */
    const wasOpen = get().activeId === id
    const activeId = wasOpen ? null : get().activeId
    if (wasOpen && benchFor === id) {
      benchFor = null
      if (!get().boundProject) useDoc.getState().newDoc()
    }
    set({ chats, activeId })
    persist(chats, activeId)
  },

  pinChat: (id) => {
    const chats = get().chats.map((c) => (c.id === id ? { ...c, pinned: !c.pinned } : c))
    set({ chats })
    persist(chats, get().activeId)
  },

  restoreChat: (chat) => {
    if (get().chats.some((c) => c.id === chat.id)) return
    const chats = [chat, ...get().chats]
    set({ chats })
    persist(chats, get().activeId)
  },

  setAgent: (agent) => {
    const id = get().activeId
    if (!id) {
      get().newChat(agent)
      return
    }
    const chats = get().chats.map((c) => (c.id === id ? { ...c, agent } : c))
    set({ chats })
    persist(chats, id)
  },

  captureDoc: (id) => {
    const chatId = id ?? get().activeId
    const chat = get().chats.find((c) => c.id === chatId)
    if (!chat) return
    const bound = get().boundProject
    /* Not this chat's bench: filing it would put another build, or none,
       over the one this chat made. In the editor the project says whose. */
    if (benchFor !== chatId && !(bound && chat.projectId === bound)) return
    const doc = useDoc.getState().doc
    const empty = doc.order.length === 0 && doc.connectionOrder.length === 0
    /* Nothing new to keep: the same build, already filed. Opening an old
       chat must not move it to the top of the list. */
    const same = chat.doc !== null && (chat.doc === doc || JSON.stringify(chat.doc) === JSON.stringify(doc))
    if (same && (chat.projectId || empty)) return

    const projectId = chat.projectId ?? bound ?? (empty ? undefined : crypto.randomUUID())
    const chats = get().chats.map((c) =>
      c.id === chatId ? { ...c, doc, projectId, updatedAt: same ? c.updatedAt : new Date().toISOString() } : c,
    )
    set({ chats })
    persist(chats, get().activeId)

    /*
     * And into Your builds. Not from the editor, which saves its own
     * bench on its own timer; here there is nobody else to do it. Named
     * after the chat until somebody names the build.
     */
    if (!bound && projectId && !empty) {
      const named = !doc.name || doc.name === 'Untitled build' ? { ...doc, name: chat.title } : doc
      void projects
        .save(projectId, named)
        .then(() => window.dispatchEvent(new Event(PROJECTS_EVENT)))
        .catch(() => {})
    }
  },

  stage: async (files) => {
    const list = Array.from(files)
    const room = MAX_FILES - get().staged.length
    const add: Attachment[] = []
    const notes: string[] = []
    for (const file of list.slice(0, Math.max(room, 0))) {
      try {
        add.push(await readAttachment(file))
      } catch (err) {
        notes.push(err instanceof Error ? err.message : `${file.name} could not be attached`)
      }
    }
    if (list.length > room) notes.push(`${MAX_FILES} files at a time.`)
    set({ staged: [...get().staged, ...add] })
    for (const text of notes) pushEntry(set, get, { id: nextId(), kind: 'note', text })
  },

  unstage: (name) => set((s) => ({ staged: s.staged.filter((a) => a.name !== name) })),

  send: async (text) => {
    const body = text.trim()
    const staged = get().staged
    if ((!body && !staged.length) || get().busy) return

    /* A message with nowhere to go starts somewhere to go. This is how a
       chat begins from the dashboard: you type, and the chat exists. */
    let chatId = get().activeId
    if (!chatId || !get().chats.some((c) => c.id === chatId)) chatId = get().newChat()
    benchFor = chatId

    const note = (text: string, code?: string): void =>
      pushEntry(set, get, { id: nextId(), kind: 'note', text, code }, chatId)

    /* Checked here rather than on open, because a key can be configured
       while the page is sitting there with the chat already open. */
    let health = get().health
    if (!health) {
      await get().refreshHealth()
      health = get().health
    }
    /*
     * No model: the prepared tour instead. See ai/drafter/demo — the reply
     * is chosen for you, but it runs the real tools against this document,
     * so what it builds is a build.
     */
    const demo = !health?.configured

    /*
     * Images go to a model that can see them, or they do not go.
     *
     * Dropping the picture and saying so loses the picture; sending it to
     * a text model loses the whole turn to an upstream error. The first is
     * a line in the transcript, the second is a bug report.
     */
    const images = staged.filter((a) => a.kind === 'image')
    let model: string | undefined
    let sendImages = true
    if (images.length && !health?.vision) {
      const vm = visionModel(health)
      if (vm) model = vm
      else {
        sendImages = false
        note(
          `The connected model does not read images, so ${images.map((a) => a.name).join(', ')} ` +
            `${images.length === 1 ? 'was' : 'were'} left out. Describe it instead.`,
        )
      }
    }

    /*
     * What the canvas knows that the words do not: which parts are picked
     * out, and what has been changed by hand since the last turn. Sent with
     * the request, so "make this one bigger" has a "this", and the agent is
     * not building on a document that has moved under it.
     */
    const live = useDoc.getState()
    const picked = live.selection.map((id) => live.doc.instances[id]).filter(Boolean)
    const hand = editsSince(chatId)
    const context: string[] = []
    if (hand.length) context.push(`Since your last turn the user edited the build by hand: ${hand.join('; ')}.`)
    if (picked.length) {
      context.push(
        `Selected in the canvas, and what "this" or "these" refers to: ${picked.map((i) => `${i.name} (instanceId ${i.id})`).join(', ')}.`,
      )
    }

    const parts: ContentPart[] = []
    if (body) parts.push({ type: 'text', text: context.length ? `${body}

[${context.join(' ')}]` : body })
    for (const a of staged) {
      if (a.kind === 'text') {
        parts.push({ type: 'text', text: `--- ${a.name}${a.truncated ? ' (truncated)' : ''} ---\n${a.body}` })
      } else if (sendImages) {
        parts.push({ type: 'image_url', image_url: { url: a.body } })
      }
    }

    const chat = get().chats.find((c) => c.id === chatId)
    const ask: Entry = {
      id: nextId(),
      kind: 'ask',
      text: body,
      files: staged,
      before: useDoc.getState().doc,
      historyAt: chat?.history.length ?? 0,
      ...(picked.length ? { about: picked.map((i) => i.name) } : {}),
    }
    const edit: Entry[] = hand.length ? [{ id: nextId(), kind: 'edit', lines: hand }] : []
    const user: ChatMessage = {
      /* A plain string when there is nothing attached: it is what every
         model handles best, and parts are only needed when they are. */
      role: 'user',
      content: parts.length === 1 && parts[0].type === 'text' ? parts[0].text : parts,
    }

    set((s) => ({
      busy: true,
      staged: [],
      chats: s.chats.map((c) =>
        c.id === chatId
          ? {
              ...c,
              title: c.entries.some((e) => e.kind === 'ask') ? c.title : titleFrom(body || staged[0]?.name || ''),
              entries: [...c.entries, ...edit, ask],
              history: [...c.history, user],
              updatedAt: new Date().toISOString(),
            }
          : c,
      ),
    }))

    const agent = get().chats.find((c) => c.id === chatId)?.agent ?? DEFAULT_AGENT
    if (demo) {
      await runDemoTurn(
        (get().chats.find((c) => c.id === chatId)?.entries ?? []).slice(0, -1),
        (draft) => pushEntry(set, get, { ...draft, id: nextId() } as Entry, chatId),
        text,
      )
    }
    const added = demo ? [] : await runTurn(
      get().chats.find((c) => c.id === chatId)?.history ?? [],
      {
        onSay: (text) => pushEntry(set, get, { id: nextId(), kind: 'say', text }, chatId),
        onDid: (line, ok) => pushEntry(set, get, { id: nextId(), kind: 'did', text: line, ok }, chatId),
        onCard: (card) => pushEntry(set, get, { id: nextId(), kind: 'card', card }, chatId),
        onError: (text, code) => pushEntry(set, get, { id: nextId(), kind: 'note', text, code }, chatId),
        onAccount: (a) => useAccount.getState().merge(a),
        onUsage: (prompt, completion) =>
          set((s) => ({
            tokens: { prompt: s.tokens.prompt + prompt, completion: s.tokens.completion + completion },
          })),
      },
      { model, agent },
    )

    /*
     * A turn that changed the build ends by showing it. The prepared tour
     * places its own; for a model's turn this is how what it built appears
     * in the conversation without a trip to the workspace.
     */
    if (!demo && useDoc.getState().doc !== ask.before && useDoc.getState().doc.order.length) {
      pushEntry(set, get, { id: nextId(), kind: 'card', card: { kind: 'preview' } }, chatId)
    }

    const chats = get().chats.map((c) =>
      c.id === chatId
        ? {
            ...c,
            history: [...c.history, ...added],
            /* The build, as the turn left it. */
            doc: useDoc.getState().doc,
            updatedAt: new Date().toISOString(),
          }
        : c,
    )
    set({ busy: false, chats })
    if (chatId) seen.set(chatId, useDoc.getState().doc)
    persist(chats, get().activeId)
  },

  setShot: (entryId, shot) => {
    const owner = get().chats.find((c) => c.entries.some((e) => e.id === entryId))
    if (owner?.projectId) {
      setThumb(owner.projectId, shot)
      window.dispatchEvent(new Event(PROJECTS_EVENT))
    }
    const chats = get().chats.map((c) =>
      c.entries.some((e) => e.id === entryId)
        ? {
            ...c,
            entries: c.entries.map((e) =>
              e.id === entryId && e.kind === 'card' && e.card.kind === 'preview'
                ? { ...e, card: { ...e.card, shot } }
                : e,
            ),
          }
        : c,
    )
    set({ chats })
    persist(chats, get().activeId)
  },

  revert: (entryId) => {
    const chatId = get().activeId
    const chat = get().chats.find((c) => c.id === chatId)
    if (!chat) return
    const at = chat.entries.findIndex((e) => e.id === entryId)
    const entry = chat.entries[at]
    if (at < 0 || entry?.kind !== 'ask') return
    /* Through loadDoc, so it lands on the undo stack like any other edit:
       reverting an agent's work is itself undoable. A chat restored from a
       previous session has no snapshot — see `persist` — so there is
       nothing to put back and the transcript is left alone. */
    if (!entry.before) return
    useDoc.getState().loadDoc(entry.before)
    if (chatId) seen.set(chatId, useDoc.getState().doc)
    /*
     * The transcript is cut back with the document.
     *
     * Leaving the lines up would describe parts that are no longer there,
     * and leaving the model's history would have it build the next request
     * on a document that has been rolled out from under it.
     */
    const chats = get().chats.map((c) =>
      c.id === chatId
        ? { ...c, entries: c.entries.slice(0, at), history: c.history.slice(0, entry.historyAt), doc: entry.before ?? null }
        : c,
    )
    set({ chats })
    persist(chats, chatId)
  },

  clear: () => {
    const chatId = get().activeId
    const chats = get().chats.map((c) =>
      c.id === chatId ? { ...c, entries: [], history: [], title: 'New chat' } : c,
    )
    set({ chats, staged: [], tokens: { prompt: 0, completion: 0 } })
    persist(chats, chatId)
  },
}))

/** Append to a chat's transcript, defaulting to the one in front of you. */
function pushEntry(
  set: (fn: (s: DrafterState) => Partial<DrafterState>) => void,
  get: () => DrafterState,
  entry: Entry,
  chatId?: string | null,
): void {
  const id = chatId ?? get().activeId
  if (!id) return
  set((s) => ({
    chats: s.chats.map((c) => (c.id === id ? { ...c, entries: [...c.entries, entry] } : c)),
  }))
}

/* ------------------------------------------------------------------ */
/* Reading it                                                          */
/* ------------------------------------------------------------------ */

/** The chat in front of you, or nothing if none has been started. */
export const activeChat = (s: DrafterState): Chat | null =>
  s.chats.find((c) => c.id === s.activeId) ?? null

/** Chats, newest first. */
export const byRecent = (chats: Chat[]): Chat[] =>
  [...chats].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))

export { agentOf }
export type { AgentId }
