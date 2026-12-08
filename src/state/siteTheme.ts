/**
 * Light or dark for the front page and the dashboard.
 *
 * One key for both, so dark chosen on the front page is still dark after
 * signing in, and the other way round. The dashboard can also store
 * 'system'. With nothing stored, the front page is light and the dashboard
 * follows the machine, as each did before there was a choice to share.
 *
 * The editor keeps its own setting; see state/theme.ts.
 */

export type SiteTheme = 'light' | 'dark' | 'system'

/* The dashboard's original key, kept so nobody's saved choice is lost. */
export const SITE_THEME_KEY = 'draftrig.dash.theme.v1'

export function readSiteTheme(): SiteTheme | null {
  try {
    const t = localStorage.getItem(SITE_THEME_KEY)
    return t === 'light' || t === 'dark' || t === 'system' ? t : null
  } catch {
    return null
  }
}

export function writeSiteTheme(theme: SiteTheme): void {
  try {
    localStorage.setItem(SITE_THEME_KEY, theme)
  } catch {
    /* private window: it applies now and is simply not remembered */
  }
}
