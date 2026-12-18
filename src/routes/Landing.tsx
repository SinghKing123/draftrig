import { useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { BRAND, pageTitle } from '@/brand'
import { Wordmark } from '@/ui/Logo'
import { Reveal, useMedia, useScrolled } from '@/ui/motion'
import { ModelCredits } from '@/ui/ModelCredits'
import { IconMoon, IconSun } from '@/ui/Icons'
import { usePageTheme } from '@/ui/pageTheme'
import { Arcs, Grid } from './lp/Paper'
import { CadFilm } from './lp/CadFilm'
import { Flow } from './lp/Flow'
import { Jobs } from './lp/Jobs'
import { Screens } from './lp/Screens'
import { Ways } from './lp/Ways'
import { ContactButton } from './lp/Contact'

/**
 * The front page: Draftrig, the CAD software you talk to.
 *
 * It opens on a real Drafter run (`CadFilm`), then how it works: one part
 * from the request to the files, five steps of real footage (`Flow`), then
 * how it learns the jobs a shop repeats (`LEARNS`, the owner's point of
 * difference, 17 Dec 2026), then three jobs from the three trades it is for, each a drawing that follows a
 * number you move (`Jobs`), then the program's workspaces beside a plain
 * list of what it does, and the ways in. Contact us (the email and phone) is in the nav,
 * the Windows row and the footer.
 *
 * The page was the machine and electronics builder's until December 2026,
 * when the CAD program became the product and kept the name. The builder
 * kept one section and a row of the ways in until 16 Dec 2026, when the
 * owner took it off the page; it still runs at /projects.
 *
 * Kept from the six versions before it: no screenshot where a live
 * drawing would do, no kicker above a heading, no three equal cards of
 * icon-heading-blurb, no gradient, no testimonial, and no figure the
 * program cannot produce.
 */

const WIDE = '(min-width: 900px)'

/** What the program does, in the order a drawing gets made. */
const SPEC: [string, string][] = [
  [
    'Drawing',
    'Lines, arcs, polylines, slots, hatches and blocks on layers. Dimensions that re-measure when the geometry moves. A command line that takes L, C, REC, TR, O and F.',
  ],
  ['3D', 'Extrude, revolve, loft and sweep from the drawing. Fillet, chamfer and shell. Patterns and mirrors. Exact solids.'],
  ['Sheets', 'Top, front, side and isometric views with hidden edges, a title block, and a PDF printed at scale.'],
  ['Files', 'Opens and saves DXF. Brings in and exports STEP. Exports STL, OBJ, SVG and PDF.'],
  [
    'Drafter',
    'Draws, dimensions and models from a sentence, works out mass and cut length, and shows each step it took. One click undoes everything it changed.',
  ],
]

/**
 * How Draftrig gets quicker at the jobs a shop repeats, in the owner's terms (16-17 Dec 2026): it
 * learns from use and from testing, and a request it has an automation for runs as plain code. It
 * keeps the method, never the customer's drawings (owner, 17 Dec 2026).
 */
const LEARNS: [string, string][] = [
  ['First time', 'Drafter works the job out step by step and checks it.'],
  ['Then', 'What worked becomes an automation, written in code.'],
  ['Next time', 'A request that matches runs the automation. It is quicker and cheaper to run, and it comes out the same every time.'],
]

/** A telephone handset, for Contact us where a phone's bar has no room for the words. */
function PhoneGlyph() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z" />
    </svg>
  )
}

function GithubGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-2.91-.88-2.91-2.84 0-.56.2-1.02.53-1.38-.04-.13-.23-.66.05-1.37 0 0 .55-.17 1.8.66a6.3 6.3 0 0 1 1.64-.22c.56 0 1.12.07 1.64.22 1.25-.84 1.8-.66 1.8-.66.28.71.1 1.24.05 1.37.33.36.53.82.53 1.38 0 1.97-1.14 2.64-2.92 2.84.3.26.56.76.56 1.54 0 1.11-.01 2-.01 2.27 0 .21.15.46.55.38A8 8 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  )
}

export function Landing() {
  const scrolled = useScrolled()
  const wide = useMedia(WIDE)
  const [dark, flipTheme] = usePageTheme()

  useEffect(() => {
    document.title = pageTitle()
  }, [])

  /* /desktop, and any link to #get, lands on the ways in. */
  const { pathname, hash } = useLocation()
  useEffect(() => {
    const id = pathname === '/desktop' ? 'get' : hash.slice(1)
    if (!id) return
    const t = window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }), 60)
    return () => window.clearTimeout(t)
  }, [pathname, hash])

  return (
    <div className="dr" data-theme={dark ? 'dark' : 'light'}>
      <header className="dr-nav" data-stuck={scrolled || undefined}>
        <Link to="/" className="dr-mark" aria-label={BRAND.name}>
          <Wordmark size={19} onDark={dark} />
        </Link>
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
          {/* A phone's bar has room for four things: the examples are in the hero, GitHub is in the footer,
              and Contact us is a handset. */}
          {wide && (
            <>
              <a className="dr-link" href="#how">
                How it works
              </a>
              <a className="dr-link" href="#jobs">
                Examples
              </a>
            </>
          )}
          {wide ? (
            <ContactButton className="dr-link dr-link-btn">Contact us</ContactButton>
          ) : (
            <ContactButton className="dr-link dr-link-btn dr-link-icon" label="Contact us">
              <PhoneGlyph />
            </ContactButton>
          )}
          {wide && (
            <a className="dr-link dr-link-gh" href={BRAND.social.github} target="_blank" rel="noreferrer">
              <GithubGlyph />
              <span>GitHub</span>
            </a>
          )}
          <Link className="dr-link" to="/signin">
            Sign in
          </Link>
          {/* No download until the Windows release (owner, 16 Dec 2026): the demo is the way in. */}
          <a className="dr-btn dr-btn-go dr-btn-sm" href="/demo/index.html">
            {wide ? 'Watch the demo' : 'Demo'}
          </a>
        </div>
      </header>

      {/* ---- what it is, and a real run of it ---- */}
      <header className="dr-hero">
        <Grid />
        <Arcs />

        {/* The headline on the left; on a computer the two ways on from here stand beside it. What it
            does is the next section's to say, with the program on screen (owner, 16 Dec 2026). */}
        <div className="dr-w dr-hero-copy cad-hero-copy">
          <h1>
            <Reveal now delay={60} as="span" className="dr-line">
              The CAD software
            </Reveal>{' '}
            <Reveal now delay={150} as="span" className="dr-line">
              you talk to.
            </Reveal>
          </h1>
          <div className="cad-hero-side">
            <Reveal now delay={220} className="dr-cta">
              {/* a plain link to the file: /demo is a static page, not a route in this app, and the dev server only serves it by its file name */}
              <a className="dr-btn dr-btn-go" href="/demo/index.html">
                Watch the demo
                <span className="arr" aria-hidden="true" />
              </a>
              <a className="dr-btn dr-btn-ghost" href="#how">
                How it works
              </a>
            </Reveal>
          </div>
        </div>

        <div className="dr-w dr-hero-dc">
          <Reveal now delay={380}>
            <CadFilm />
          </Reveal>
        </div>
      </header>

      {/* ---- how it works: one part, start to finish, in the program ---- */}
      <section className="dr-sec" id="how">
        <div className="dr-w">
          <Reveal className="dr-sec-head">
            <h2>How it works</h2>
            <p>One part from the request to the files: a machined bearing block, in a real session.</p>
          </Reveal>
          <Reveal delay={60}>
            <Flow />
          </Reveal>
        </div>
      </section>

      {/* ---- what sets it apart: the jobs a shop repeats become automations ---- */}
      <section className="dr-sec" id="learns">
        <div className="dr-w dr-two cad-learn">
          <Reveal className="cad-learn-head">
            <h2>It learns the jobs you repeat</h2>
            <p>Shops make the same parts again and again. Draftrig learns from use and from testing, and turns the jobs it knows into automations that run as plain code. It keeps how each job is done, never your drawings.</p>
          </Reveal>
          <Reveal delay={80}>
            <dl className="cad-spec">
              {LEARNS.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </Reveal>
        </div>
      </section>

      {/* ---- three jobs from three trades, each worked out live ---- */}
      <section className="dr-sec" id="jobs">
        <div className="dr-w">
          <Reveal className="dr-sec-head">
            <h2>Drawn from a sentence</h2>
            <p>Three parts from three trades. Move a number and the drawing and its figures follow.</p>
          </Reveal>
          <Jobs />
        </div>
      </section>

      {/* ---- the program: its workspaces, and what it does ---- */}
      <section className="dr-sec dr-sec-floor" id="program">
        <div className="dr-w dr-two cad-two">
          <Reveal className="dr-two-l">
            <h2>Workspaces</h2>
            <Screens dark={dark} />
          </Reveal>
          <Reveal delay={80} className="dr-two-r">
            <h2>What it does</h2>
            <dl className="cad-spec">
              {SPEC.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </Reveal>
        </div>
      </section>

      {/* ---- the close: the ways in ---- */}
      <section className="dr-end" id="get">
        <Grid />
        <div className="dr-w">
          <Reveal>
            <h2>Try {BRAND.name}</h2>
            <Ways />
          </Reveal>
        </div>
      </section>

      <footer className="dr-foot">
        <div className="dr-w dr-foot-grid">
          <div>
            <Wordmark size={20} onDark={dark} />
          </div>

          <nav className="dr-foot-col">
            <h3>{BRAND.name}</h3>
            <a href="/demo/index.html">Watch the demo</a>
            <ContactButton className="dr-foot-btn">Contact us</ContactButton>
          </nav>

          <nav className="dr-foot-col">
            <h3>On this page</h3>
            <a href="#how">How it works</a>
            <a href="#learns">It learns</a>
            <a href="#jobs">Drawn from a sentence</a>
            <a href="#program">Workspaces</a>
            <a href="#get">Try {BRAND.name}</a>
          </nav>

          <nav className="dr-foot-col">
            <h3>Elsewhere</h3>
            <a href={BRAND.social.github} target="_blank" rel="noreferrer">
              GitHub
            </a>
            <Link to="/signin">Sign in</Link>
          </nav>
        </div>

        <ModelCredits className="dr-w" fold />

        <div className="dr-w dr-foot-base">
          <span>
            © {new Date().getFullYear()} {BRAND.name}
          </span>
          <span>Every figure on this page is calculated.</span>
        </div>
      </footer>
    </div>
  )
}
