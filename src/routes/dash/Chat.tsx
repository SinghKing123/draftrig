/**
 * The dashboard, as a conversation.
 *
 * What you meet when you open Draftrig is a place to say what you want
 * built. The files are still here — two rows down the sidebar — but the
 * front of the product is the request, because the product is something
 * that builds from one.
 *
 * Two pieces live in this file and both are loaded lazily by the
 * dashboard: the sidebar's list of chats, and the conversation itself.
 * They are apart from `Dashboard.tsx` because the conversation store
 * reaches the tools, and the tools reach the part builder and the solver.
 * A phone's dashboard does not start chats that edit builds, so it never
 * asks for this file and never downloads what is behind it.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { activeChat, byRecent, useDrafter, type Chat, type Entry } from '@/state/drafter'
import { AGENT_LIST, agentOf } from '@/ai/drafter/agents'
import { STARTERS } from '@/io/starters'
import { Transcript } from '@/ui/Transcript'
import { Composer } from '@/ui/Drafter'
import { BuildCanvas } from '@/ui/BuildCanvas'
import { snapshot } from '@/ui/BuildPreview'
import { useDoc } from '@/state/doc'
import { setThumb } from '@/cloud/thumbs'
import { LogoMark } from '@/ui/Logo'
import { displayName, useAuth } from '@/auth/AuthProvider'
import {
  IconArrowDown, IconBoard, IconBox, IconCheck, IconChevron, IconChip, IconCompose, IconMore,
  IconPencil, IconPin, IconTrash,
} from '@/ui/Icons'

const EMPTY: Entry[] = []

const AGENT_ICON = { drafter: IconPencil, board: IconBoard, firmware: IconChip, buyer: IconBox } as const

/** Templates offered on the empty page: one of each kind of thing. */
const SHELF = ['motion-simulator', 'cnc-router', 'quadcopter', 'home-theatre']

/* ------------------------------------------------------------------ */
/* A menu that closes itself                                            */
/* ------------------------------------------------------------------ */

function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close()
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('mousedown', down)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('mousedown', down)
      window.removeEventListener('keydown', key)
    }
  }, [open, close])
  return ref
}

/* ------------------------------------------------------------------ */
/* The sidebar                                                          */
/* ------------------------------------------------------------------ */

/** Chats under the headings people already read a history by. */
function grouped(chats: Chat[]): { label: string; chats: Chat[] }[] {
  const day = 86_400_000
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const today = start.getTime()
  const out = [
    { label: 'Pinned', chats: [] as Chat[] },
    { label: 'Today', chats: [] as Chat[] },
    { label: 'Yesterday', chats: [] as Chat[] },
    { label: 'Previous 7 days', chats: [] as Chat[] },
    { label: 'Older', chats: [] as Chat[] },
  ]
  for (const c of byRecent(chats)) {
    if (!c.entries.length) continue
    const t = new Date(c.updatedAt).getTime()
    const at = c.pinned ? 0 : t >= today ? 1 : t >= today - day ? 2 : t >= today - 7 * day ? 3 : 4
    out[at].chats.push(c)
  }
  return out.filter((g) => g.chats.length)
}

export function ChatRail({
  onGo, current, nav,
}: {
  onGo: () => void
  current: boolean
  /** The dashboard's own rows, drawn between New chat and the history. */
  nav?: React.ReactNode
}) {
  const chats = useDrafter((s) => s.chats)
  const activeId = useDrafter((s) => s.activeId)
  const busy = useDrafter((s) => s.busy)
  const active = useDrafter(activeChat)
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [gone, setGone] = useState<Chat | null>(null)
  const menuRef = useDismiss(Boolean(menu), () => setMenu(null))

  const start = (): void => {
    if (busy) return
    /* An empty chat is already a new chat. Pressing New on one should not
       leave a trail of blank conversations down the sidebar. */
    if (!active || active.entries.length) useDrafter.getState().newChat(active?.agent)
    onGo()
    window.setTimeout(() => document.querySelector<HTMLTextAreaElement>('.chat-box textarea')?.focus(), 60)
  }

  /* Ctrl+Shift+O, from anywhere on the dashboard. */
  const startRef = useRef(start)
  startRef.current = start
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        startRef.current()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  /* A deleted chat can be had back for a few seconds. */
  useEffect(() => {
    if (!gone) return
    const id = window.setTimeout(() => setGone(null), 6000)
    return () => window.clearTimeout(id)
  }, [gone])

  const target = menu ? chats.find((c) => c.id === menu.id) : undefined

  return (
    <>
      <button className="drail-item" onClick={start} disabled={busy}>
        <IconCompose size={15} />
        <span>New chat</span>
        <kbd>Ctrl ⇧ O</kbd>
      </button>
      {nav}

      <div className="drail-chats">
        {grouped(chats).map((g) => (
          <div key={g.label} className="drail-group">
            <p className="drail-head">{g.label}</p>
            {g.chats.map((c) => (
              <div key={c.id} className="drail-chat" data-on={current && c.id === activeId} data-menu={menu?.id === c.id}>
                {renaming === c.id ? (
                  <input
                    autoFocus
                    defaultValue={c.title}
                    aria-label="Chat name"
                    onFocus={(e) => e.target.select()}
                    onBlur={(e) => {
                      const next = e.target.value.trim()
                      if (next && next !== c.title) useDrafter.getState().renameChat(c.id, next)
                      setRenaming(null)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                      if (e.key === 'Escape') setRenaming(null)
                    }}
                  />
                ) : (
                  <>
                    <button
                      className="drail-chat-name"
                      onClick={() => {
                        useDrafter.getState().openChat(c.id)
                        onGo()
                      }}
                      onDoubleClick={() => setRenaming(c.id)}
                      disabled={busy}
                      title={c.title}
                    >
                      {c.title}
                    </button>
                    <button
                      className="drail-chat-more"
                      aria-label={`Options for ${c.title}`}
                      onClick={(e) => {
                        const r = e.currentTarget.getBoundingClientRect()
                        setMenu({ id: c.id, x: r.left, y: r.bottom + 4 })
                      }}
                    >
                      <IconMore size={14} />
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>

      {menu && target ? (
        <div
          className="dmenu"
          ref={menuRef}
          role="menu"
          style={{ left: menu.x, top: Math.min(menu.y, window.innerHeight - 140) }}
        >
          <button
            onClick={() => {
              setRenaming(target.id)
              setMenu(null)
            }}
          >
            <IconPencil size={13} /> Rename
          </button>
          <button
            onClick={() => {
              useDrafter.getState().pinChat(target.id)
              setMenu(null)
            }}
          >
            <IconPin size={13} /> {target.pinned ? 'Unpin' : 'Pin'}
          </button>
          <button
            className="danger"
            disabled={busy}
            onClick={() => {
              setGone(target)
              useDrafter.getState().deleteChat(target.id)
              setMenu(null)
            }}
          >
            <IconTrash size={13} /> Delete
          </button>
        </div>
      ) : null}

      {gone ? (
        <div className="dtoast" role="status">
          Chat deleted
          <button
            onClick={() => {
              useDrafter.getState().restoreChat(gone)
              setGone(null)
            }}
          >
            Undo
          </button>
        </div>
      ) : null}
    </>
  )
}

/* ------------------------------------------------------------------ */
/* Who is being asked                                                   */
/* ------------------------------------------------------------------ */

function AgentPicker() {
  const chat = useDrafter(activeChat)
  const busy = useDrafter((s) => s.busy)
  const agent = agentOf(chat?.agent)
  const [open, setOpen] = useState(false)
  const ref = useDismiss(open, () => setOpen(false))
  const Icon = AGENT_ICON[agent.id]

  return (
    <div className="apick" ref={ref}>
      <button
        type="button"
        className="apick-btn"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={busy}
      >
        <Icon size={13} /> {agent.name} <IconChevron size={10} />
      </button>
      {open ? (
        <div className="apick-list" role="menu">
          {AGENT_LIST.map((a) => {
            const I = AGENT_ICON[a.id]
            return (
              <button
                type="button"
                key={a.id}
                role="menuitemradio"
                aria-checked={a.id === agent.id}
                onClick={() => {
                  useDrafter.getState().setAgent(a.id)
                  setOpen(false)
                }}
              >
                <I size={15} />
                <span>
                  <b>{a.name}</b>
                  <small>{a.blurb}</small>
                </span>
                {a.id === agent.id ? <IconCheck size={14} /> : null}
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* The conversation                                                     */
/* ------------------------------------------------------------------ */

/** The time of day, and who it is said to. */
function greeting(name: string): string {
  const h = new Date().getHours()
  const part = h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
  return name ? `${part}, ${name}` : part
}

const SPLIT_KEY = 'draftrig.dash.split.v1'

function savedSplit(): number {
  try {
    const v = Number(localStorage.getItem(SPLIT_KEY))
    return v >= 0.3 && v <= 0.72 ? v : 0.56
  } catch {
    return 0.56
  }
}

export function ChatView() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const chat = useDrafter(activeChat)
  const busy = useDrafter((s) => s.busy)
  const health = useDrafter((s) => s.health)
  const send = useDrafter((s) => s.send)
  const refreshHealth = useDrafter((s) => s.refreshHealth)
  const entries = chat?.entries ?? EMPTY
  const agent = agentOf(chat?.agent)
  const log = useRef<HTMLDivElement>(null)
  const split = useRef<HTMLDivElement>(null)
  /* The build, beside the conversation. Open, it is the one 3D view; the
     cards in the transcript fold to a line while it is. */
  const [pane, setPane] = useState(false)
  const [share, setShare] = useState(savedSplit)
  const [away, setAway] = useState(false)
  const [naming, setNaming] = useState(false)
  const built = entries.filter((e) => e.kind === 'card' && e.card.kind === 'preview').length
  /* While a turn is running the build is the live document, and it is
     shown as it goes together rather than once the turn is over. */
  const growing = useDoc((s) => s.doc.order.length)
  const live = busy && growing > 0
  const hasBuild = Boolean(chat?.doc?.order.length) || built > 0 || live

  /* The canvas comes forward when something is built, and only then: it
     has nothing to show before, and a build you cannot see is no build. */
  useEffect(() => {
    if (built || live) setPane(true)
  }, [built, live, chat?.id])
  useEffect(() => {
    if (!hasBuild) setPane(false)
  }, [hasBuild])

  useEffect(() => {
    if (!health) void refreshHealth()
  }, [health, refreshHealth])

  /*
   * The transcript follows the conversation while you are at the end of
   * it, and leaves you alone when you have scrolled back to read: then a
   * button offers the way down instead.
   */
  const asks = entries.filter((e) => e.kind === 'ask').length
  useLayoutEffect(() => {
    const el = log.current
    if (el) el.scrollTop = el.scrollHeight
  }, [asks, chat?.id])
  useEffect(() => {
    const el = log.current
    if (el && !away) el.scrollTop = el.scrollHeight
  }, [entries.length, busy, away])

  const toEnd = (): void => {
    const el = log.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }

  /*
   * What the chat has made is kept as it changes — a slider moved in the
   * transcript is a change to the build like any other — and a chat from
   * before builds were filed gets filed when it is opened. A moment after
   * the last change rather than on every one, so dragging a slider is one
   * save.
   */
  const doc = useDoc((s) => s.doc)
  useEffect(() => {
    if (busy || !chat || !chat.entries.length) return
    const id = window.setTimeout(() => {
      useDrafter.getState().captureDoc(chat.id)
      const pid = useDrafter.getState().chats.find((c) => c.id === chat.id)?.projectId
      const shot = pid ? snapshot(480) : null
      if (pid && shot) setThumb(pid, shot)
    }, 900)
    return () => window.clearTimeout(id)
  }, [doc, busy, chat?.id, chat?.entries.length])

  /*
   * The same chat, with the bench switched on.
   *
   * Nothing is handed over: the editor reads `?chat=`, puts this chat's
   * build on the bench and opens the panel on this conversation. The
   * build is captured first so that what opens is what the last turn
   * left, including anything a slider in the transcript has changed
   * since.
   */
  const openWorkspace = (): void => {
    if (!chat) return
    useDrafter.getState().captureDoc(chat.id)
    useDrafter.getState().setOpen(true)
    /* The build's own address, so the editor saves to the same project
       the chat has been saving to. */
    const pid = useDrafter.getState().chats.find((c) => c.id === chat.id)?.projectId
    navigate(`/app${pid ? `/${pid}` : ''}?chat=${encodeURIComponent(chat.id)}`)
  }

  /* Dragging the edge between the conversation and the canvas. */
  const drag = (e: React.PointerEvent<HTMLDivElement>): void => {
    const box = split.current?.getBoundingClientRect()
    if (!box) return
    const handle = e.currentTarget
    handle.setPointerCapture(e.pointerId)
    let last = share
    const move = (ev: PointerEvent): void => {
      last = Math.min(0.72, Math.max(0.3, (box.right - ev.clientX) / box.width))
      setShare(last)
    }
    const up = (): void => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', up)
      try {
        localStorage.setItem(SPLIT_KEY, String(last))
      } catch {
        /* private window: it simply will not be remembered */
      }
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', up)
  }

  const demo = health !== null && !health.configured
  const composer = <Composer placeholder={entries.length ? `Reply to ${agent.name}` : 'Describe what you want to build'} tools={<AgentPicker />} grow autoFocus={!entries.length} />

  /* -------- nothing asked yet -------- */
  if (!entries.length && !busy) {
    return (
      <div className="chat chat-start">
        <div className="chat-start-in">
          <div className="chat-hello">
            <LogoMark size={34} className="only-light" />
            <LogoMark size={34} onDark className="only-dark" />
            <h1>{greeting(user ? displayName(user).split(' ')[0] : '')}</h1>
          </div>

          <div className="chat-box">{composer}</div>

          <div className="chat-ideas">
            {agent.openers.map((o) => (
              <button key={o} onClick={() => void send(o)}>
                <span>{o}</span>
                <IconArrowDown size={13} />
              </button>
            ))}
          </div>

          <div className="chat-shelf">
            <header>
              <p>Templates</p>
              <button onClick={() => navigate('/projects?s=templates')}>
                Browse all <IconChevron size={10} />
              </button>
            </header>
            <div>
              {SHELF.map((id) => {
                const s = STARTERS.find((x) => x.id === id)
                if (!s) return null
                return (
                  <button key={id} onClick={() => navigate(`/app?start=${id}`)}>
                    <img src={`/thumbs/${id}.jpg`} alt="" loading="lazy" width={1280} height={800} />
                    <span>{s.title}</span>
                    <small>{s.kind === 'circuit' ? 'Circuit' : 'Fabrication'}</small>
                  </button>
                )
              })}
            </div>
          </div>

          {demo ? <p className="chat-demo">Drafter is not connected on this site yet. Replies follow a prepared tour.</p> : null}
        </div>
      </div>
    )
  }

  /* -------- a conversation -------- */
  return (
    <div className="chat">
      <header className="chat-head">
        {naming && chat ? (
          <input
            className="chat-name"
            autoFocus
            defaultValue={chat.title}
            aria-label="Chat name"
            onFocus={(e) => e.target.select()}
            onBlur={(e) => {
              const next = e.target.value.trim()
              if (next && next !== chat.title) useDrafter.getState().renameChat(chat.id, next)
              setNaming(false)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              if (e.key === 'Escape') setNaming(false)
            }}
          />
        ) : (
          <button className="chat-title" onClick={() => setNaming(true)} title="Rename">
            {chat?.title ?? 'New chat'}
          </button>
        )}
        <span className="chat-meta">
          {agent.name}
          {demo ? ' · demo' : ''}
          {chat?.projectId && hasBuild ? ' · Saved to Your builds' : ''}
        </span>
        <div className="chat-head-acts">
          {hasBuild ? (
            <>
              <button className="chat-act" data-on={pane} onClick={() => setPane((p) => !p)}>
                <IconBoard size={14} /> Canvas
              </button>
              {pane ? null : (
                <button className="chat-act" onClick={openWorkspace}>
                  <IconPencil size={13} /> Full editor
                </button>
              )}
            </>
          ) : null}
        </div>
      </header>

      <div
        className="chat-split"
        ref={split}
        data-pane={pane}
        style={{ '--cv': share } as React.CSSProperties}
      >
        <div className="chat-main">
          <div
            className="chat-log"
            ref={log}
            onScroll={(e) => {
              const el = e.currentTarget
              setAway(el.scrollHeight - el.scrollTop - el.clientHeight > 120)
            }}
          >
            <div className="chat-col">
              <Transcript
                entries={entries}
                busy={busy}
                preview={{ paneOpen: pane, openPane: () => setPane(true) }}
              />
            </div>
          </div>

          <div className="chat-foot">
            {away ? (
              <button className="chat-down" onClick={toEnd} aria-label="Jump to the latest">
                <IconArrowDown size={14} />
              </button>
            ) : null}
            <div className="chat-col chat-box">{composer}</div>
          </div>
        </div>
        {pane ? (
          <>
            <div
              className="chat-grip"
              onPointerDown={drag}
              onDoubleClick={() => setShare(0.56)}
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize the canvas"
            />
            <BuildCanvas onClose={() => setPane(false)} onEdit={openWorkspace} />
          </>
        ) : null}
      </div>
    </div>
  )
}
