import React, { Suspense, lazy, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import '@/styles/tokens.css'
import '@/styles/base.css'
import '@/styles/app.css'
import '@/styles/pcb.css'
import '@/styles/site.css'
import '@/styles/site-lp.css'
import '@/styles/lp.css'
import '@/styles/rig.css'
import { AuthProvider } from '@/auth/AuthProvider'
import { Root } from '@/routes/Root'
import { Landing } from '@/routes/Landing'
import { SignIn } from '@/routes/SignIn'
import { ConfirmEmail } from '@/routes/ConfirmEmail'
import { LogoMark } from '@/ui/Logo'
import { Sting, useSting } from '@/ui/Sting'
import { useTheme } from '@/state/theme'
import { isPhone } from '@/ui/device'

/**
 * The editor is the only route that needs three.js, the solver and the part
 * geometry. Splitting it out keeps the landing page a fraction of the size.
 * Nobody should download a 3D engine to read what the product does.
 */
const Editor = lazy(() => import('@/app/App').then((m) => ({ default: m.Editor })))

/**
 * What a phone gets at /app instead: the build as lists, with no 3D in it.
 * See ui/device for how a phone is told apart.
 */
const BuildSheet = lazy(() => import('@/routes/BuildSheet'))

/**
 * The dashboard, on its own.
 *
 * It was imported eagerly, and it reaches the part builder through the
 * templates and the conversation store — which reaches three.js. So the
 * entry chunk depended on the 3D engine, Vite wrote a modulepreload for
 * it into index.html, and every visitor to the front page, phones
 * included, downloaded 750 kB of engine to read a marketing page.
 */
/**
 * The page a sign-in comes back to. Lazy for the same reason as the
 * dashboard: it saves the build that was stashed before signing in, the
 * project store reaches the document store, and the document store
 * reaches the part builder and three.js. One import line here was the
 * 3D engine on the front page.
 */
const AuthCallback = lazy(() => import('@/routes/AuthCallback').then((m) => ({ default: m.AuthCallback })))

/** The advert, filmed by tools/make-reel.mjs. Development only. */
const Reel = import.meta.env.DEV ? lazy(() => import('@/routes/Reel')) : null
/** A template's photograph, taken by tools/shoot-template-thumbs.mjs. Development only. */
const Thumb = import.meta.env.DEV ? lazy(() => import('@/routes/Thumb')) : null
/** The explainer short, filmed by tools/make-reel.mjs. Development only. */
const Short = import.meta.env.DEV ? lazy(() => import('@/routes/Short')) : null
/** The demo-video adverts, filmed by tools/make-reel.mjs. Development only. */
const Promo = import.meta.env.DEV ? lazy(() => import('@/routes/Promo')) : null


/** Drafter on its own, with nothing of the editor in its chunk. */
const Ask = lazy(() => import('@/routes/Ask'))
const Dashboard = lazy(() => import('@/routes/Dashboard').then((m) => ({ default: m.Dashboard })))

/**
 * Exposed for the screenshot and regression harness in tools/, which drives the
 * app through this rather than through fragile UI clicks.
 */
/** Holding screen while the editor chunk arrives. */
function EditorLoading({ quiet = false }: { quiet?: boolean }) {
  // Behind the sting this would be a second logo showing through the first,
  // so while that is running the holding screen is just the background.
  return (
    <div style={{ display: 'grid', placeItems: 'center', height: '100%', background: 'var(--bg-0)', gap: 14 }}>
      {!quiet && (
        <>
          <LogoMark size={40} />
          <span style={{ color: 'var(--tx-3)', fontSize: 'var(--fs-lg)' }}>Loading the editor…</span>
        </>
      )}
    </div>
  )
}

function EditorRoute() {
  // Decided once. See ui/device: a phone turned sideways is still a phone.
  const [phone] = React.useState(isPhone)
  return phone ? (
    <Suspense fallback={<div style={{ minHeight: '100dvh', background: 'var(--bg-0)' }} />}>
      <BuildSheet />
    </Suspense>
  ) : (
    <DesktopEditor />
  )
}

function DesktopEditor() {
  /*
   * The sting plays over the editor, not instead of it. The chunk downloads
   * underneath the whole time it runs, so opening the editor costs whichever
   * of the two is slower rather than both one after the other. Once it has
   * taken itself away the route underneath is usually already mounted.
   */
  const sting = useSting()
  const [stung, setStung] = React.useState(!sting)

  return (
    <>
      <Suspense fallback={<EditorLoading quiet={!stung} />}>
        <Editor />
      </Suspense>
      {sting && <Sting onDone={() => setStung(true)} />}
    </>
  )
}

/**
 * The public pages are light and the editor is drawn in its own tokens, so the
 * document itself has to say which it is. Without this the body keeps
 * whichever background it was given at build time and shows through when a
 * short page is overscrolled.
 *
 * The editor's theme rides on the same element, and only on /app: the public
 * pages have fixed palettes of their own, and an editor preference must not
 * follow anybody back out to the front page.
 */
function ThemeByRoute() {
  const { pathname } = useLocation()
  const theme = useTheme((s) => s.theme)
  useEffect(() => {
    const editor = pathname.startsWith('/app')
    /* The front page or the dashboard may have changed the choice since the editor last looked. */
    if (editor) useTheme.getState().sync()
    const root = document.documentElement
    root.dataset.surface = editor ? 'dark' : 'light'
    if (editor) root.dataset.theme = theme
    else delete root.dataset.theme
  }, [pathname, theme])
  return null
}

const el = document.getElementById('root')
if (!el) throw new Error('#root is missing from index.html')

createRoot(el).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <ThemeByRoute />
        <Routes>
          <Route path="/" element={<Root />} />
          <Route path="/app" element={<EditorRoute />} />
          <Route path="/app/:projectId" element={<EditorRoute />} />
          <Route
            path="/projects"
            element={
              <Suspense fallback={<div className="root-wait" />}>
                <Dashboard />
              </Suspense>
            }
          />
          {Thumb ? (
            <Route path="/thumb" element={<Suspense fallback={null}><Thumb /></Suspense>} />
          ) : null}
          {Promo ? (
            <Route path="/promo" element={<Suspense fallback={null}><Promo /></Suspense>} />
          ) : null}
          {Short ? (
            <Route path="/short" element={<Suspense fallback={null}><Short /></Suspense>} />
          ) : null}
          {Reel ? (
            <Route path="/reel" element={<Suspense fallback={null}><Reel /></Suspense>} />
          ) : null}
          {/* Drafter on its own: no editor, so a phone can use it too. */}
          <Route path="/drafter" element={<Suspense fallback={<div className="root-wait" />}><Ask /></Suspense>} />
          {/* The Windows download is a section of the front page; this address lands on it. */}
          <Route path="/desktop" element={<Landing />} />
          <Route path="/signin" element={<SignIn />} />
          <Route
            path="/auth/callback"
            element={
              <Suspense fallback={<div className="root-wait" />}>
                <AuthCallback />
              </Suspense>
            }
          />
          <Route path="/confirm" element={<ConfirmEmail />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
)
