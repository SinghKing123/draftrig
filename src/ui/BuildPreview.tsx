/**
 * The build, running, to look at.
 *
 * The stage of the canvas beside a conversation: scene/Preview with the
 * few controls looking needs laid over it. The renderer is loaded when a
 * stage is first shown, so a chat that never builds never fetches it.
 */

import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { useSim } from '@/state/sim'
import { engine } from '@/sim/engine'
import { useDoc } from '@/state/doc'
import type { PreviewView } from '@/scene/Preview'

const Preview = lazy(() => import('@/scene/Preview'))

const VIEWS: { id: PreviewView; label: string }[] = [
  { id: '3d', label: '3D' },
  { id: 'top', label: 'Top' },
  { id: 'front', label: 'Front' },
  { id: 'side', label: 'Side' },
]

/** The stage on screen, if there is one. There is at most one. */
let stage: HTMLCanvasElement | null = null

/**
 * What the stage is showing, as a small picture.
 *
 * This is how a reply keeps a record of what it built: the transcript
 * holds a still of the build as it stood at that point, and the canvas
 * goes on showing it as it is now.
 */
export function snapshot(maxWidth = 720): string | null {
  if (!stage || stage.width < 8) return null
  try {
    const scale = Math.min(1, maxWidth / stage.width)
    const out = document.createElement('canvas')
    out.width = Math.round(stage.width * scale)
    out.height = Math.round(stage.height * scale)
    out.getContext('2d')?.drawImage(stage, 0, 0, out.width, out.height)
    return out.toDataURL('image/jpeg', 0.82)
  } catch {
    return null
  }
}

export function BuildPreview() {
  const parts = useDoc((s) => s.doc.order.length)
  const name = useDoc((s) => s.doc.name)
  const [view, setView] = useState<PreviewView>('3d')
  const running = useSim((s) => s.running)

  /* The dashboard has a light and a dark theme of its own; the stage
     follows whichever page it is on. Outside the dashboard it stays dark. */
  const root = useRef<HTMLDivElement>(null)
  const [light, setLight] = useState(false)
  useEffect(() => {
    const dash = root.current?.closest('.dash')
    if (!dash) return
    const read = (): void => setLight(dash.getAttribute('data-theme') === 'light')
    read()
    const seen = new MutationObserver(read)
    seen.observe(dash, { attributes: true, attributeFilter: ['data-theme'] })
    return () => seen.disconnect()
  }, [parts > 0])

  /*
   * Powered while it is on screen.
   *
   * A picture of a circuit is a picture; this is the circuit running. The
   * solver starts with the stage, so the LED is lit when the build
   * appears and dims as a slider in the conversation raises the resistor
   * beside it. It stops when the stage goes, because nothing else on this
   * page wants a solver ticking.
   */
  useEffect(() => {
    engine.reset()
    engine.start()
    useSim.getState().setRunning(true)
    return () => {
      useSim.getState().setRunning(false)
      engine.stop()
      stage = null
    }
  }, [])

  const power = (): void => {
    if (!running) engine.reset()
    useSim.getState().setRunning(!running)
  }

  const save = (): void => {
    if (!stage) return
    const a = document.createElement('a')
    a.href = stage.toDataURL('image/png')
    a.download = `${(name || 'build').replace(/[^\w-]+/g, '-').toLowerCase()}-${view}.png`
    a.click()
  }

  if (!parts) {
    return (
      <div className="bp" ref={root}>
        <p className="bp-wait">Nothing built yet</p>
      </div>
    )
  }

  return (
    <div className="bp" ref={root}>
      <Suspense fallback={<p className="bp-wait">Loading</p>}>
        <Preview view={view} light={light} onCanvas={(el) => (stage = el)} />
      </Suspense>

      <div className="bp-views" role="radiogroup" aria-label="View">
        {VIEWS.map((v) => (
          <button key={v.id} role="radio" aria-checked={view === v.id} data-on={view === v.id} onClick={() => setView(v.id)}>
            {v.label}
          </button>
        ))}
      </div>

      <div className="bp-tools">
        <button onClick={power} data-live={running} title={running ? 'Cut the power' : 'Power the circuit'}>
          <i /> {running ? 'Live' : 'Off'}
        </button>
        <button onClick={save}>Save image</button>
      </div>

      <span className="bp-hint">Drag to turn · scroll to zoom</span>
    </div>
  )
}
