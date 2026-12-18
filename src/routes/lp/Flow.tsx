import { useEffect, useRef, useState } from 'react'
import { REDUCED, useMedia } from '@/ui/motion'

/**
 * How it works: one part, from the request to the files, in five steps.
 *
 * Each step is a short silent clip of the program itself: a real session in
 * which Drafter made a machined bearing block (tools/reel/cadrig/flow.py cuts
 * them from the takes made by flowtype.mjs and mwdemo.mjs). The steps play
 * one after the other and start again, with a bar filling under the step
 * that is playing; a click on a step plays that one.
 *
 * Nothing loads until the section is near the screen, and nothing plays
 * while it is off it. A phone gets clips a third of the size (720 px wide).
 * With reduced motion nothing plays by itself: each step shows its result,
 * and the play button is there for anyone who wants the clip.
 */

type Step = { id: string; title: string; text: string }

const STEPS: Step[] = [
  {
    id: 'describe',
    title: 'Describe the part',
    text: 'Type it the way you would tell a drafter: the sizes, the material, the holes and what it bolts to.',
  },
  {
    id: 'draw',
    title: 'Drafter draws it',
    text: 'To size and on layers, with the dimensions, the notes and a title block. Each step it takes is listed as it goes.',
  },
  {
    id: 'checks',
    title: 'It tells you what to check',
    text: 'A table of the figures it chose, then what to confirm before cutting metal: here, the bearing fit and the wall left round a counterbore.',
  },
  {
    id: 'model',
    title: 'It models it in 3D',
    text: 'A solid built from the drawing, with each feature in a list you can change.',
  },
  {
    id: 'files',
    title: 'Files out',
    text: 'STEP for the machinist, DXF for the cutter, a PDF of the sheet. Every line stays yours to edit.',
  },
]

const ALT: Record<string, string> = {
  describe: "The request for a machined bearing block being typed into the Drafter bar under the drawing.",
  draw: 'Drafter drawing the bearing block: top, front and side views with dimensions, while its panel lists each step.',
  checks: "Drafter's reply: a table of the part's figures, then the points to check before machining.",
  model: 'The bearing block as a 3D solid, turned round and seen from the front, the top and at an angle.',
  files: 'The part exported as STEP, then the A3 workshop sheet printed to PDF.',
}

export function Flow() {
  const wide = useMedia('(min-width: 900px)')
  const reduced = useMedia(REDUCED)
  const [at, setAt] = useState(0)
  /* near the screen (start loading) and on it (play) */
  const [near, setNear] = useState(false)
  const [onScreen, setOnScreen] = useState(false)
  /* the play / pause button's say: unset, the steps play by themselves unless motion is reduced */
  const [want, setWant] = useState<boolean | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const films = useRef<(HTMLVideoElement | null)[]>([])
  const list = useRef<HTMLOListElement>(null)

  useEffect(() => {
    const el = box.current
    if (!el) return
    const load = new IntersectionObserver(([e]) => e.isIntersecting && setNear(true), { rootMargin: '400px 0px' })
    const play = new IntersectionObserver(([e]) => setOnScreen(e.isIntersecting), { threshold: 0.35 })
    load.observe(el)
    play.observe(el)
    return () => {
      load.disconnect()
      play.disconnect()
    }
  }, [])

  const running = near && onScreen && (want ?? !reduced)

  /* the step that is on plays from the start; the rest wait at their start */
  useEffect(() => {
    films.current.forEach((v, i) => {
      if (!v) return
      v.muted = true
      if (i !== at) {
        v.pause()
        if (v.currentTime) v.currentTime = 0
      }
    })
  }, [at])

  useEffect(() => {
    const v = films.current[at]
    if (!v) return
    if (running) v.play().catch(() => {})
    else v.pause()
  }, [at, running, near, wide])

  /* the bar under the step that is playing, read from the clip each frame */
  useEffect(() => {
    if (!running) return
    let raf = 0
    const tick = () => {
      const v = films.current[at]
      const li = list.current?.children[at] as HTMLElement | undefined
      if (v && li && v.duration) li.style.setProperty('--p', String(Math.min(1, v.currentTime / v.duration)))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [at, running])

  const go = (i: number) => {
    const li = list.current?.children[at] as HTMLElement | undefined
    li?.style.setProperty('--p', '0')
    setAt(i)
  }

  const size = wide ? '' : '-720'

  return (
    <div className="hw" ref={box}>
      <div className="hw-stage">
        {STEPS.map((s, i) => (
          <video
            key={s.id}
            ref={(v) => {
              films.current[i] = v
            }}
            className={i === at ? 'on' : undefined}
            src={near ? `/flow/${s.id}${size}.mp4` : undefined}
            poster={near ? `/flow/${s.id}.jpg` : undefined}
            preload={near && (i === at || i === (at + 1) % STEPS.length) ? 'auto' : 'none'}
            muted
            playsInline
            disablePictureInPicture
            aria-label={ALT[s.id]}
            aria-hidden={i !== at}
            onEnded={() => go((i + 1) % STEPS.length)}
          />
        ))}
        <button
          type="button"
          className="hw-pause"
          onClick={() => setWant(!running)}
          aria-label={running ? 'Pause' : 'Play'}
        >
          {running ? (
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <rect x="2" y="1.5" width="2.6" height="9" rx="0.6" fill="currentColor" />
              <rect x="7.4" y="1.5" width="2.6" height="9" rx="0.6" fill="currentColor" />
            </svg>
          ) : (
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <path d="M3 1.6v8.8L10.4 6z" fill="currentColor" />
            </svg>
          )}
        </button>
      </div>

      <ol className="hw-steps" ref={list}>
        {STEPS.map((s, i) => (
          <li key={s.id} className={i === at ? 'on' : i < at ? 'done' : undefined}>
            <button type="button" onClick={() => go(i)} aria-current={i === at ? 'step' : undefined}>
              <span className="hw-n">{String(i + 1).padStart(2, '0')}</span>
              <span className="hw-t">{s.title}</span>
            </button>
            <p>{s.text}</p>
            <span className="hw-bar" aria-hidden="true" />
          </li>
        ))}
      </ol>
    </div>
  )
}
