import { useEffect, useRef, useState } from 'react'
import { REDUCED, useMedia } from '@/ui/motion'

/**
 * One frame of the program at a time, naming the workspace it is in.
 *
 * Drawing, 3D and Sheet, each filmed in a light and a dark theme so the
 * frame follows the page's. Half the measure and behind a tab strip, so
 * the pictures read as an index of the program rather than a slideshow.
 *
 * It moves on its own so a reader who never clicks still sees there are
 * three, and stops the moment somebody chooses a tab.
 */

interface Screen {
  /** The workspace or panel, as the editor labels it. */
  tab: string
  src: string
  /** The same frame on a dark ground, where there is one. */
  dark?: string
  name: string
  alt: string
}

const SCREENS: Screen[] = [
  {
    tab: 'Drawing',
    src: '/shots/cad/drawing-light.jpg',
    dark: '/shots/cad/drawing-dark.jpg',
    name: 'NEMA 23 motor plate',
    alt: 'A NEMA 23 motor plate drawn and dimensioned in Draftrig: the bolt square, the pilot bore and four mounting slots',
  },
  {
    tab: '3D',
    src: '/shots/cad/part-light.jpg',
    dark: '/shots/cad/part-dark.jpg',
    name: 'Mounting block',
    alt: 'A mounting block modelled in Draftrig: a base with rounded corners, eight bolt holes and a bored boss, beside the list of features that make it',
  },
  {
    tab: 'Sheet',
    src: '/shots/cad/sheet-light.jpg',
    dark: '/shots/cad/sheet-dark.jpg',
    name: 'Mounting block, A3 at 1:1',
    alt: 'Top, front and side views of the mounting block with hidden edges, dimensions and a title block on an A3 sheet',
  },
]

/** Long enough to look at the frame, short enough to see it is a set. */
const DWELL = 4200

export function Screens({ dark = false }: { dark?: boolean }) {
  const reduced = useMedia(REDUCED)
  const [at, setAt] = useState(0)
  const [held, setHeld] = useState(false)
  const chosen = useRef(false)

  useEffect(() => {
    if (reduced || held || chosen.current) return
    const id = setInterval(() => setAt((i) => (i + 1) % SCREENS.length), DWELL)
    return () => clearInterval(id)
  }, [reduced, held])

  const pick = (i: number) => {
    chosen.current = true
    setAt(i)
  }

  const cur = SCREENS[at]

  return (
    <div
      className="dr-screens"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocusCapture={() => setHeld(true)}
      onBlurCapture={() => setHeld(false)}
    >
      <div className="dr-screens-tabs" role="tablist" aria-label="Workspaces">
        {SCREENS.map((s, i) => (
          <button
            key={s.tab}
            type="button"
            role="tab"
            aria-selected={i === at}
            className={i === at ? 'on' : undefined}
            onClick={() => pick(i)}
          >
            {s.tab}
          </button>
        ))}
      </div>

      <div className="dr-screens-stage">
        {SCREENS.map((s, i) => (
          <img
            key={s.tab}
            src={dark && s.dark ? s.dark : s.src}
            alt={s.alt}
            width={1600}
            height={1000}
            className={i === at ? 'on' : undefined}
            /* The first is on screen when the section arrives; the rest
               are fetched as the strip reaches them. */
            loading={i === 0 ? 'eager' : 'lazy'}
            decoding="async"
            aria-hidden={i === at ? undefined : true}
          />
        ))}
      </div>

      <div className="dr-plate-bar">
        <strong>{cur.name}</strong>
      </div>
    </div>
  )
}
