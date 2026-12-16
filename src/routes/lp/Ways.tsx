import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BRAND } from '@/brand'

/**
 * The three ways into Draftrig, at the foot of the front page.
 *
 * The program on Windows first, because that is where the CAD is; then
 * Drafter on its own, for a question that needs no drawing; then the
 * machine builder, which runs in the browser. Rows with a rule between
 * them, like a spec sheet, rather than three cards side by side.
 */

/**
 * Where the Windows installer is. Empty shows "Download soon": the owner
 * is holding the release (15 Dec 2026). The site's host does not take a
 * file this size; the plan is a GitHub release, whose `latest` link is
 * https://github.com/draftrig/desktop/releases/latest/download/Draftrig-Setup.exe
 */
const DOWNLOAD_URL = ''
const SIZE = '133 MB'
const PAGE = `https://${BRAND.domain}/desktop`

function Download({ wide }: { wide: boolean }) {
  const [copied, setCopied] = useState(false)
  if (!wide) {
    /* A phone cannot run it, so it is offered the link to carry to a computer. */
    const send = async (): Promise<void> => {
      try {
        if (navigator.share) await navigator.share({ title: `${BRAND.name} for Windows`, url: PAGE })
        else {
          await navigator.clipboard.writeText(PAGE)
          setCopied(true)
        }
      } catch {
        /* Closing the share sheet is not an error. */
      }
    }
    return (
      <button type="button" className="dr-btn dr-btn-ghost" onClick={send}>
        {copied ? 'Link copied' : 'Send the link to your PC'}
      </button>
    )
  }
  return DOWNLOAD_URL ? (
    <a className="dr-btn dr-btn-ghost" href={DOWNLOAD_URL}>
      Download
      <span className="arr" aria-hidden="true" />
    </a>
  ) : (
    <span className="dr-btn dr-btn-ghost dr-way-soon" aria-disabled="true">
      Download soon
    </span>
  )
}

export function Ways({ wide }: { wide: boolean }) {
  return (
    <ol className="dr-ways">
      <li id="desktop">
        <div className="dr-way-name">
          <h3>For Windows</h3>
          <span>Windows 10 and 11 · {SIZE}</span>
        </div>
        <p>The whole program: drawings, 3D parts and sheets, free. Drafter comes with {BRAND.name} Pro. DXF and STEP files open straight from your folders.</p>
        <Download wide={wide} />
      </li>
      <li>
        <div className="dr-way-name">
          <h3>Drafter</h3>
          <span>Works on a phone</span>
        </div>
        <p>Only the assistant. Ask about a part, a standard, a load or a price, and the answer comes back in words and numbers.</p>
        <Link className="dr-btn dr-btn-ghost" to="/drafter">
          Ask Drafter
          <span className="arr" aria-hidden="true" />
        </Link>
      </li>
      <li>
        <div className="dr-way-name">
          <h3>Machine builder</h3>
          <span>In the browser</span>
        </div>
        <p>Whole machines from real parts: frames, motors, drives and the wiring between them, with a bill of materials.</p>
        <Link className="dr-btn dr-btn-ghost" to="/projects">
          {wide ? 'Open the builder' : 'See the builds'}
          <span className="arr" aria-hidden="true" />
        </Link>
      </li>
    </ol>
  )
}
