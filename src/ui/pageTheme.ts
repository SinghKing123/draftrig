import { useEffect, useState } from 'react'
import { readSiteTheme, writeSiteTheme, type SiteTheme } from '@/state/siteTheme'
import { useMedia } from '@/ui/motion'

/** What the address bar is tinted, matching each page's ground. */
const BAR = { light: '#FDFBF7', dark: '#0E0D0C' }

/*
 * Light or dark for a public page, from the same saved choice as the
 * dashboard and the editor (see state/siteTheme and state/theme).
 *
 * Light until somebody asks otherwise: that is the page as designed, and
 * the dark one is the editor's own warm near-blacks, offered rather than
 * imposed. 'system', which only the dashboard can set, follows the machine.
 *
 * The page's ground reaches past the page: the body behind an overscroll
 * bounce and the phone's address bar both follow it, and are put back on
 * the way out so the next page is not left dark.
 */
export function usePageTheme(): [boolean, () => void] {
  const [choice, setChoice] = useState<SiteTheme | null>(readSiteTheme)
  const sysDark = useMedia('(prefers-color-scheme: dark)')
  const dark = choice === 'dark' || (choice === 'system' && sysDark)

  useEffect(() => {
    const root = document.documentElement
    const bar = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    root.dataset.surface = dark ? 'dark' : 'light'
    bar?.setAttribute('content', dark ? BAR.dark : BAR.light)
    return () => {
      root.dataset.surface = 'light'
      bar?.setAttribute('content', BAR.light)
    }
  }, [dark])

  const flip = (): void => {
    const next = dark ? 'light' : 'dark'
    writeSiteTheme(next)
    setChoice(next)
  }
  return [dark, flip]
}
