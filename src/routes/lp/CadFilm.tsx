import { useEffect, useRef, useState } from 'react'
import { REDUCED, useMedia } from '@/ui/motion'

/**
 * Drafter, drawing a steel stair.
 *
 * The film is the one on /demo: a real run, in which every round went to
 * Claude and came back, filmed in the program with the waiting cut out
 * (tools/reel/cadrig/jeffsimon.mjs, cut by cut-wide.mjs). The file is
 * shared with that page so there is one film to keep, and it is already
 * served through the Worker for Safari's byte ranges (wrangler.jsonc).
 *
 * A computer plays it straight away, muted. A phone gets the last frame,
 * which is the finished drawing, and a button: 17 MB is not something to
 * spend on somebody's data plan without asking.
 */

const FILM = '/demo/recording.mp4'
/* the film's music (tools/reel/cadrig/cut-wide.mjs), chosen by the owner 17 Dec 2026 */
export const MUSIC = {
  title: '“Neon”',
  url: 'https://www.scottbuckley.com.au/library/neon/',
  licence: 'https://creativecommons.org/licenses/by/4.0/',
}
const POSTER = '/demo/poster.jpg'
const ALT =
  'Draftrig on Windows: Drafter draws an egress stair stringer from a written description, with the treads, the hole layout on the web, the dimensions and a title block.'

export function CadFilm() {
  const reduced = useMedia(REDUCED)
  const phone = useMedia('(max-width: 760px)')
  const film = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const ask = phone || reduced

  useEffect(() => {
    if (!ask) film.current?.play().catch(() => {})
  }, [ask])

  const toggle = (): void => {
    const v = film.current
    if (!v) return
    if (v.paused) v.play().catch(() => {})
    else v.pause()
  }

  return (
    <figure className="cf">
      <div className="cf-film" data-playing={playing || undefined}>
        <video
          ref={film}
          src={FILM}
          poster={POSTER}
          width={1920}
          height={1080}
          aria-label={ALT}
          muted
          loop
          playsInline
          preload={ask ? 'none' : 'auto'}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
        />
        {ask && !playing ? (
          <button className="cf-big" type="button" onClick={toggle} aria-label="Play the film">
            <svg width="22" height="22" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
              <path d="M2.5 1v10l8-5z" />
            </svg>
          </button>
        ) : (
          <button className="cf-small" type="button" onClick={toggle} aria-label={playing ? 'Pause the film' : 'Play the film'}>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
              {playing ? <path d="M2 1h3v10H2zM7 1h3v10H7z" /> : <path d="M2.5 1v10l8-5z" />}
            </svg>
          </button>
        )}
      </div>
      <figcaption className="cf-cap">
        <span>An egress stair stringer, drawn by Drafter from a written description. A real run, with the waiting cut out.</span>
        <a href="/demo/index.html">Watch with sound</a>
        {/* the licence (CC BY 4.0) asks for this credit wherever the film is shown */}
        <small className="cf-music">
          Music: <a href={MUSIC.url}>{MUSIC.title}</a> by Scott Buckley, released under <a href={MUSIC.licence}>CC BY 4.0</a>.
        </small>
      </figcaption>
    </figure>
  )
}
