import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { BRAND, pageTitle } from '@/brand'
import { Wordmark } from '@/ui/Logo'
import { IconMoon, IconSun } from '@/ui/Icons'
import { useMedia } from '@/ui/motion'
import { usePageTheme } from '@/ui/pageTheme'
import { authHeaders } from '@/ai/drafter/account'
import { DRAFTER_ROUTE, isError, type Account, type ChatMessage } from '@/ai/drafter/protocol'
import '@/styles/ask.css'

/**
 * Drafter on its own: a conversation and nothing else.
 *
 * One of the three ways into Draftrig (see lp/Ways). No drawing, no build,
 * no 3D: somebody with a question about a part, a standard, a load or a
 * price asks it here, on a computer or a phone. It imports the wire types
 * and the account's headers and nothing of the editor, so a phone never
 * downloads the editor to ask a question.
 *
 * The conversation is kept in this browser, so a reload does not lose it;
 * the server keeps nothing between requests.
 */

const SYSTEM = [
  `You are Drafter, the assistant in ${BRAND.name}, a program for designing machines, parts and drawings.`,
  'Here you only answer questions: no drawing or build is open, and you cannot make or change one.',
  '',
  'Answer questions about designing and building physical things: parts, materials, fasteners, holes and fits,',
  'standards, loads and strength, motors and electronics, manufacturing methods and rough cost.',
  '',
  'Lead with the answer. Give figures with units and the assumptions they rest on. Use a short list where a list',
  'is the answer. If a figure matters and you are not sure of it, say so plainly.',
  `If the person wants something drawn, modelled or built, say in one line what to make and that ${BRAND.name}'s editor can make it.`,
].join('\n')

const KEY = 'draftrig.ask.v1'
const KEEP = 40

const IDEAS = [
  'What hole should an M5 bolt pass through?',
  'How thick should a 400 mm aluminium shelf be to carry 15 kg?',
  'What are the mounting dimensions of a NEMA 23 motor face?',
  'Laser cutting or waterjet for 6 mm steel brackets?',
]

interface Turn {
  role: 'user' | 'assistant'
  text: string
}

function load(): Turn[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown
    return Array.isArray(raw) ? raw.filter((t): t is Turn => !!t && (t.role === 'user' || t.role === 'assistant') && typeof t.text === 'string') : []
  } catch {
    return []
  }
}

function save(turns: Turn[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(turns.slice(-KEEP)))
  } catch {
    /* private window: the conversation simply is not kept */
  }
}

/* ------------------------------------------------------------- the words */

/** **bold** and `code` inside a line. */
function inline(text: string): React.ReactNode[] {
  const out: React.ReactNode[] = []
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g
  let at = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    if (m.index > at) out.push(text.slice(at, m.index))
    const t = m[0]
    out.push(t.startsWith('**') ? <strong key={m.index}>{t.slice(2, -2)}</strong> : <code key={m.index}>{t.slice(1, -1)}</code>)
    at = m.index + t.length
  }
  if (at < text.length) out.push(text.slice(at))
  return out
}

/** Enough Markdown for an answer: paragraphs, lists, headings, code and tables as they were typed. */
function Prose({ text }: { text: string }) {
  const blocks: React.ReactNode[] = []
  const lines = text.replace(/\r/g, '').split('\n')
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i++
      continue
    }
    if (line.startsWith('```')) {
      const body: string[] = []
      i++
      while (i < lines.length && !lines[i].startsWith('```')) body.push(lines[i++])
      i++
      blocks.push(<pre key={i}>{body.join('\n')}</pre>)
      continue
    }
    if (/^\s*\|/.test(line)) {
      const body: string[] = []
      while (i < lines.length && /^\s*\|/.test(lines[i])) body.push(lines[i++])
      blocks.push(<pre key={i} className="ask-table">{body.filter((l) => !/^\s*\|[\s:|-]+\|\s*$/.test(l)).join('\n')}</pre>)
      continue
    }
    const bullet = /^\s*[-*•]\s+/
    const number = /^\s*\d+[.)]\s+/
    if (bullet.test(line) || number.test(line)) {
      const ordered = number.test(line)
      const items: string[] = []
      while (i < lines.length && (ordered ? number : bullet).test(lines[i])) items.push(lines[i++].replace(ordered ? number : bullet, ''))
      const List = ordered ? 'ol' : 'ul'
      blocks.push(<List key={i}>{items.map((t, k) => <li key={k}>{inline(t)}</li>)}</List>)
      continue
    }
    const head = /^#{1,4}\s+/.exec(line)
    if (head) {
      blocks.push(<h3 key={i}>{inline(line.slice(head[0].length))}</h3>)
      i++
      continue
    }
    const para: string[] = []
    while (i < lines.length && lines[i].trim() && !/^(```|\s*\||\s*[-*•]\s|\s*\d+[.)]\s|#{1,4}\s)/.test(lines[i])) para.push(lines[i++])
    blocks.push(<p key={i}>{inline(para.join(' '))}</p>)
  }
  return <>{blocks}</>
}

/* ------------------------------------------------------------- the page */

interface Problem {
  text: string
  signIn?: boolean
}

async function ask(turns: Turn[]): Promise<{ text?: string; problem?: Problem; account?: Account }> {
  const messages: ChatMessage[] = [{ role: 'system', content: SYSTEM }, ...turns.map((t) => ({ role: t.role, content: t.text }))]
  let res: Response
  try {
    res = await fetch(DRAFTER_ROUTE, {
      method: 'POST',
      headers: await authHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify({ messages }),
    })
  } catch {
    return { problem: { text: 'No connection. Check the internet and try again.' } }
  }
  let body: unknown
  try {
    body = await res.json()
  } catch {
    return { problem: { text: `Drafter's service answered ${res.status}. Try again in a moment.` } }
  }
  if (isError(body)) {
    const code = body.error.code as string | undefined
    if (code === 'signin') return { problem: { text: 'Sign in to ask Drafter. A free account comes with questions every day.', signIn: true } }
    if (code === 'unconfigured') return { problem: { text: 'No model is connected to this site yet.' } }
    return { problem: { text: body.error.message } }
  }
  const reply = body as { message?: ChatMessage; account?: Account }
  const c = reply.message?.content
  const text = typeof c === 'string' ? c : Array.isArray(c) ? c.map((p) => (p.type === 'text' ? p.text : '')).join('\n').trim() : ''
  return text ? { text, account: reply.account } : { problem: { text: 'Drafter returned nothing. Try asking again.' } }
}

function left(a: Account): string {
  const n = Math.max(0, a.limit - a.used)
  return `${n} question${n === 1 ? '' : 's'} left ${a.period === 'day' ? 'today' : 'this month'}`
}

export default function Ask() {
  const [dark, flipTheme] = usePageTheme()
  const wide = useMedia('(min-width: 900px)')
  const [turns, setTurns] = useState<Turn[]>(load)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [account, setAccount] = useState<Account | null>(null)
  const log = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    document.title = pageTitle('Ask Drafter')
  }, [])
  useEffect(() => save(turns), [turns])
  useEffect(() => {
    const el = log.current
    if (el) el.scrollTop = el.scrollHeight
    else window.scrollTo({ top: document.body.scrollHeight })
  }, [turns.length, busy, problem])

  /* The box grows with what is typed, up to a point. */
  useEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`
  }, [draft])

  const send = async (text: string): Promise<void> => {
    const q = text.trim()
    if (!q || busy) return
    const next: Turn[] = [...turns, { role: 'user', text: q }]
    setTurns(next)
    setDraft('')
    setProblem(null)
    setBusy(true)
    const r = await ask(next)
    setBusy(false)
    if (r.account) setAccount(r.account)
    if (r.text) setTurns([...next, { role: 'assistant', text: r.text }])
    else {
      /* The question goes back in the box, so nothing typed is lost. */
      setTurns(turns)
      setDraft(q)
      setProblem(r.problem ?? { text: 'Something went wrong.' })
    }
  }

  const fresh = (): void => {
    setTurns([])
    setProblem(null)
    box.current?.focus()
  }

  const composer = (
    <form
      className="ask-compose"
      onSubmit={(e) => {
        e.preventDefault()
        void send(draft)
      }}
    >
      <textarea
        ref={box}
        rows={1}
        value={draft}
        placeholder={turns.length ? 'Ask a follow-up' : 'Ask about a part, a standard, a load or a price'}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            void send(draft)
          }
        }}
        autoFocus={wide}
        aria-label="Your question"
      />
      <button type="submit" className="dr-btn dr-btn-go dr-btn-sm" disabled={busy || !draft.trim()}>
        Ask
      </button>
    </form>
  )

  return (
    <div className="dr ask" data-theme={dark ? 'dark' : 'light'}>
      <header className="dr-nav ask-nav">
        <Link to="/" className="dr-mark" aria-label={BRAND.name}>
          <Wordmark size={19} onDark={dark} />
        </Link>
        <span className="ask-title">Drafter</span>
        <div className="dr-nav-end">
          <button
            type="button"
            className="dr-link dr-theme"
            onClick={flipTheme}
            aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={dark ? 'Light mode' : 'Dark mode'}
          >
            {dark ? <IconSun size={17} /> : <IconMoon size={17} />}
          </button>
          {turns.length > 0 && (
            <button type="button" className="dr-link" onClick={fresh}>
              New question
            </button>
          )}
          {wide && (
            <Link className="dr-btn dr-btn-ghost dr-btn-sm" to="/projects">
              Open {BRAND.name}
            </Link>
          )}
        </div>
      </header>

      {turns.length === 0 && !busy ? (
        <main className="ask-start">
          <h1>Ask Drafter</h1>
          <p className="ask-lede">Questions about parts, materials, standards, loads and cost, answered with figures.</p>
          {composer}
          {problem && <Trouble problem={problem} />}
          <div className="ask-ideas">
            {IDEAS.map((q) => (
              <button key={q} type="button" onClick={() => void send(q)}>
                {q}
              </button>
            ))}
          </div>
        </main>
      ) : (
        <main className="ask-talk">
          <div className="ask-log" ref={log} aria-live="polite">
            {turns.map((t, i) =>
              t.role === 'user' ? (
                <div key={i} className="ask-q">
                  {t.text}
                </div>
              ) : (
                <div key={i} className="ask-a">
                  <Prose text={t.text} />
                </div>
              ),
            )}
            {busy && <div className="ask-a ask-wait">Working it out…</div>}
            {problem && <Trouble problem={problem} />}
          </div>
          <div className="ask-foot">
            {composer}
            <p className="ask-meta">
              {account ? `${left(account)} · ` : ''}Drafter can be wrong about a figure that matters. Check it before you cut metal.
            </p>
          </div>
        </main>
      )}
    </div>
  )
}

function Trouble({ problem }: { problem: Problem }) {
  return (
    <div className="ask-trouble" role="alert">
      <span>{problem.text}</span>
      {problem.signIn && (
        <Link className="dr-btn dr-btn-go dr-btn-sm" to="/signin">
          Sign in
        </Link>
      )}
    </div>
  )
}
