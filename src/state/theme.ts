import { create } from 'zustand'

import { SITE_THEME_KEY } from './siteTheme'

/**
 * The editor's light or dark theme.
 *
 * One choice for all of Draftrig: the editor reads and writes the same key
 * as the front page and the dashboard, so switching to light anywhere makes
 * everything light. 'system', which the dashboard can store, follows the
 * machine.
 *
 * With nothing chosen the editor is dark: every screenshot tool in tools/
 * and every shot preset was tuned against it, and a headless browser asks
 * for a light colour scheme by default, so following the system preference
 * when nothing is stored would have quietly turned all of them light. The
 * front page, with nothing chosen, is light, as it was designed.
 *
 * A choice saved by an older build under the editor's own key is still
 * honoured until a new choice is made.
 */

export type Theme = 'dark' | 'light'

const LEGACY_KEY = 'draftrig.theme.v1'

const systemDark = (): boolean => {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  } catch {
    return true
  }
}

const read = (): Theme => {
  try {
    const site = localStorage.getItem(SITE_THEME_KEY)
    if (site === 'light' || site === 'dark') return site
    if (site === 'system') return systemDark() ? 'dark' : 'light'
    return localStorage.getItem(LEGACY_KEY) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

interface ThemeState {
  theme: Theme
  setTheme: (theme: Theme) => void
  toggle: () => void
  /** Read the saved choice again: the front page and the dashboard write it directly. */
  sync: () => void
}

export const useTheme = create<ThemeState>()((set, get) => ({
  theme: read(),
  setTheme: (theme) => {
    try {
      localStorage.setItem(SITE_THEME_KEY, theme)
      localStorage.setItem(LEGACY_KEY, theme)
    } catch {
      /* private window: it applies now and is simply not remembered */
    }
    set({ theme })
  },
  toggle: () => get().setTheme(get().theme === 'dark' ? 'light' : 'dark'),
  sync: () => {
    const theme = read()
    if (theme !== get().theme) set({ theme })
  },
}))

/* Another tab changing the choice changes this one too. */
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === SITE_THEME_KEY || e.key === LEGACY_KEY) useTheme.getState().sync()
  })
}

/** True when the editor is drawn on a dark ground, for the logo variants. */
export const useOnDark = () => useTheme((s) => s.theme === 'dark')
