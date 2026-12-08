import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import pkg from 'playwright'

/**
 * Films the front page's opening: Drafter being asked for a machine.
 *
 *   npm run dev                                (in another terminal)
 *   DEMO_URL=http://localhost:5173 node tools/make-hero.mjs
 *   ... --only=phone    one of the two takes
 *   ... --stills        every 15th frame, and no film
 *   ... --dark          the dashboard in its dark theme, for the front page's
 *                       dark mode: writes drafter-<take>-dark.mp4 / .jpg
 *
 * Two takes of the same turn. `desk` is the dashboard's whole window. `phone`
 * is the stage alone, squarer, because a three-column window on a phone is
 * text nobody can read; the page sets the words round it itself.
 *
 * What is real and what is not. The page, the tools, the parts, the checks and
 * the simulation are the product. The model is not called: its replies are the
 * few lines in `turn` below, and every figure in them is read back out of what
 * the tools answered or is checked by src/ai/drafter/demo.test.ts.
 */

const { chromium } = pkg
const BASE = process.env.DEMO_URL ?? 'http://localhost:5173'
const OUT = resolve('public/lp')
const STILLS = process.argv.includes('--stills')
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7)
const DARK = process.argv.includes('--dark')
const SUFFIX = DARK ? '-dark' : ''
const FPS = 30
const DT = 1000 / FPS
const ASK = 'Build a six-axis motion simulator for an 85 kg driver'

const TAKES = [
  { name: 'desk', view: { width: 1320, height: 825 }, scale: 1.5, out: [1600, 1000], rate: 2_600_000, run: 250 },
  { name: 'phone', view: { width: 1180, height: 860 }, scale: 1.6, out: [860, 740], rate: 1_300_000, run: 170, stage: true },
].filter((t) => !only || t.name === only)

const call = (id, name, args = {}) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } })

/** The model's side of the conversation, one reply a round. */
function turn(round, messages) {
  const said = (id) => {
    const m = messages.find((x) => x.role === 'tool' && x.tool_call_id === id)
    try {
      return JSON.parse(m.content)
    } catch {
      return {}
    }
  }
  if (round === 0) return { tool_calls: [call('d', 'use_design', { design: 'motion-simulator' })] }
  if (round === 1) return { tool_calls: [call('f', 'check_fit'), call('s', 'run_simulation'), call('b', 'bill_of_materials')] }
  const parts = said('d').parts?.length ?? 0
  const fit = said('f')
  const total = Math.round(said('b').total ?? 0).toLocaleString('en-US')
  return {
    content:
      `A racing cockpit on six 750 W servo legs. With an 85 kg driver each leg holds 270 N and can push 1280 N, so it has the strength to throw you about. ` +
      `${parts} parts, ${said('d').wires} wires${fit.overlaps?.length === 0 ? ', nothing touching that should not' : ''}. The parts come to $${total}.`,
  }
}

mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] })

for (const take of TAKES) {
  const FRAMES = resolve('marketing', `.frames-hero-${take.name}${SUFFIX}`)
  rmSync(FRAMES, { recursive: true, force: true })
  mkdirSync(FRAMES, { recursive: true })
  const name = (f) => join(FRAMES, `f${String(f).padStart(4, '0')}.jpg`)

  const context = await browser.newContext({ viewport: take.view, deviceScaleFactor: take.scale, colorScheme: DARK ? 'dark' : 'light' })
  /* The canvas as wide as its own divider lets it go, and the theme set
     outright rather than left to the machine. */
  await context.addInitScript((dark) => {
    localStorage.setItem('draftrig.dash.split.v1', '0.66')
    localStorage.setItem('draftrig.dash.theme.v1', dark ? 'dark' : 'light')
  }, DARK)
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('  page error:', String(e).slice(0, 200)))

  let round = 0
  let done = false
  const waiting = []
  await page.route('**/api/drafter', async (route) => {
    const req = route.request()
    if (req.method() === 'GET') {
      return route.fulfill({ json: { configured: true, model: 'claude-opus-5-5', provider: 'anthropic', vision: true, metered: true, billing: false } })
    }
    const body = JSON.parse(req.postData() ?? '{}')
    await new Promise((r) => waiting.push(r))
    const m = turn(round++, body.messages ?? [])
    if (!m.tool_calls) done = true
    return route.fulfill({ json: { message: { role: 'assistant', content: null, ...m }, finish: m.tool_calls ? 'tool_calls' : 'stop', model: 'claude-opus-5-5' } })
  })

  await page.clock.install({ time: new Date('2026-12-04T10:12:00') })
  await page.goto(`${BASE}/projects?dev-user=1`, { waitUntil: 'networkidle' })
  await page.waitForSelector('textarea', { timeout: 60_000 })
  /* The sidebar folded away, as its own button folds it. */
  await page.locator('button[aria-label*="idebar"], button[title*="idebar"]').first().click().catch(() => {})
  /* The renderer and the models it will want, fetched before the film rather than in it. */
  await page.evaluate(async () => {
    await import('/src/scene/Preview.tsx')
    await Promise.all(['racing-wheel', 'pc-tower'].map((m) => fetch(`/models/${m}.glb`).then((r) => r.arrayBuffer()).catch(() => null)))
  })
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 200))

  let frame = 0
  let clip
  const tick = async (n = 1, shoot = true) => {
    for (let i = 0; i < n; i++) {
      await page.clock.runFor(DT)
      await page.evaluate((dt) => {
        for (const a of document.getAnimations()) {
          const timing = a.effect?.getComputedTiming?.()
          const t = (Number(a.currentTime) || 0) + dt
          if (a.playState !== 'paused') a.pause()
          if (timing && Number.isFinite(timing.endTime) && t >= timing.endTime) a.finish()
          else a.currentTime = t
        }
      }, DT)
      await page.waitForTimeout(12)
      if (!shoot) continue
      if (!STILLS || frame % 15 === 0) await page.screenshot({ path: name(frame), type: 'jpeg', quality: 94, clip, timeout: 180_000 })
      frame++
      if (frame % 60 === 0) console.log(`  ${take.name} frame ${frame}`)
    }
  }
  const letGo = async () => {
    for (let i = 0; i < 200 && !waiting.length; i++) await tick(1, !take.stage || clip !== undefined)
    waiting.shift()?.()
    await page.waitForTimeout(150)
  }

  /* ---- the take ---- */
  const shoot = !take.stage
  await tick(12, shoot)
  await page.locator('textarea').first().focus()
  for (let i = 0; i < ASK.length; i += 2) {
    await page.keyboard.type(ASK.slice(i, i + 2))
    await tick(1, shoot)
  }
  await tick(10, shoot)
  await page.keyboard.press('Enter')
  await tick(8, shoot)
  await letGo()
  /* The canvas opens with the first part, and fetches its renderer off the clock. */
  for (let i = 0; i < 40 && !(await page.locator('.cv-stage').count()); i++) await tick(1, shoot)
  await page.waitForSelector('.cv-stage canvas', { timeout: 90_000 })
  await page.waitForTimeout(1500)
  if (take.stage) {
    /* The stage on its own: what is laid over it is for a pointer. */
    await page.addStyleTag({ content: '.bp-views,.bp-tools,.bp-hint{display:none!important}' })
    const b = await page.locator('.cv-stage').first().boundingBox()
    const w = Math.min(b.width, (b.height * take.out[0]) / take.out[1])
    const h = (w * take.out[1]) / take.out[0]
    clip = { x: b.x + (b.width - w) / 2, y: b.y + (b.height - h) / 2, width: w, height: h }
  }
  await tick(take.stage ? 8 : 0, false)
  /* The design goes down a few parts at a time. The models arrive off the clock. */
  for (let i = 0; i < 100; i++) await tick(1)
  await letGo()
  await tick(14)
  await letGo()
  for (let i = 0; i < 60 && !done; i++) await tick(1)
  await page.waitForTimeout(800)
  /* Running. A person would lean in for a look, so the film does. */
  if (!take.stage) {
    const b = await page.locator('.cv-stage canvas').first().boundingBox()
    await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.5)
  }
  await tick(take.run)
  const total = frame
  await context.close()
  console.log(`  ${take.name}: ${total} frames, ${(total / FPS).toFixed(1)} s`)
  if (STILLS) continue

  /* ---- encode, with the browser's own H.264 encoder ---- */
  const enc = await browser.newPage()
  await enc.route('**/__enc', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>encode</title>' }))
  await enc.route('**/__frame/*', (route) => route.fulfill({ path: name(Number(route.request().url().split('/').pop())), contentType: 'image/jpeg' }))
  await enc.goto(`${BASE}/__enc`)
  await enc.addScriptTag({ path: resolve('node_modules/mp4-muxer/build/mp4-muxer.js') })
  const made = await enc.evaluate(
    async ([count, fps, [w, h], bitrate]) => {
      const { Muxer, ArrayBufferTarget } = window.Mp4Muxer
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      ctx.imageSmoothingQuality = 'high'
      const grab = async (f) => createImageBitmap(await (await fetch(`/__frame/${f}`)).blob())
      const target = new ArrayBufferTarget()
      const muxer = new Muxer({ target, video: { codec: 'avc', width: w, height: h }, fastStart: 'in-memory' })
      const encoder = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => console.error(e) })
      encoder.configure({ codec: 'avc1.640032', width: w, height: h, bitrate, framerate: fps, latencyMode: 'quality' })
      /* The end dissolves into the beginning, so it can go round for ever. */
      const FADE = 14
      const first = await grab(0)
      for (let f = 0; f < count; f++) {
        const bitmap = await grab(f)
        ctx.globalAlpha = 1
        ctx.drawImage(bitmap, 0, 0, w, h)
        if (f >= count - FADE) {
          ctx.globalAlpha = (f - (count - FADE) + 1) / FADE
          ctx.drawImage(first, 0, 0, w, h)
        }
        bitmap.close()
        const vf = new VideoFrame(canvas, { timestamp: (f * 1e6) / fps, duration: 1e6 / fps })
        encoder.encode(vf, { keyFrame: f % (fps * 4) === 0 })
        vf.close()
        while (encoder.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 4))
      }
      await encoder.flush()
      muxer.finalize()
      /* The still a reader sees first is the finished machine. */
      const last = await grab(count - FADE - 2)
      ctx.globalAlpha = 1
      ctx.drawImage(last, 0, 0, w, h)
      const poster = canvas.toDataURL('image/jpeg', 0.84).split(',')[1]
      let s = ''
      const u = new Uint8Array(target.buffer)
      for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000))
      return { film: btoa(s), poster }
    },
    [total, FPS, take.out, take.rate],
  )
  const film = Buffer.from(made.film, 'base64')
  writeFileSync(join(OUT, `drafter-${take.name}${SUFFIX}.mp4`), film)
  writeFileSync(join(OUT, `drafter-${take.name}${SUFFIX}.jpg`), Buffer.from(made.poster, 'base64'))
  console.log(`  drafter-${take.name}${SUFFIX}.mp4  ${(film.length / 1e6).toFixed(1)} MB`)
  await enc.close()
  rmSync(FRAMES, { recursive: true, force: true })
}
await browser.close()
