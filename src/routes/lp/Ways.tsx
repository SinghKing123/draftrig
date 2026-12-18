import { BRAND } from '@/brand'
import { ContactButton } from './Contact'

/**
 * The ways into Draftrig, at the foot of the front page: the demo, a real
 * run of Drafter, and the program for Windows. Rows with a rule between
 * them, like a spec sheet, rather than cards side by side.
 *
 * The Windows trial is not downloadable yet. A business can ask for it
 * through Contact us (owner, 16 Dec 2026). The row's old Download button,
 * with the GitHub release link it was to use, is in commit e6b6426.
 *
 * The machine builder had a row here until 16 Dec 2026, when the owner
 * took it off the front page.
 */

export function Ways() {
  return (
    <ol className="dr-ways">
      <li>
        <div className="dr-way-name">
          <h3>See it work</h3>
          <span>A real session, about 2 minutes</span>
        </div>
        <p>Drafter draws a gate panel for the waterjet and an approval drawing, then models a machined bearing block in 3D and puts it on a sheet.</p>
        {/* a plain link to the file: /demo is a static page, not a route in this app */}
        <a className="dr-btn dr-btn-ghost" href="/demo/index.html">
          Watch the demo
          <span className="arr" aria-hidden="true" />
        </a>
      </li>
      <li>
        <div className="dr-way-name">
          <h3>{BRAND.name} for Windows</h3>
          <span>Trial download</span>
        </div>
        <p>The trial download is not available yet. If you have a business, contact us and we can provide it.</p>
        <ContactButton className="dr-btn dr-btn-ghost">Contact us</ContactButton>
      </li>
    </ol>
  )
}
