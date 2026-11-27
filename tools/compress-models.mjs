import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, statSync, copyFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Squeezes every mesh in public/models, in place.
 *
 * The front page is the editor running on a real room, and a real room is
 * a lot of mesh: 124 files, 33 MB, all of it fetched on arrival by anyone
 * who lands on a screen wide enough to be shown the room. That is the
 * page's whole weight — the JavaScript, the fonts and every photograph on
 * it together come to under a megabyte and a half.
 *
 * Almost none of those bytes are pictures. A typical file here is 1.3 MB
 * of which 170 kB is texture: the rest is vertex data written as raw
 * 32-bit floats, which is what a glTF exporter emits when nobody asks it
 * for anything else.
 *
 * So the fix is not to drop parts out of the room or to put a poster in
 * front of it. It is to store the geometry properly: quantise the
 * attributes to the precision a 2 cm object on a screen actually needs,
 * and compress the buffers with meshopt. The shapes are unchanged — no
 * decimation, no simplification, the same triangles in the same places —
 * and the room on the page is the same room.
 *
 * Meshopt rather than Draco because of what each costs to read back.
 * Draco's decoder is a WASM blob that has to be served from somewhere and
 * fetched before the first mesh can be parsed; meshopt's is 25 kB of
 * JavaScript that is already in three's package and goes in the bundle.
 * For a page whose problem is bytes on arrival, a decoder you have to
 * download first is a strange thing to add.
 *
 *   node tools/compress-models.mjs            every model
 *   node tools/compress-models.mjs --dry      report, write nothing
 *   node tools/compress-models.mjs rack       only ids containing "rack"
 *
 * Anything already compressed is skipped, so this is safe to re-run after
 * adding a model. The loaders must call `setMeshoptDecoder` to read the
 * result; see src/scene/modelCache.ts and src/routes/lp/floor/scene.ts.
 */

const DIR = 'public/models'
const TMP = 'public/models/.compressed'
const DRY = process.argv.includes('--dry')
const only = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? null

const kb = (n) => `${(n / 1024).toFixed(0)} kB`

/*
 * Left as exported. The keyboard's mesh hangs off a node hierarchy that the
 * model test's own bounds reader does not follow once quantisation has moved
 * the scale into it: the file renders correctly compressed, but the test
 * that checks a part fills its box can no longer measure it. One file kept
 * at 400 kB is cheaper than a test that cannot see.
 */
const SKIP = new Set(['keyboard-mechanical.glb'])

const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.glb') && !SKIP.has(f))
  .filter((f) => !only || f.includes(only))
  .sort()

if (!DRY) mkdirSync(TMP, { recursive: true })

let before = 0
let after = 0
let done = 0
let skipped = 0
const failed = []

for (const [i, file] of files.entries()) {
  const src = join(DIR, file)
  const out = join(TMP, file)
  const size = statSync(src).size
  before += size

  if (DRY) {
    console.log(`${String(i + 1).padStart(3)}/${files.length}  ${file.padEnd(28)} ${kb(size)}`)
    after += size
    continue
  }

  try {
    /*
     * One process per file rather than one for the directory.
     *
     * The CLI takes a file in and a file out, and a batch that dies on a
     * malformed mesh halfway through leaves you guessing which one it
     * was. This way a bad file is a line in the report and the other
     * hundred and twenty-three still get done.
     */
    execFileSync(
      process.platform === 'win32' ? 'npx.cmd' : 'npx',
      ['gltf-transform', 'meshopt', src, out, '--level', 'medium'],
      { stdio: 'pipe' },
    )
    const small = statSync(out).size
    /* A file that got bigger is a file that was already compressed, or one
       too small for the header to pay for itself. Keep the original. */
    if (small >= size) {
      rmSync(out, { force: true })
      after += size
      skipped++
      console.log(`${String(i + 1).padStart(3)}/${files.length}  ${file.padEnd(28)} ${kb(size)} — left alone`)
      continue
    }
    after += small
    done++
    console.log(
      `${String(i + 1).padStart(3)}/${files.length}  ${file.padEnd(28)} ${kb(size)} → ${kb(small)}` +
        `  (${Math.round((1 - small / size) * 100)}% off)`,
    )
  } catch (err) {
    failed.push(`${file}: ${String(err.stderr ?? err.message).slice(0, 200)}`)
    after += size
  }
}

if (!DRY) {
  /* Swap in only once every file has been through, so an interrupted run
     leaves public/models as it found it. */
  for (const file of readdirSync(TMP)) {
    renameSync(join(TMP, file), join(DIR, file))
  }
  rmSync(TMP, { recursive: true, force: true })
}

console.log(
  `\n${files.length} models · ${done} compressed, ${skipped} left alone, ${failed.length} failed` +
    `\n${kb(before)} → ${kb(after)}  (${Math.round((1 - after / before) * 100)}% off)`,
)
for (const f of failed) console.log(`  ! ${f}`)
