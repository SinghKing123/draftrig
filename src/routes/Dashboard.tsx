import { CreditsMeter, PlanCard, PlansDialog } from '@/ui/Credits'
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { BRAND, pageTitle } from '@/brand'
import { Wordmark, LogoMark } from '@/ui/Logo'
import { SITE_THEME_KEY } from '@/state/siteTheme'
import {
  IconBox, IconChevron, IconCopy, IconDesktop, IconGrid, IconList, IconMoon, IconPanel, IconPencil,
  IconPlus, IconSearch, IconSpark, IconSun, IconTrash, IconX,
} from '@/ui/Icons'
import { displayName, initials, useAuth } from '@/auth/AuthProvider'
import { devUserOn } from '@/auth/devUser'
import { newProjectId, projects, type ProjectSummary } from '@/cloud/projects'
import { getThumb, removeThumb, setThumb } from '@/cloud/thumbs'
import { STARTERS, type Starter } from '@/io/starters'
import { StartPanel } from '@/ui/StartPanel'
import { AI_ENABLED } from '@/ai/assistant'
import { isPhone } from '@/ui/device'
import { useAccount } from '@/state/account'

/**
 * The dashboard.
 *
 * Shaped like every other place you keep work: a rail of sections down the
 * left, a search across the top, templates to start from and the things you
 * have already made underneath. That shape is worth copying because people
 * already know it — nobody has to be taught where their files are.
 *
 * Three sections, and they are genuinely different. Home is for getting back
 * to work: the last few builds and a row of templates. Builds is the whole
 * list, with the search and sort that only matter once there is more than a
 * screenful. Templates is the gallery.
 */

/*
 * The conversation, and the rail's list of them.
 *
 * Lazy, and never asked for on a phone: behind this import are the tools
 * an agent edits a build with, and behind those the part builder and the
 * solver. A phone reads builds as a sheet and does not edit them, so its
 * dashboard is the files and the templates, as it was.
 */
const ChatView = lazy(() => import('./dash/Chat').then((m) => ({ default: m.ChatView })))
const ChatRail = lazy(() => import('./dash/Chat').then((m) => ({ default: m.ChatRail })))

const Palette = lazy(() => import('./dash/Palette'))

/** Light, dark, or whatever the machine is set to. */
type Theme = 'light' | 'dark' | 'system'
/* Shared with the front page, so a choice made on either holds on both. */
const THEME_KEY = SITE_THEME_KEY
const RAIL_KEY = 'draftrig.dash.rail.v1'
const THEMES: { id: Theme; label: string; icon: typeof IconBox }[] = [
  { id: 'light', label: 'Light', icon: IconSun },
  { id: 'dark', label: 'Dark', icon: IconMoon },
  { id: 'system', label: 'System', icon: IconDesktop },
]

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* private window: it simply will not be remembered */
  }
}

type Section = 'chat' | 'home' | 'builds' | 'templates' | 'account'

const SECTIONS: { id: Section; label: string; icon: typeof IconBox }[] = [
  { id: 'home', label: 'Home', icon: IconSpark },
  { id: 'builds', label: 'Your builds', icon: IconBox },
  { id: 'templates', label: 'Templates', icon: IconGrid },
]

/** How the build list is ordered. */
type Sort = 'recent' | 'name' | 'size'
const SORTS: { id: Sort; label: string }[] = [
  { id: 'recent', label: 'Last opened' },
  { id: 'name', label: 'Name' },
  { id: 'size', label: 'Parts' },
]

type Layout = 'grid' | 'list'
const LAYOUT_KEY = 'draftrig.dash.layout.v1'

function ago(iso: string): string {
  const secs = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (secs < 60) return 'just now'
  if (secs < 3600) return `${Math.floor(secs / 60)} min ago`
  if (secs < 86400) return `${Math.floor(secs / 3600)} h ago`
  if (secs < 604800) return `${Math.floor(secs / 86400)} d ago`
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

/**
 * Rank a template against what was typed.
 *
 * Title first, then the blurb, then the tags, so "arduino" finds the
 * microcontroller templates even though none of them has the word in its
 * name. Every word has to land somewhere, so two words narrow rather than
 * widen.
 */
function score(s: Starter, q: string): number {
  if (!q) return 1
  let total = 0
  for (const n of q.toLowerCase().split(/\s+/).filter(Boolean)) {
    const title = s.title.toLowerCase()
    if (title.startsWith(n)) total += 6
    else if (title.includes(n)) total += 4
    else if (s.tags.some((t) => t.startsWith(n))) total += 3
    else if (s.blurb.toLowerCase().includes(n)) total += 2
    else if (s.tags.some((t) => t.includes(n))) total += 1
    else return 0
  }
  return total
}

/* ------------------------------------------------------------------ */
/* Pieces                                                              */
/* ------------------------------------------------------------------ */

function TemplateCard({ s, onOpen }: { s: Starter; onOpen: (id: string) => void }) {
  return (
    <button className="tcard" onClick={() => onOpen(s.id)}>
      <span className="tcard-shot">
        <img src={`/thumbs/${s.id}.jpg`} alt="" loading="lazy" width={1280} height={800} />
      </span>
      <span className="tcard-name">{s.title}</span>
      <span className="tcard-kind">{s.kind === 'circuit' ? 'Circuit' : 'Fabrication'}</span>
    </button>
  )
}

/**
 * The row of actions on a build.
 *
 * A menu rather than three icons on every card: rename, duplicate and delete
 * are things you do to one build occasionally, and three buttons on every
 * tile is a wall of glyphs over the pictures you are trying to look at.
 */
function CardMenu({
  onRename, onDuplicate, onDelete,
}: { onRename: () => void; onDuplicate: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('mousedown', down)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('mousedown', down)
      window.removeEventListener('keydown', key)
    }
  }, [open])

  const run = (fn: () => void) => (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setOpen(false)
    fn()
  }

  return (
    <div className="card-menu" ref={ref}>
      <button
        className="card-menu-btn"
        aria-label="More"
        aria-expanded={open}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setOpen((o) => !o)
        }}
      >
        <span aria-hidden="true">⋯</span>
      </button>
      {open && (
        <div className="card-menu-list" role="menu">
          <button onClick={run(onRename)}><IconPencil size={12} /> Rename</button>
          <button onClick={run(onDuplicate)}><IconCopy size={12} /> Duplicate</button>
          <button className="danger" onClick={run(onDelete)}><IconTrash size={12} /> Delete</button>
        </div>
      )}
    </div>
  )
}

interface BuildActions {
  rename: (p: ProjectSummary) => void
  duplicate: (p: ProjectSummary) => void
  remove: (p: ProjectSummary) => void
}

function BuildTile({ p, actions }: { p: ProjectSummary; actions: BuildActions }) {
  const shot = getThumb(p.id)
  return (
    <Link className="btile" to={`/app/${p.id}`}>
      <span className="btile-shot">
        {shot ? <img className="cover" src={shot} alt="" loading="lazy" /> : <span className="blank"><LogoMark size={22} /></span>}
      </span>
      <span className="btile-body">
        <span className="btile-name">{p.name}</span>
        <span className="btile-meta">
          {p.parts} part{p.parts === 1 ? '' : 's'} · {ago(p.updatedAt)}
          {p.remote && <em className="btile-sync">Synced</em>}
        </span>
      </span>
      <CardMenu
        onRename={() => actions.rename(p)}
        onDuplicate={() => actions.duplicate(p)}
        onDelete={() => actions.remove(p)}
      />
    </Link>
  )
}

function BuildRow({ p, actions }: { p: ProjectSummary; actions: BuildActions }) {
  const shot = getThumb(p.id)
  return (
    <Link className="brow" to={`/app/${p.id}`}>
      <span className="brow-shot">
        {shot ? <img className="cover" src={shot} alt="" loading="lazy" /> : <span className="blank"><LogoMark size={14} /></span>}
      </span>
      <span className="brow-name">{p.name}</span>
      <span className="brow-parts">{p.parts} part{p.parts === 1 ? '' : 's'}</span>
      <span className="brow-when">{ago(p.updatedAt)}</span>
      <span className="brow-where">{p.remote ? 'Synced' : 'This browser'}</span>
      <CardMenu
        onRename={() => actions.rename(p)}
        onDuplicate={() => actions.duplicate(p)}
        onDelete={() => actions.remove(p)}
      />
    </Link>
  )
}

function BuildList({
  items, layout, actions,
}: { items: ProjectSummary[]; layout: Layout; actions: BuildActions }) {
  if (layout === 'list') {
    return (
      <div className="brows">
        <div className="brow brow-head" aria-hidden="true">
          <span /><span>Name</span><span>Parts</span><span>Opened</span><span>Where</span><span />
        </div>
        {items.map((p) => <BuildRow key={p.id} p={p} actions={actions} />)}
      </div>
    )
  }
  return (
    <div className="btiles">
      {items.map((p) => <BuildTile key={p.id} p={p} actions={actions} />)}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* The page                                                            */
/* ------------------------------------------------------------------ */

export function Dashboard() {
  const { user, enabled, loading, signOut } = useAuth()
  const [items, setItems] = useState<ProjectSummary[] | null>(null)
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()

  /*
   * A phone opens builds as a sheet to read (see routes/BuildSheet), not
   * as an editor. Decided here, ahead of the section, because it decides
   * what the front of the dashboard is: a conversation on a computer, the
   * files on a phone.
   */
  const [phone] = useState(isPhone)
  const front: Section = phone ? 'home' : 'chat'

  /* `?plans` opens the plans dialog: where the desktop program's
     "Get Pro" lands. */
  useEffect(() => {
    if (!params.has('plans')) return
    useAccount.getState().openPlans()
    const rest = new URLSearchParams(params)
    rest.delete('plans')
    setParams(rest, { replace: true })
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const section = (SECTIONS.find((s) => s.id === params.get('s'))?.id
    ?? (params.get('s') === 'account' ? 'account' : front)) as Section
  const go = (s: Section) => setParams(s === front ? {} : { s }, { replace: true })

  const [theme, setTheme] = useState<Theme>(() => {
    const t = stored(THEME_KEY)
    return t === 'light' || t === 'dark' ? t : 'system'
  })
  const [sysDark, setSysDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const on = () => setSysDark(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  const dark = theme === 'dark' || (theme === 'system' && sysDark)
  const chooseTheme = (t: Theme) => {
    setTheme(t)
    store(THEME_KEY, t)
  }

  /* The sidebar starts shut on a narrow window, where it would sit over
     the page, and otherwise wherever it was left. */
  const [rail, setRail] = useState(() => window.innerWidth > 900 && stored(RAIL_KEY) !== 'closed')
  const toggleRail = useCallback(() => {
    setRail((r) => {
      store(RAIL_KEY, r ? 'closed' : 'open')
      return !r
    })
  }, [])
  const [palette, setPalette] = useState(false)
  const [acct, setAcct] = useState(false)
  const acctRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!acct) return
    const down = (e: MouseEvent) => {
      if (acctRef.current && !acctRef.current.contains(e.target as Node)) setAcct(false)
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setAcct(false)
    window.addEventListener('mousedown', down)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('mousedown', down)
      window.removeEventListener('keydown', key)
    }
  }, [acct])

  const [q, setQ] = useState('')
  const [sort, setSort] = useState<Sort>('recent')
  const [kind, setKind] = useState<'all' | 'circuit' | 'build'>('all')
  const [layout, setLayout] = useState<Layout>(() => {
    try {
      return localStorage.getItem(LAYOUT_KEY) === 'list' ? 'list' : 'grid'
    } catch {
      return 'grid'
    }
  })
  const chooseLayout = (l: Layout) => {
    setLayout(l)
    try {
      localStorage.setItem(LAYOUT_KEY, l)
    } catch {
      /* private window: it simply will not be remembered */
    }
  }

  const refresh = useCallback(() => {
    projects.list().then(setItems).catch(() => setItems([]))
  }, [])

  useEffect(() => {
    document.title = pageTitle('Dashboard')
    refresh()
    /* A chat that builds something files it as a build; see state/drafter. */
    window.addEventListener('draftrig:projects', refresh)
    return () => window.removeEventListener('draftrig:projects', refresh)
  }, [refresh])

  // Slash goes to the search box, escape comes back out of it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      const typing = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
      const mod = e.ctrlKey || e.metaKey
      if (mod && !phone && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette((p) => !p)
      } else if (mod && !phone && !e.shiftKey && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        toggleRail()
      } else if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey) {
        const box = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(
          '.dsearch input, .dfind input, .chat-box textarea',
        )
        if (!box) return
        e.preventDefault()
        box.focus()
        box.select()
      } else if (e.key === 'Escape' && typing && el?.closest('.dsearch, .dfind')) {
        ;(el as HTMLInputElement).blur()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [phone, toggleRail])

  const startBlank = () => navigate(`/app/${newProjectId()}`)


  /* A template opens through the editor's own ?start= route rather than being
     built and saved here. It is an example you are looking at, and it becomes
     a build of yours the moment you change it. */
  const openTemplate = (id: string) => navigate(`/app?start=${id}`)

  const actions: BuildActions = {
    rename: async (p) => {
      const next = window.prompt('Name this build', p.name)?.trim()
      if (!next || next === p.name) return
      const rec = await projects.load(p.id)
      if (!rec) return
      await projects.save(p.id, { ...rec.doc, name: next })
      refresh()
    },
    duplicate: async (p) => {
      const rec = await projects.load(p.id)
      if (!rec) return
      const copyId = newProjectId()
      await projects.save(copyId, { ...rec.doc, name: `${p.name} copy` })
      const shot = getThumb(p.id)
      if (shot) setThumb(copyId, shot)
      refresh()
    },
    remove: async (p) => {
      if (!window.confirm(`Delete “${p.name}”? This cannot be undone.`)) return
      await projects.remove(p.id)
      removeThumb(p.id)
      refresh()
    },
  }

  const builds = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const list = (items ?? []).filter((p) => !needle || p.name.toLowerCase().includes(needle))
    const by: Record<Sort, (a: ProjectSummary, b: ProjectSummary) => number> = {
      recent: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
      name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }),
      size: (a, b) => b.parts - a.parts,
    }
    return [...list].sort(by[sort])
  }, [items, q, sort])

  const templates = useMemo(() => {
    return STARTERS
      .filter((s) => kind === 'all' || s.kind === kind)
      .map((s) => ({ s, n: score(s, q) }))
      .filter((x) => x.n > 0)
      .sort((a, b) => b.n - a.n)
      .map((x) => x.s)
  }, [q, kind])

  // Search means something different per section, so it empties on a change.
  const switchTo = (s: Section) => {
    setQ('')
    go(s)
  }

  const recent = (items ?? []).slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

  /*
   * Open to anybody, which it was not.
   *
   * This page used to bounce a signed-out visitor to /signin, on the
   * reasoning that builds live in an account. They do not: projects.ts is
   * local-first and syncs to the cloud when there is somewhere to sync to,
   * so a signed-out visitor has a real list, real templates and a real
   * blank button — everything except durability.
   *
   * It matters more now that this is the front door. "Try Draftrig" landing
   * on a sign-in form is the thing the product principle exists to prevent:
   * the bench is open, and the account is for keeping, not for trying. The
   * ask happens when there is something worth keeping, in SignInWall.
   */
  if (loading) return <div className="root-wait" />

  const find = phone ? null : (
    <label className="dfind">
      <IconSearch size={13} />
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={section === 'templates' ? 'Search templates' : 'Search builds'}
        autoComplete="off"
        spellCheck={false}
        aria-label="Search"
      />
    </label>
  )

  return (
    <div
      className={`dash site ${phone ? 'dash-phone' : 'dash-desk'}`}
      data-theme={dark ? 'dark' : 'light'}
      data-rail={rail ? 'open' : 'closed'}
    >
      {phone && (
        <header className="dtop">
          <Link to="/" state={{ fromApp: true }} className="dtop-brand" aria-label={BRAND.name}>
            <Wordmark size={22} onDark={dark} />
          </Link>

          <label className="dsearch">
            <IconSearch size={14} />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={section === 'templates' ? 'Search templates' : 'Search your builds'}
              autoComplete="off"
              spellCheck={false}
              aria-label="Search"
            />
            {q ? (
              <button className="dsearch-x" onClick={() => setQ('')} aria-label="Clear">
                <IconX size={11} />
              </button>
            ) : null}
          </label>

          <div className="grow" />
          {devUserOn() && <span className="dash-fake">Pretend account</span>}
          <button
            className="dtop-acct"
            onClick={() => switchTo('account')}
            aria-label="Account"
            data-on={section === 'account'}
          >
            <span className="acct-avatar">{user ? initials(user) : '?'}</span>
          </button>
        </header>
      )}

      <div className="dbody">
        {phone ? (
          <nav className="drail" aria-label="Sections">
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                className="drail-item"
                data-on={section === s.id}
                onClick={() => switchTo(s.id)}
              >
                <s.icon size={14} />
                <span>{s.label}</span>
                {s.id === 'builds' && items && <em>{items.length}</em>}
              </button>
            ))}
            <button className="drail-item" data-on={section === 'account'} onClick={() => switchTo('account')}>
              <span className="acct-avatar sm">{user ? initials(user) : '?'}</span>
              <span>{user ? displayName(user) : 'Not signed in'}</span>
            </button>
          </nav>
        ) : (
          <nav className="drail" aria-label="Sidebar">
            <div className="drail-top">
              <Link to="/" state={{ fromApp: true }} aria-label={BRAND.name}>
                <Wordmark size={20} onDark={dark} />
              </Link>
              <button className="dicon" onClick={toggleRail} aria-label="Hide the sidebar" title="Hide sidebar · Ctrl B">
                <IconPanel size={16} />
              </button>
            </div>

            <Suspense fallback={null}>
              <ChatRail
                onGo={() => switchTo('chat')}
                current={section === 'chat'}
                nav={
                  <>
                    <button className="drail-item" onClick={() => setPalette(true)}>
                      <IconSearch size={15} />
                      <span>Search</span>
                      <kbd>Ctrl K</kbd>
                    </button>
                    {SECTIONS.filter((s) => s.id !== 'home').map((s) => (
                      <button
                        key={s.id}
                        className="drail-item"
                        data-on={section === s.id}
                        onClick={() => switchTo(s.id)}
                      >
                        <s.icon size={15} />
                        <span>{s.label}</span>
                        {s.id === 'builds' && items && items.length ? <em>{items.length}</em> : null}
                      </button>
                    ))}
                  </>
                }
              />
            </Suspense>

            <div className="drail-foot" ref={acctRef}>
              <CreditsMeter />
              {acct && (
                <div className="dmenu up" role="menu">
                  <div className="dmenu-id">
                    <b>{user ? displayName(user) : 'Not signed in'}</b>
                    <span>{user ? user.email : 'Builds save in this browser'}</span>
                  </div>
                  <div className="dmenu-seg" role="radiogroup" aria-label="Theme">
                    {THEMES.map((t) => (
                      <button
                        key={t.id}
                        role="radio"
                        aria-checked={theme === t.id}
                        data-on={theme === t.id}
                        onClick={() => chooseTheme(t.id)}
                      >
                        <t.icon size={13} /> {t.label}
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={() => {
                      setAcct(false)
                      switchTo('account')
                    }}
                  >
                    Account
                  </button>
                  {user ? (
                    <button onClick={() => void signOut()}>Sign out</button>
                  ) : enabled ? (
                    <button onClick={() => navigate('/signin')}>Sign in</button>
                  ) : null}
                </div>
              )}
              <button className="drail-item" data-on={section === 'account'} onClick={() => setAcct((a) => !a)}>
                <span className="acct-avatar sm">{user ? initials(user) : '?'}</span>
                <span>{user ? displayName(user) : 'Not signed in'}</span>
                {devUserOn() && <em>Pretend</em>}
              </button>
            </div>
          </nav>
        )}

        {!phone && !rail && (
          <div className="dopen">
            <button className="dicon" onClick={toggleRail} aria-label="Show the sidebar" title="Show sidebar · Ctrl B">
              <IconPanel size={16} />
            </button>
            <button className="dicon" onClick={() => setPalette(true)} aria-label="Search" title="Search · Ctrl K">
              <IconSearch size={15} />
            </button>
          </div>
        )}

        <main className="dmain" data-section={section}>
          {section === 'chat' && (
            <Suspense fallback={<div className="root-wait" />}>
              <ChatView />
            </Suspense>
          )}
          {section === 'home' && (
            <>
              {/*
                * First on the page, above the files.
                *
                * What was here was a row of templates and a list of builds —
                * the shape of a folder. A folder is the right thing to find
                * on your second visit and the wrong thing to meet on your
                * first: it says where your work is kept and nothing about
                * what the thing does.
                */}
              {AI_ENABLED && (
                <StartPanel
                  onBlank={startBlank}
                  onOpenPart={(defId) => navigate(`/app?part=${encodeURIComponent(defId)}`)}
                />
              )}

              <section className="dsec">
                <div className="dsec-head">
                  <h2>Start a new build</h2>
                  <button className="dlink" onClick={() => switchTo('templates')}>
                    All templates <IconChevron size={11} />
                  </button>
                </div>
                <div className="tstrip">
                  {!phone && (
                    <button className="tcard blank" onClick={startBlank}>
                      <span className="tcard-shot"><IconPlus size={22} /></span>
                      <span className="tcard-name">Blank</span>
                      <span className="tcard-kind">Empty bench</span>
                    </button>
                  )}
                  {STARTERS.slice(0, 5).map((s) => (
                    <TemplateCard key={s.id} s={s} onOpen={openTemplate} />
                  ))}
                </div>
              </section>

              <section className="dsec">
                <div className="dsec-head">
                  <h2>Recent</h2>
                  {items && items.length > 4 && (
                    <button className="dlink" onClick={() => switchTo('builds')}>
                      See all <IconChevron size={11} />
                    </button>
                  )}
                </div>
                {items === null ? (
                  <p className="dmuted">Loading…</p>
                ) : items.length === 0 ? (
                  <div className="dempty">
                    <LogoMark size={32} onDark={dark} />
                    <h3>Nothing here yet</h3>
                    <div className="dempty-row">
                      {!phone && <button className="cta primary small" onClick={startBlank}>Start a blank build</button>}
                      <button className="cta ghost small" onClick={() => switchTo('templates')}>Browse templates</button>
                    </div>
                  </div>
                ) : (
                  <BuildList items={recent.slice(0, 8)} layout="grid" actions={actions} />
                )}
              </section>
            </>
          )}

          {section === 'builds' && (
            <section className="dsec">
              <div className="dsec-head">
                <h2>Your builds</h2>
                {find}
                <div className="dseg">
                  {SORTS.map((o) => (
                    <button key={o.id} data-on={sort === o.id} onClick={() => setSort(o.id)}>
                      {o.label}
                    </button>
                  ))}
                </div>
                <div className="dseg icons">
                  <button data-on={layout === 'grid'} onClick={() => chooseLayout('grid')} aria-label="Grid">
                    <IconGrid size={13} />
                  </button>
                  <button data-on={layout === 'list'} onClick={() => chooseLayout('list')} aria-label="List">
                    <IconList size={13} />
                  </button>
                </div>
              </div>

              {items === null ? (
                <p className="dmuted">Loading…</p>
              ) : items.length === 0 ? (
                <div className="dempty">
                  <LogoMark size={32} onDark={dark} />
                  <h3>Nothing here yet</h3>
                  <div className="dempty-row">
                    {!phone && <button className="cta primary small" onClick={startBlank}>Start a blank build</button>}
                    <button className="cta ghost small" onClick={() => switchTo('templates')}>Browse templates</button>
                  </div>
                </div>
              ) : builds.length === 0 ? (
                <p className="dmuted">No build is called “{q}”.</p>
              ) : (
                <BuildList items={builds} layout={layout} actions={actions} />
              )}
            </section>
          )}

          {section === 'templates' && (
            <section className="dsec">
              <div className="dsec-head">
                <h2>Templates</h2>
                {find}
                <div className="dseg">
                  {(['all', 'circuit', 'build'] as const).map((k) => (
                    <button key={k} data-on={kind === k} onClick={() => setKind(k)}>
                      {k === 'all' ? 'Everything' : k === 'circuit' ? 'Circuits' : 'Fabrication'}
                    </button>
                  ))}
                </div>
                <span className="dmuted sm">{templates.length} of {STARTERS.length}</span>
              </div>
              {templates.length === 0 ? (
                <p className="dmuted">No template matches “{q}”.</p>
              ) : (
                <div className="tgrid">
                  {templates.map((s) => <TemplateCard key={s.id} s={s} onOpen={openTemplate} />)}
                </div>
              )}
            </section>
          )}

          {section === 'account' && (
            <section className="dsec narrow">
              <div className="dsec-head"><h2>Account</h2></div>
              <div className="dcard dcard-theme">
                <span>Appearance</span>
                <div className="dseg">
                  {THEMES.map((t) => (
                    <button key={t.id} data-on={theme === t.id} onClick={() => chooseTheme(t.id)}>
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
              {user ? <PlanCard /> : null}
              {user ? (
                <div className="dcard">
                  <div className="dcard-id">
                    <span className="acct-avatar lg">{initials(user)}</span>
                    <div>
                      <b>{displayName(user)}</b>
                      <span>{user.email}</span>
                    </div>
                  </div>
                  <dl className="drows">
                    {devUserOn() && (
                      <div><dt>This account</dt><dd>Pretend, for development</dd></div>
                    )}
                    <div><dt>Builds</dt><dd>{items?.length ?? '—'}</dd></div>
                    <div><dt>In your account</dt><dd>{items?.filter((p) => p.remote).length ?? '—'}</dd></div>
                  </dl>
                  <div className="dcard-row">
                    <button className="cta ghost small" onClick={() => void signOut()}>Sign out</button>
                  </div>
                </div>
              ) : (
                <div className="dcard">
                  <p className="dmuted" style={{ margin: 0 }}>
                    {enabled
                      ? 'Builds save in this browser. Sign in and they follow you between machines.'
                      : 'Accounts are not switched on for this build. Everything saves in this browser.'}
                  </p>
                  {enabled && (
                    <div className="dcard-row">
                      <Link className="cta primary small" to="/signin">Sign in</Link>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}
        </main>
      </div>

      <PlansDialog />
      {palette && !phone && (
        <Suspense fallback={null}>
          <Palette
            builds={items ?? []}
            onClose={() => setPalette(false)}
            onSection={(sec) => switchTo(sec)}
            onTheme={() => chooseTheme(dark ? 'light' : 'dark')}
            onRail={toggleRail}
          />
        </Suspense>
      )}
    </div>
  )
}
