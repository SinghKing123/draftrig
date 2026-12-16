import { Link } from 'react-router-dom'

/**
 * The ways into Draftrig, at the foot of the front page: the demo, a real
 * run of Drafter, and the machine builder, which runs in the browser. Rows with a rule between them, like a spec sheet, rather
 * than cards side by side.
 *
 * The program for Windows is left off until it is released: the owner did
 * not want a download offered that nobody can have yet (16 Dec 2026). The
 * row and its Download button, with the GitHub release link they were to
 * use, are in commit e6b6426.
 */

export function Ways({ wide }: { wide: boolean }) {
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
