import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { REDUCED, useMedia } from '@/ui/motion'

/**
 * The headline word, retyped.
 *
 * "Build anything" is a claim, and a claim is cheap. Watching the word
 * get deleted and replaced by simulators, then drones, then cinemas, is
 * the same claim made as evidence — and it is the one piece of motion
 * on this page doing the job of a sentence rather than decorating one.
 *
 * It keeps going. The round comes back round to "anything", which is
 * the word the sentence actually wants, holds it long enough to be
 * read as the sentence, and then goes again — so the claim is being
 * made whenever somebody happens to look up, rather than only in the
 * first ten seconds of the visit.
 *
 * ## Why the width is measured
 *
 * The first version just swapped the text, and at a hundred-pixel
 * headline that is violent: every character added or removed shoved
 * the full stop after it half a glyph sideways, so the line juddered
 * through forty discrete jumps. The letters were fine; the reflow was
 * the problem.
 *
 * So the box is given an explicit width, measured off a hidden copy of
 * the current text, and that width is transitioned. The glyphs still
 * appear one at a time — it is a typewriter, it is supposed to — but
 * the edge they push against glides instead of stepping, and nothing
 * downstream of it jumps at all. The cadence is fixed rather than
 * randomised for the same reason: jitter that reads as human at 16px
 * reads as a dropped frame at 104.
 *
 * The badge changes with the word and carries that thing's real size
 * out of the catalogue: a cinema measures 4800 x 6600, a quadcopter
 * measures 754 x 528. The joke only works because the numbers are true.
 */

interface Word {
  word: string
  /** The real footprint of that thing, millimetres, from a shipped build. */
  size: string
}

const HOME: Word = { word: 'anything', size: '3259 × 1765' }

const ROUND: Word[] = [
  { word: 'simulators', size: '3259 × 1765' },
  { word: 'drones', size: '754 × 528' },
  { word: 'cinemas', size: '4800 × 6600' },
  { word: 'arcades', size: '420 × 536' },
  { word: 'routers', size: '752 × 514' },
]

/** Before the first deletion, so the sentence can be read as written. */
const SETTLE = 1500
/** How long a swapped-in word is held before it goes again. */
const HOLD = 1700
/** "anything" is the sentence, not an example, so it gets longer. */
const HOME_HOLD = 3200
/** Milliseconds a character takes. Deleting is quicker, as it is by hand. */
const TYPE = 68
const WIPE = 38
/** The beat between the last letter going and the first arriving. */
const BEAT = 200

export function Typer() {
  const reduced = useMedia(REDUCED)
  const [text, setText] = useState(HOME.word)
  const [size, setSize] = useState(HOME.size)
  const [live, setLive] = useState(false)
  const sizer = useRef<HTMLSpanElement>(null)
  const [w, setW] = useState<number | null>(null)

  /*
   * Measured before paint, so the box is never one frame behind the
   * text it is sized for. The transition does the smoothing; this only
   * has to supply the right target.
   */
  useLayoutEffect(() => {
    const el = sizer.current
    if (el) setW(el.getBoundingClientRect().width)
  }, [text])

  useEffect(() => {
    if (reduced) return
    let alive = true
    const wait = (ms: number) =>
      new Promise<void>((done) => {
        setTimeout(done, ms)
      })

    const run = async () => {
      let cur = HOME.word
      await wait(SETTLE)
      for (;;) {
        for (const next of [...ROUND, HOME]) {
          if (!alive) return
          setLive(true)
          for (let i = cur.length; i > 0; i--) {
            if (!alive) return
            cur = cur.slice(0, i - 1)
            setText(cur)
            await wait(WIPE)
          }
          setSize(next.size)
          await wait(BEAT)
          for (let i = 1; i <= next.word.length; i++) {
            if (!alive) return
            cur = next.word.slice(0, i)
            setText(cur)
            await wait(TYPE)
          }
          setLive(false)
          await wait(next === HOME ? HOME_HOLD : HOLD)
        }
      }
    }
    void run()
    return () => {
      alive = false
    }
  }, [reduced])

  return (
    <span className="dr-sel" data-above data-live={live || undefined}>
      <span className="dr-type" style={w === null ? undefined : { width: `${w}px` }}>
        {text}
        {/* A caret while it is being edited, and nothing once it settles. */}
        <em className="dr-caret" aria-hidden="true" />
        {/* The same glyphs, laid out and not drawn, purely to be measured. */}
        <span className="dr-type-sizer" ref={sizer} aria-hidden="true">
          {text}
        </span>
      </span>
      <i aria-hidden="true" />
      <i aria-hidden="true" />
      <i aria-hidden="true" />
      <i aria-hidden="true" />
      <b aria-hidden="true">{size}</b>
    </span>
  )
}
