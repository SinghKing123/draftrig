import { chromium } from 'playwright'
import { mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { Buffer } from 'node:buffer'

/**
 * Photographs the whole catalogue, one part at a time, for the front
 * page's part search.
 *
 * The search box on the landing page is the library panel with the
 * editor taken away: you type "socket" and the catalogue answers. That
 * only works if a result carries a picture of the thing, and the only
 * honest picture of a part in this product is the part itself rendered
 * by the editor — not an icon somebody drew, and not a rectangle at the
 * part's bounding size, which is what the old shelf tiles were.
 *
 * So this places each part on an empty document, lets the model loader
 * finish, frames it, and takes a small frame of the viewport. It writes
 * the index beside the images, because the index has to come from the
 * registry: parts are registered at import time and several files
 * register a family from a loop, so a list written by hand drifts the
 * day somebody adds a part.
 *
 *   node tools/shoot-thumbs.mjs            all 266
 *   node tools/shoot-thumbs.mjs socket     only ids matching "socket"
 *
 * BASE   dev server (default http://localhost:5174)
 * REDO   1 to re-shoot parts that already have a file
 * OUT    where the images go (default public/shots/parts)
 * LIMIT  stop after n parts
 * DEBUG  1 to print each part's size and checksum, which is how you
 *        see at a glance that two parts came out as the same picture
 */

const BASE = process.env.BASE ?? 'http://localhost:5174'
const REDO = process.env.REDO === '1'
/*
 * OUT elsewhere, when the dev server is the one being photographed.
 *
 * Vite watches `public/` and does a full page reload when anything
 * lands in it, so a tool that writes a file per part reloads the editor
 * it is photographing two hundred and sixty-six times. Shoot to a
 * scratch directory and copy the result in afterwards.
 */
const OUT = process.env.OUT ?? 'public/shots/parts'
const INDEX = 'src/routes/lp/library.gen.ts'
const only = process.argv[2] ?? null
const LIMIT = Number(process.env.LIMIT ?? 0)

/*
 * Shot at window size and written small.
 *
 * The window has to be a desktop window or the editor lays itself out
 * for a phone and the chrome this hides is a different chrome. The
 * file has to be small: a result row shows it at about 64 px wide, so
 * 400 x 300 is already twice what the densest screen asks for, and two
 * hundred and sixty-six of them have to be a download somebody can
 * afford. So the canvas is read and redrawn at size in the page —
 * `preserveDrawingBuffer` is on in the viewport, which is what makes
 * `toDataURL` return the frame that is actually on screen rather than
 * a cleared buffer.
 */
const WINDOW = { width: 960, height: 960 }
const THUMB = { w: 440, h: 440 }

/*
 * The margin left round the part when the frame is cropped to it.
 *
 * Frame-all leaves the margin a person wants when they are about to work
 * on the thing, and in a tile the size of a stamp that margin is most of
 * the picture: what it was leaving was a 5mm LED about ten pixels tall
 * in the middle of an empty floor.
 *
 * So the part is measured rather than guessed at. The frame is read
 * back, the pixels that are not the background give the part's extent,
 * and the shot is cropped square on that. Every part ends up the same
 * size in its tile whatever shape it is, and nothing is ever clipped.
 *
 * The crop is where the device scale factor below goes: at three pixels
 * to one even the smallest part is several hundred pixels across before
 * it is cut out, so cropping to it costs nothing. Moving the camera in
 * instead — which is the obvious way — stops the viewport rendering
 * from the first big step onwards, and every part after it is
 * photographed as whatever was last on screen.
 */
const PAD = 0.1

mkdirSync(OUT, { recursive: true })

/** Chrome off, canvas full bleed — the same stripping the reel shots use. */
const BARE = `
  .app { grid-template-rows: 1fr !important; }
  .app-body { grid-template-columns: 1fr !important; }
  .panel, .console, .statusbar, .topbar, .ai-fab, .bom-tab,
  .vp-toolbar, .vp-hint, .vp-modes, .wire-colors, .vp-stats { display: none !important; }
  .app-center { border: 0 !important; }
`

const browser = await chromium.launch({ channel: 'msedge' })
const page = await browser.newPage({ viewport: WINDOW, deviceScaleFactor: 3 })
/*
 * Where the part is in the frame, in pixels, read off the canvas.
 *
 * Each row is compared against its own two end pixels rather than
 * against one colour for the whole frame. The viewport is not one
 * colour: there is a floor, and above it a void, and the seam between
 * them crosses most of these shots — measured against a single corner
 * pixel every part came back as wide as the frame, because the floor is
 * not the sky. A row's own ends are the background at that height,
 * whichever side of the horizon it falls.
 *
 * Installed once and called once per part, to crop on.
 */
await page.addInitScript(() => {
  /*
   * One probe canvas for the whole run, not one per look.
   *
   * A fresh 2d canvas per part is two a part and five hundred over a
   * catalogue, and a browser keeps only so many contexts alive: past
   * the limit it drops the oldest, which is the viewport's WebGL one.
   */
  let probe = null
  let pg = null
  const read = () => {
    const src = document.querySelector('canvas')
    if (!src) return null
    if (!probe) {
      probe = document.createElement('canvas')
      pg = probe.getContext('2d', { willReadFrequently: true })
    }
    if (probe.width !== src.width || probe.height !== src.height) {
      probe.width = src.width
      probe.height = src.height
    }
    pg.clearRect(0, 0, src.width, src.height)
    pg.drawImage(src, 0, 0)
    const w = src.width
    const px = pg.getImageData(0, 0, w, src.height).data
    let x0 = w
    let y0 = src.height
    let x1 = -1
    let y1 = -1
    for (let y = 0; y < src.height; y++) {
      const row = y * w * 4
      const r0 = px[row]
      const g0 = px[row + 1]
      const b0 = px[row + 2]
      const e = row + (w - 1) * 4
      const r1 = px[e]
      const g1 = px[e + 1]
      const b1 = px[e + 2]
      for (let x = 1; x < w - 1; x++) {
        const i = row + x * 4
        const dl = Math.abs(px[i] - r0) + Math.abs(px[i + 1] - g0) + Math.abs(px[i + 2] - b0)
        const dr = Math.abs(px[i] - r1) + Math.abs(px[i + 1] - g1) + Math.abs(px[i + 2] - b1)
        if (Math.min(dl, dr) > 18) {
          if (x < x0) x0 = x
          if (x > x1) x1 = x
          if (y < y0) y0 = y
          if (y > y1) y1 = y
        }
      }
    }
    if (x1 < x0 || y1 < y0) return null
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, cw: src.width, ch: src.height }
  }
  window.__thumbBox = read

  localStorage.setItem('tour.seen.v1', '1')
  localStorage.setItem('draftrig.nav.seen.v1', '1')
  localStorage.setItem('draftrig.used.v1', '1')
  localStorage.setItem('draftrig.console.open.v1', '0')
  localStorage.setItem('draftrig.bom.open.v1', '0')
})

const errors = []
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text().slice(0, 160))
})
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 160)))

await page.goto(BASE + '/app', { waitUntil: 'networkidle' })
await page.waitForFunction(() => typeof window.draftrig?.parts?.allParts === 'function', { timeout: 40000 })
await page.addStyleTag({ content: BARE })

/* The registry, as the editor's own library panel reads it. */
const catalogue = await page.evaluate(() => {
  const { allParts, CATEGORY_META } = window.draftrig.parts
  return allParts().map((p) => {
    const meta = CATEGORY_META[p.category]
    return {
      id: p.id,
      name: p.name,
      category: p.category,
      section: meta ? meta.section : 'Other',
      label: meta ? meta.label : p.category,
      blurb: p.blurb ?? '',
      tags: p.tags ?? [],
    }
  })
})

const picked = only ? catalogue.filter((p) => p.id.includes(only) || p.name.toLowerCase().includes(only)) : catalogue
/** LIMIT=n stops after n parts, for trying a change without the catalogue. */
const wanted = LIMIT ? picked.slice(0, LIMIT) : picked
console.log(`${catalogue.length} parts in the registry, ${wanted.length} to shoot\n`)

const done = []
const failed = []

for (const [i, part] of wanted.entries()) {
  const file = `${OUT}/${part.id}.jpg`
  if (!REDO && existsSync(file)) {
    done.push(part.id)
    continue
  }

  /*
   * Wait for the editor to be there, every time, not just at the start.
   *
   * A run of this takes twenty minutes, and anything that reloads the
   * page in that time — a file saved into the project, the dev server
   * restarting on a config change — empties `window.draftrig` for a few
   * seconds. Without this the next part throws on a page that is merely
   * mid-boot, and takes the remaining hundred and twenty with it.
   */
  await page.waitForFunction(() => Boolean(window.draftrig?.doc), null, { timeout: 60_000 })

  const before = errors.length
  const ok = await page.evaluate((id) => {
    const d = window.draftrig.doc.getState()
    d.newDoc()
    const inst = d.addPart(id, [0, 0, 0])
    if (!inst) return false
    /* No grid, no ports, no gizmo: a catalogue picture of the part, not
       a picture of the part in a workspace. The floor the parts used to
       stand on put a blue grid behind two hundred and sixty-six tiles
       and made them all look like the same picture. */
    d.setView({ grid: false, ports: false, gizmo: false, labels: false })
    window.draftrig.doc.getState().select([])
    window.draftrig.doc.getState().requestFrame('all')
    return true
  }, part.id)

  if (!ok) {
    failed.push(`${part.id}: addPart returned nothing`)
    continue
  }

  /* The glb lands after the part does, and the frame request is a token
     the viewport acts on next tick, so both need waiting out. The
     second deselect is not redundant: placing a part selects it, and a
     selected part wears a transform gizmo that would be photographed
     as though it were part of the thing. */
  await page.waitForTimeout(1700)
  await page.evaluate(() => {
    const d = window.draftrig.doc.getState()
    d.select([])
    d.requestFrame('all')
  })
  await page.waitForTimeout(800)

  const data = await page.evaluate(
    ([w, h, pad]) => {
      const src = document.querySelector('canvas')
      if (!src) return null
      /*
       * Draw the frame here rather than trusting the one on screen.
       *
       * What the canvas is showing is whatever the render loop last got
       * round to, and over a run of hundreds of parts it stops keeping
       * up — the readback then returns the part before, and once it
       * stalls it returns the same part for the rest of the catalogue.
       * One explicit render against the live scene and camera makes the
       * photograph of the part a photograph of that part.
       */
      const dr = window.draftrig
      const cam = dr.camera?.controls?.object
      if (dr.gl && dr.scene && cam) dr.gl.render(dr.scene, cam)
      const box = window.__thumbBox()
      /* The same canvas every time, for the reason in __thumbBox. */
      const out = (window.__thumbOut ??= document.createElement('canvas'))
      out.width = w
      out.height = h
      const g = out.getContext('2d')
      g.imageSmoothingQuality = 'high'
      if (box) {
        /* Square, on the middle of the part, with room round it. Never
           larger than the frame itself, or the crop reads from outside
           the canvas and comes back with a black band. */
        const side = Math.min(
          Math.min(src.width, src.height),
          Math.max(box.w, box.h) * (1 + pad * 2),
        )
        const cx = box.x + box.w / 2
        const cy = box.y + box.h / 2
        const sx = Math.min(Math.max(0, cx - side / 2), src.width - side)
        const sy = Math.min(Math.max(0, cy - side / 2), src.height - side)
        g.drawImage(src, sx, sy, side, side, 0, 0, w, h)
      } else {
        /* Nothing found: cover, which is what this did before it could
           measure anything. */
        const scale = Math.max(w / src.width, h / src.height)
        g.drawImage(src, (w - src.width * scale) / 2, (h - src.height * scale) / 2,
          src.width * scale, src.height * scale)
      }
      return out.toDataURL('image/jpeg', 0.78)
    },
    [THUMB.w, THUMB.h, PAD],
  )

  if (!data) {
    failed.push(`${part.id}: no canvas`)
    continue
  }
  const bytes = Buffer.from(data.split(',')[1], 'base64')
  writeFileSync(file, bytes)
  if (process.env.DEBUG === '1') {
    const sum = createHash('md5').update(bytes).digest('hex').slice(0, 8)
    console.log(`    ${part.id.padEnd(24)} ${String(Math.round(bytes.length / 1024)).padStart(3)} kB  ${sum}`)
  }

  const fresh = errors.slice(before)
  if (fresh.length) failed.push(`${part.id}: ${fresh.join(' | ')}`)
  done.push(part.id)
  if (i % 20 === 0) console.log(`  ${String(i).padStart(3)} / ${wanted.length}  ${part.id}`)
}

/* Only the parts that have a picture go in the index: a result row with
   a hole where the part should be is worse than one fewer result. */
const shot = new Set(done)
const rows = catalogue
  .filter((p) => shot.has(p.id) || existsSync(`${OUT}/${p.id}.jpg`))
  .map((p) => {
    const tags = p.tags.slice(0, 10).join(' ')
    const esc = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
    return `  { id: '${p.id}', n: '${esc(p.name)}', s: '${esc(p.section)}', c: '${esc(p.label)}', t: '${esc(tags)}' },`
  })

writeFileSync(
  INDEX,
  `/**
 * The catalogue, for the front page's part search. GENERATED.
 *
 *   node tools/shoot-thumbs.mjs
 *
 * Written from the registry rather than by hand, because parts are
 * registered at import time and several files register a family from a
 * loop — a list typed in here drifts the day somebody adds a part. The
 * picture for each row is \`/shots/parts/<id>.jpg\`, shot by the same
 * tool out of the editor's own viewport.
 */

export interface LibRow {
  id: string
  /** Name, as the library panel shows it. */
  n: string
  /** Section heading, e.g. "AV & cinema". */
  s: string
  /** Category label within the section. */
  c: string
  /** Search tags, space separated. */
  t: string
}

export const LIBRARY: LibRow[] = [
${rows.join('\n')}
]
`,
  'utf8',
)

await browser.close()
console.log(`\n${done.length} shot, ${failed.length} with errors, index at ${INDEX}`)
for (const f of failed.slice(0, 20)) console.log('  ! ' + f)
