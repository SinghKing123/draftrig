/**
 * Search, as one box over everything.
 *
 * Chats, builds, templates and the handful of things the dashboard can do,
 * in a single list you type into. Ctrl+K opens it from anywhere. It is how
 * the dashboard is searched now that there is no bar across the top: a
 * search field per page finds things on that page, and this finds things
 * wherever they are.
 *
 * Lazy with the rest of the conversation, because it lists the chats.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { byRecent, useDrafter } from '@/state/drafter'
import { STARTERS } from '@/io/starters'
import type { ProjectSummary } from '@/cloud/projects'
import { IconBox, IconCompose, IconGrid, IconMoon, IconPanel, IconPencil, IconSearch } from '@/ui/Icons'

interface Row {
  key: string
  group: string
  label: string
  hint?: string
  icon: typeof IconBox
  run: () => void
}

export default function Palette({
  builds, onClose, onSection, onTheme, onRail,
}: {
  builds: ProjectSummary[]
  onClose: () => void
  onSection: (s: 'chat' | 'builds' | 'templates') => void
  onTheme: () => void
  onRail: () => void
}) {
  const navigate = useNavigate()
  const chats = useDrafter((s) => s.chats)
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const list = useRef<HTMLDivElement>(null)

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const hit = (s: string): boolean => !needle || needle.split(/\s+/).every((w) => s.toLowerCase().includes(w))
    const out: Row[] = []

    const acts: Row[] = [
      {
        key: 'a-new', group: 'Actions', label: 'New chat', hint: 'Ctrl ⇧ O', icon: IconCompose,
        run: () => {
          const s = useDrafter.getState()
          const cur = s.chats.find((c) => c.id === s.activeId)
          if (!cur || cur.entries.length) s.newChat(cur?.agent)
          onSection('chat')
        },
      },
      { key: 'a-builds', group: 'Actions', label: 'Your builds', icon: IconBox, run: () => onSection('builds') },
      { key: 'a-templates', group: 'Actions', label: 'Templates', icon: IconGrid, run: () => onSection('templates') },
      { key: 'a-theme', group: 'Actions', label: 'Switch light and dark', icon: IconMoon, run: onTheme },
      { key: 'a-rail', group: 'Actions', label: 'Show or hide the sidebar', hint: 'Ctrl B', icon: IconPanel, run: onRail },
    ]
    out.push(...acts.filter((a) => hit(a.label)))

    for (const c of byRecent(chats).filter((c) => c.entries.length && hit(c.title)).slice(0, needle ? 8 : 5)) {
      out.push({
        key: `c-${c.id}`, group: 'Chats', label: c.title, icon: IconPencil,
        run: () => {
          useDrafter.getState().openChat(c.id)
          onSection('chat')
        },
      })
    }
    for (const b of builds.filter((b) => hit(b.name)).slice(0, needle ? 8 : 4)) {
      out.push({
        key: `b-${b.id}`, group: 'Builds', label: b.name, hint: `${b.parts} parts`, icon: IconBox,
        run: () => navigate(`/app/${b.id}`),
      })
    }
    if (needle) {
      for (const s of STARTERS.filter((s) => hit(`${s.title} ${s.tags.join(' ')}`)).slice(0, 8)) {
        out.push({
          key: `t-${s.id}`, group: 'Templates', label: s.title, hint: s.kind === 'circuit' ? 'Circuit' : 'Fabrication',
          icon: IconGrid, run: () => navigate(`/app?start=${s.id}`),
        })
      }
    }
    return out
  }, [q, chats, builds, navigate, onSection, onTheme, onRail])

  useEffect(() => setAt(0), [q])
  useEffect(() => {
    list.current?.querySelector('[data-on="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [at])

  const pick = (r: Row | undefined): void => {
    if (!r) return
    onClose()
    r.run()
  }

  let group = ''
  return (
    <div className="pal-scrim" onMouseDown={onClose}>
      <div className="pal" role="dialog" aria-label="Search" onMouseDown={(e) => e.stopPropagation()}>
        <label className="pal-in">
          <IconSearch size={15} />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search chats, builds and templates"
            spellCheck={false}
            autoComplete="off"
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setAt((i) => Math.min(rows.length - 1, i + 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setAt((i) => Math.max(0, i - 1))
              } else if (e.key === 'Enter') {
                e.preventDefault()
                pick(rows[at])
              } else if (e.key === 'Escape') {
                onClose()
              }
            }}
          />
          <kbd>Esc</kbd>
        </label>
        <div className="pal-list" ref={list}>
          {rows.length === 0 ? <p className="pal-none">Nothing matches “{q}”.</p> : null}
          {rows.map((r, i) => {
            const head = r.group !== group ? <p className="pal-head">{r.group}</p> : null
            group = r.group
            return (
              <div key={r.key}>
                {head}
                <button data-on={i === at} onMouseMove={() => setAt(i)} onClick={() => pick(r)}>
                  <r.icon size={14} />
                  <span>{r.label}</span>
                  {r.hint ? <em>{r.hint}</em> : null}
                </button>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
