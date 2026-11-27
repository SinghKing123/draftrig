import { createServer } from 'node:http'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import pkg from 'playwright'

/**
 * Films the advert at /reel into a 1080 x 1920 MP4.
 *
 *   npm run dev                      (in another terminal)
 *   node tools/make-reel.mjs a               one cut
 *   node tools/make-reel.mjs --all           every cut
 *   node tools/make-reel.mjs b --stills      a few frames only, to look at
 *
 * Cuts: a, b. Filmed at three times the size and scaled down, which is
 * what makes the edges clean.
 *
 * Two passes. The first asks the page for each frame in turn and
 * photographs it — the page is a function of the frame number, so a slow
 * frame costs time and nothing else. The second hands the photographs to
 * the browser's own H.264 encoder and writes the file, which is why this
 * needs no ffmpeg: Edge on Windows already has an encoder in it.
 */

const { chromium } = pkg
const BASE = process.env.REEL_URL ?? 'http://localhost:5173/reel'
const OUT = resolve('marketing')
const STILLS = process.argv.includes('--stills')
const ALL = ['a', 'b']
const asked = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const cuts = process.argv.includes('--all') || !asked.length ? ALL : asked
const W = 1080
const H = 1920

mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ channel: 'msedge' })

for (const cutName of cuts) {
  const FRAMES = join(OUT, `.frames-${cutName}`)
  const FILE = join(OUT, `draftrig-reel-${cutName}.mp4`)
  rmSync(FRAMES, { recursive: true, force: true })
  mkdirSync(FRAMES, { recursive: true })
  console.log(`== ${cutName}`)

  const page = await browser.newPage({ viewport: { width: W / 2, height: H / 2 }, deviceScaleFactor: Number(process.env.REEL_SCALE ?? 3) })
  page.on('pageerror', (e) => console.log('  page error:', String(e).slice(0, 200)))
  await page.goto(`${BASE}?cut=${cutName}`, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => Boolean(window.__reel), null, { timeout: 60_000 })
  const { total, fps } = await page.evaluate(() => ({ total: window.__reel.total, fps: window.__reel.fps }))
  const name = (f) => join(FRAMES, `f${String(f).padStart(4, '0')}.jpg`)

  /*
   * Every shot is visited once before filming, and waited on. A part's
   * model is fetched the first time it is drawn; without this the first
   * second of each shot would be filmed with plain solids standing in for
   * meshes that arrive a moment later.
   */
  for (let f = 0; f < total; f += 12) {
    await page.evaluate((n) => window.__reel.seek(n), f)
    await page.waitForTimeout(250)
  }
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(1500)

  const list = STILLS ? [40, 100, 172, 240, 310, 380, total - 4] : [...Array(total).keys()]
  for (const f of list) {
    await page.evaluate((n) => window.__reel.seek(n), f)
    await page.screenshot({ path: name(f), type: 'jpeg', quality: 95, timeout: 180_000 })
    if (f % 90 === 0) console.log(`  frame ${f} / ${total}`)
  }
  await page.close()
  if (STILLS) {
    console.log(`  stills in ${FRAMES}`)
    continue
  }

  /* ---- encode ---- */

  const muxer = readFileSync(resolve('node_modules/mp4-muxer/build/mp4-muxer.mjs'))
  const html = `<!doctype html><meta charset="utf-8"><script type="module">
  import { Muxer, ArrayBufferTarget } from '/muxer.mjs'
  window.encode = async (total, fps, w, h) => {
    const target = new ArrayBufferTarget()
    const mux = new Muxer({ target, video: { codec: 'avc', width: w, height: h }, fastStart: 'in-memory' })
    let failed = null
    const enc = new VideoEncoder({ output: (chunk, meta) => mux.addVideoChunk(chunk, meta), error: (e) => (failed = String(e)) })
    enc.configure({ codec: 'avc1.640028', width: w, height: h, bitrate: 18_000_000, framerate: fps })
    for (let f = 0; f < total; f++) {
      const bmp = await createImageBitmap(await (await fetch('/f/' + f)).blob(), { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' })
      const frame = new VideoFrame(bmp, { timestamp: Math.round((f * 1e6) / fps), duration: Math.round(1e6 / fps) })
      enc.encode(frame, { keyFrame: f % fps === 0 })
      frame.close(); bmp.close()
      while (enc.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 4))
      if (failed) throw new Error(failed)
    }
    await enc.flush()
    mux.finalize()
    await fetch('/out', { method: 'POST', body: target.buffer })
    return target.buffer.byteLength
  }
  </script>`

  const server = createServer((req, res) => {
    if (req.url === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end(html)
    if (req.url === '/muxer.mjs') return res.writeHead(200, { 'content-type': 'text/javascript' }).end(muxer)
    if (req.url?.startsWith('/f/')) {
      const file = name(Number(req.url.slice(3)))
      if (!existsSync(file)) return res.writeHead(404).end()
      res.writeHead(200, { 'content-type': 'image/jpeg' })
      return createReadStream(file).pipe(res)
    }
    if (req.url === '/out' && req.method === 'POST') {
      const out = createWriteStream(FILE)
      req.pipe(out)
      return out.on('finish', () => res.writeHead(200).end('ok'))
    }
    res.writeHead(404).end()
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const port = server.address().port

  console.log('encoding')
  const enc = await browser.newPage()
  await enc.goto(`http://127.0.0.1:${port}/`)
  await enc.waitForFunction(() => Boolean(window.encode))
  await enc.evaluate(([t, r, w, h]) => window.encode(t, r, w, h), [total, fps, W, H])
  await enc.close()
  server.close()
  rmSync(FRAMES, { recursive: true, force: true })

  console.log(`${FILE}  ${(statSync(FILE).size / 1e6).toFixed(1)} MB  ${(total / fps).toFixed(1)} s`)
}

await browser.close()
