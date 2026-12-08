import { useEffect, useRef, useState } from 'react'
import { REDUCED, useMedia } from '@/ui/motion'

/**
 * Drafter, being used.
 *
 * Filmed from the dashboard itself by tools/make-hero.mjs, so it looks the way
 * it looks when you are using it: the request, the steps as they tick off, and
 * the machine going together in the canvas and then running.
 *
 * A phone gets the machine filmed on its own, with the request and the canvas's
 * own status line set round it as text. The whole window shrunk to a phone's
 * width is a picture of words nobody can read.
 *
 * Each take is filmed twice, once per theme (make-hero.mjs --dark), so the
 * page's dark mode shows the dashboard's dark mode rather than a white window.
 */

const ASK = 'Build a six-axis motion simulator for an 85 kg driver'
const ALT = 'A racing cockpit on six servo legs goes together in Draftrig, then starts to move.'

export function HeroFilm({ dark = false }: { dark?: boolean }) {
  const reduced = useMedia(REDUCED)
  const phone = useMedia('(max-width: 760px)')
  const film = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const file = `drafter-${phone ? 'phone' : 'desk'}${dark ? '-dark' : ''}`

  useEffect(() => {
    if (!reduced) film.current?.play().catch(() => {})
  }, [reduced, file])

  const toggle = (): void => {
    const v = film.current
    if (!v) return
    if (v.paused) v.play().catch(() => {})
    else v.pause()
  }

  return (
    <figure className="hf">
      {phone && <p className="hf-ask">{ASK}</p>}
      <div className="hf-film">
        <video
          key={file}
          ref={film}
          src={`/lp/${file}.mp4`}
          poster={`/lp/${file}.jpg`}
          width={phone ? 860 : 1600}
          height={phone ? 740 : 1000}
          aria-label={ALT}
          muted
          loop
          playsInline
          preload={reduced ? 'none' : 'auto'}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
        />
        <button onClick={toggle} aria-label={playing ? 'Pause the film' : 'Play the film'}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
            {playing ? <path d="M2 1h3v10H2zM7 1h3v10H7z" /> : <path d="M2.5 1v10l8-5z" />}
          </svg>
        </button>
      </div>
      {phone && (
        <figcaption className="hf-status">
          <span>70 parts</span>
          <span>89 wires</span>
          <b>$6,540</b>
        </figcaption>
      )}
    </figure>
  )
}
