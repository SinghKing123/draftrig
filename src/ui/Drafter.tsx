/**
 * The conversation, in the editor.
 *
 * A column, like the bill of materials, rather than a window floating over
 * the bench. It is not an overlay because its output is not a message: it
 * places parts and runs wires in the viewport beside it, and you have to
 * be able to watch that happen. A panel that covers the thing it is
 * editing makes you close it to see what it did.
 *
 * It is the same chat the dashboard shows — see state/drafter. Start one
 * there, open the workspace, and this panel is where it carries on.
 */

import { CreditsMeter, PlansDialog } from '@/ui/Credits'
import { useEffect, useRef, useState } from 'react'
import { activeChat, useDrafter, type Entry } from '@/state/drafter'
import { AGENT_LIST, agentOf } from '@/ai/drafter/agents'
import { Transcript } from '@/ui/Transcript'
import { IconClip, IconPencil, IconPlus, IconSend, IconTrash, IconX } from '@/ui/Icons'
import { useDoc } from '@/state/doc'
import { useBench } from '@/state/bench'

/** One array, so an empty transcript is not a new object every render. */
const EMPTY: Entry[] = []

/* ------------------------------------------------------------------ */
/* The tab on the edge                                                 */
/* ------------------------------------------------------------------ */

export function DrafterTab() {
  const open = useDrafter((s) => s.open)
  const toggle = useDrafter((s) => s.toggle)

  return (
    <button
      className="drafter-tab"
      data-open={open}
      onClick={toggle}
      title={open ? 'Close the chat' : 'Open the chat'}
      aria-expanded={open}
    >
      <IconPencil size={13} />
      <span>Drafter</span>
    </button>
  )
}

/* ------------------------------------------------------------------ */
/* The composer                                                        */
/* ------------------------------------------------------------------ */

/**
 * Where a request is typed. Shared with the dashboard, which is the same
 * composer at a larger size.
 */
export function Composer({
  placeholder, autoFocus, tools, grow,
}: {
  placeholder: string
  autoFocus?: boolean
  /** Controls the page wants beside Attach: the dashboard's agent picker. */
  tools?: React.ReactNode
  /** Let the field grow with what is typed, up to a few lines. */
  grow?: boolean
}) {
  const busy = useDrafter((s) => s.busy)
  const staged = useDrafter((s) => s.staged)
  const send = useDrafter((s) => s.send)
  const stage = useDrafter((s) => s.stage)
  const unstage = useDrafter((s) => s.unstage)
  const [draft, setDraft] = useState('')
  const files = useRef<HTMLInputElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  /* What is picked in the canvas goes with the request, and is shown so. */
  const selection = useDoc((s) => s.selection)
  const instances = useDoc((s) => s.doc.instances)
  const picked = selection.map((id) => instances[id]).filter(Boolean)

  /* The canvas offering words: "fix this", "explain that". Written here to
     be read and sent, not sent for you. */
  const offer = useBench((s) => s.offer)
  useEffect(() => {
    if (!offer) return
    setDraft(offer.text)
    field.current?.focus()
  }, [offer])

  useEffect(() => {
    const el = field.current
    if (!grow || !el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`
  }, [draft, grow])

  /* Sent while Drafter is still working: held, and sent the moment it is done. */
  const [queued, setQueued] = useState(false)
  const submit = (): void => {
    if (!draft.trim() && !staged.length) return
    if (busy) {
      setQueued(true)
      return
    }
    setQueued(false)
    const text = draft
    setDraft('')
    void send(text)
  }
  useEffect(() => {
    if (!busy && queued) submit()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, queued])

  return (
    <>
      {staged.length ? (
        <ul className="dft-staged">
          {staged.map((a) => (
            <li key={a.name}>
              <span>{a.name}</span>
              <button className="btn ghost icon" onClick={() => unstage(a.name)} aria-label={`Remove ${a.name}`}>
                <IconX size={10} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {picked.length ? (
        <ul className="dft-about" aria-label="Selected in the canvas">
          {picked.slice(0, 4).map((inst) => (
            <li key={inst.id}>
              <i />
              <span>{inst.name}</span>
              <button type="button" onClick={() => useDoc.getState().toggleSelect(inst.id)} aria-label={`Leave ${inst.name} out`}>
                <IconX size={9} />
              </button>
            </li>
          ))}
          {picked.length > 4 ? <li><span>{picked.length - 4} more</span></li> : null}
        </ul>
      ) : null}
      <form
        className="dft-compose"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <textarea
          ref={field}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            /* Enter sends, shift-enter breaks the line. The request is
               usually one line, and reaching for a button to send one line
               is the thing that makes a composer feel slow. */
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              submit()
            }
          }}
          placeholder={placeholder}
          rows={2}
          spellCheck={false}
          /* The next request can be written while this one is worked on;
             only sending waits. Enter does nothing until Drafter is done,
             and what was typed stays. */
          aria-busy={busy}
          autoFocus={autoFocus}
        />
        <div className="dft-actions">
          <button
            type="button"
            className="btn ghost icon"
            onClick={() => files.current?.click()}
            title="Attach a netlist, a bill of materials, a sketch or a photograph"
            aria-label="Attach a file"
          >
            <IconClip size={13} />
          </button>
          {tools}
          <span className="dft-hint">{queued ? 'Sends when Drafter is done' : busy ? '⏎ sends after this' : '⏎ send'}</span>
          <button
            className="btn primary icon"
            type="submit"
            disabled={queued || (!draft.trim() && !staged.length)}
            aria-label={busy ? 'Send when Drafter is done' : 'Send'}
          >
            <IconSend size={13} />
          </button>
        </div>
        <input
          ref={files}
          type="file"
          multiple
          accept="image/*,text/*,.json,.csv,.net,.cir,.sp,.ino,.md,.drf"
          style={{ display: 'none' }}
          onChange={(e) => {
            const picked = e.target.files
            if (picked?.length) void stage(picked)
            e.target.value = ''
          }}
        />
      </form>
    </>
  )
}

/* ------------------------------------------------------------------ */
/* The panel                                                           */
/* ------------------------------------------------------------------ */

export function DrafterPanel() {
  const open = useDrafter((s) => s.open)
  const busy = useDrafter((s) => s.busy)
  const chat = useDrafter(activeChat)
  const entries = chat?.entries ?? EMPTY
  const agent = agentOf(chat?.agent)
  const health = useDrafter((s) => s.health)
  const setOpen = useDrafter((s) => s.setOpen)
  const send = useDrafter((s) => s.send)
  const clear = useDrafter((s) => s.clear)
  const setAgent = useDrafter((s) => s.setAgent)
  const newChat = useDrafter((s) => s.newChat)
  const refreshHealth = useDrafter((s) => s.refreshHealth)
  const log = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open && !health) void refreshHealth()
  }, [open, health, refreshHealth])

  /* Follow the work. A transcript that stays where it was while parts are
     being placed hides the thing you opened the panel to watch. */
  useEffect(() => {
    const el = log.current
    if (el) el.scrollTop = el.scrollHeight
  }, [entries.length, busy])

  if (!open) return null

  /* Not `.panel`: on a phone that class is what turns a column into one of
     the two sheets the bottom bar switches between, and this is opened
     from its own button on that bar instead. */
  return (
    <section className="drafter-panel" aria-label="Chat">
      <header className="dft-head">
        <div>
          {/* The agent is a control, not a label: it is the one decision
              that changes what the panel can do. */}
          <select
            className="dft-agent"
            value={agent.id}
            onChange={(e) => setAgent(e.target.value as typeof agent.id)}
            disabled={busy}
            aria-label="Agent"
          >
            {AGENT_LIST.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
          <p>{busy ? 'Working' : health && !health.configured ? 'Prepared demo' : agent.blurb}</p>
        </div>
        {health?.configured ? <CreditsMeter compact /> : null}
        {entries.length ? (
          <>
            <button className="btn ghost icon" onClick={() => newChat(agent.id)} title="New chat" disabled={busy}>
              <IconPlus size={13} />
            </button>
            <button className="btn ghost icon" onClick={clear} title="Clear this chat" disabled={busy}>
              <IconTrash size={13} />
            </button>
          </>
        ) : null}
        <button className="btn ghost icon" onClick={() => setOpen(false)} title="Close" aria-label="Close the chat">
          <IconX size={13} />
        </button>
      </header>
      <PlansDialog />

      <div className="dft-log" ref={log}>
        {entries.length === 0 && !busy ? (
          <div className="dft-openers">
            <p className="dft-openers-head">
              {agent.name} {agent.blurb.toLowerCase()}, by editing the document open here.
            </p>
            {agent.openers.map((o) => (
              <button key={o} className="dft-opener" onClick={() => void send(o)}>
                {o}
              </button>
            ))}
          </div>
        ) : (
          <Transcript entries={entries} busy={busy} />
        )}
      </div>

      <Composer placeholder="Describe the build, or ask about this one" />
    </section>
  )
}
