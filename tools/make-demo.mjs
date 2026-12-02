import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import pkg from 'playwright'

/**
 * Films the real dashboard being used, into a 1080 x 1920 MP4.
 *
 *   npm run dev                          (in another terminal)
 *   node tools/make-demo.mjs studio      one cut
 *   node tools/make-demo.mjs --all
 *   node tools/make-demo.mjs quad --stills    every 15th frame only
 *
 * What is real and what is not. The page is the product: the dashboard's
 * own chat, its own tools placing parts and running wires in the live
 * document, its own canvas, parts list and schematic. The one thing
 * standing in is the model. Its replies come from this file, which reads
 * a template build and asks for it part by part through the same tool
 * calls a model makes, so the film can be made without a key and comes
 * out the same every time.
 *
 * Time is the page's own clock, stepped a thirtieth of a second per
 * frame, so the film is smooth however long a frame takes to draw.
 */

const { chromium } = pkg
const BASE = process.env.DEMO_URL ?? 'http://localhost:5173'
const OUT = resolve(process.argv.includes('--reel') ? 'marketing/ai-reels' : 'marketing')
/* --learn runs the turn unfilmed, only to find the wires the tools refuse. */
const LEARN = process.argv.includes('--learn')
const STILLS = LEARN || process.argv.includes('--stills')
/* A reel: tall only, dark, with a line of words to open on, captions over the take and a card to end on. */
const REEL = process.argv.includes('--reel')
const HOOK = REEL ? 40 : 0
const END = REEL ? 66 : 0
const FPS = 30
const W = 1280
const H = 800
const SCALE = 2
/* The film: a camera moving over the desktop page, cut twice — wide for
   the site, tall for a phone feed. */
const FORMATS = [
  { name: 'wide', w: 1920, h: 1080, suffix: '' },
  { name: 'tall', w: 1080, h: 1920, suffix: '-tall' },
].filter((f) => !process.argv.includes('--reel') || f.name === 'tall')

const CUTS = {
  studio: {
    starter: 'studio-desk', ask: 'Design a studio desk with an ultrawide, monitors and a mic arm', then: ['orbit', 'parts', 'build'], skip: ['w37', 'w38'],
    hook: 'I typed my *dream desk*.', mid: 'Every monitor, cable and socket, *placed for real*', after: 'To scale. *Priced.* Yours to edit.',
  },
  quad: {
    starter: 'quadcopter', ask: 'Build a quadcopter with four motors and a flight controller', then: ['orbit', 'schematic', 'parts'],
    hook: '*One sentence.* One quadcopter.', mid: 'Motors, ESCs, flight controller, *wired live*', after: 'The *schematic* draws itself.',
  },
  droid: {
    starter: 'droid-sound', ask: 'Hide an ESP32 and a speaker in my R4 droid so it plays my own sounds', then: ['orbit', 'parts'], hide: ['toy-astromech', 'Mount plate'],
    hook: 'I asked AI to *hide a speaker* in my droid.', mid: 'It designed a *printed pod* that snaps on with magnets', after: 'Parts list. *$24.* Ready to print.',
  },
  xbox: {
    starter: 'xbox-desk', ask: 'Set up my Xbox Series X on my desk with a monitor', then: ['orbit', 'parts'],
    hook: 'I typed my *Xbox setup*.', mid: 'A Series X at its *real size*, cords and all', after: 'One socket. *2 amps.* It fits.',
  },
  kitchen: {
    starter: 'kitchen-counter', ask: 'Put my air fryer and kettle on the counter and plug them in', then: ['orbit', 'parts'],
    hook: 'Will my *air fryer and kettle* trip the breaker?', mid: 'Real appliances, *real watts*, one outlet', after: '*23 amps* from one outlet. That trips it.',
  },
  arcade: {
    starter: 'arcade', ask: 'Build a bartop arcade cabinet with a stick and six buttons', then: ['orbit', 'parts', 'build'],
    hook: '*One sentence.* One arcade cabinet.', mid: 'Plywood, screen, stick and *six buttons* on a Pi', after: 'Every panel and part, *listed and priced*.',
  },
  rover: {
    starter: 'rover', ask: 'Build a four-wheel rover with gearmotors and a range finder', then: ['orbit', 'schematic', 'parts'],
    hook: 'I asked AI for a *robot rover*.', mid: 'Four gearmotors, a driver and a brain, *wired live*', after: 'Wired, checked and *priced*.',
  },
  cpu: { starter: 'eight-bit', ask: 'Build an 8-bit computer on breadboards', then: ['orbit', 'schematic', 'build'] },
  sign: {
    starter: 'message-board', ask: 'Make a scrolling LED message board on a stand', then: ['orbit', 'parts', 'build'],
    hook: 'A *3,000 dot* LED sign, from a sentence.', mid: 'Forty-eight modules, *chained and wired*', after: 'Every part *counted and costed*.',
  },
  terminal: { starter: 'desk-terminal', ask: 'A desk terminal with an LCD and a knob in a case', then: ['orbit', 'schematic', 'parts'] },
}

const asked = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const cuts = process.argv.includes('--all') || !asked.length ? ['studio', 'quad', 'cpu'] : asked

mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ channel: 'msedge' })

/** The stand-in model: a template, asked for through the product's own tools. */
function scriptFor(doc, skip = [], hide = []) {
  const parts = [...doc.order].filter((id) => doc.instances[id] && !hide.includes(doc.instances[id].defId) && !hide.includes(doc.instances[id].name)).sort((a, b) => doc.instances[a].pos[1] - doc.instances[b].pos[1])
  const wires = doc.connectionOrder.filter((id) => doc.connections[id] && !skip.includes(id))
  const chunk = (list, rounds) => {
    const size = Math.max(1, Math.ceil(list.length / rounds))
    const out = []
    for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
    return out
  }
  const rounds = []
  for (const group of chunk(parts, 10)) rounds.push({ kind: 'parts', ids: group })
  for (const group of chunk(wires, 5)) rounds.push({ kind: 'wires', ids: group })
  rounds.push({ kind: 'check' })
  return { rounds, parts: parts.length, wires: wires.length }
}

const call = (id, name, args) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } })

for (const cutName of cuts) {
  const cut = CUTS[cutName]
  if (!cut) {
    console.log(`no cut "${cutName}"`)
    continue
  }
  const FRAMES = join(OUT, `.frames-demo-${cutName}`)
  const FILE = join(OUT, `draftrig-demo-${cutName}.mp4`)
  rmSync(FRAMES, { recursive: true, force: true })
  mkdirSync(FRAMES, { recursive: true })
  console.log(`== ${cutName}`)

  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: SCALE, colorScheme: 'light' })
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('  page error:', String(e).slice(0, 200)))

  /* ---- the stand-in model ---- */
  let script = null
  let doc = null
  let round = 0
  let frame = 0
  let done = false
  const waiting = []
  const idOf = new Map()
  const failed = new Set()

  await page.route('**/api/drafter', async (route) => {
    const req = route.request()
    if (req.method() === 'GET') {
      return route.fulfill({ json: { configured: true, model: 'claude-opus-5-5', provider: 'anthropic', vision: true, metered: true, billing: false } })
    }
    const body = JSON.parse(req.postData() ?? '{}')
    /* Learn the ids the editor gave the parts placed so far. */
    let bill = null
    for (const m of body.messages ?? []) {
      if (m.role !== 'tool' || typeof m.tool_call_id !== 'string') continue
      try {
        const r = JSON.parse(m.content)
        if (m.tool_call_id.startsWith('p:') && r.instanceId) idOf.set(m.tool_call_id.slice(2), r.instanceId)
        if (m.tool_call_id === 'bill' && typeof r.total === 'number') bill = r
        if (r.error && !failed.has(m.tool_call_id)) {
          failed.add(m.tool_call_id)
          console.log(`  failed ${m.tool_call_id}: ${r.error}`.slice(0, 90))
        }
      } catch {
        /* a result that is not JSON has nothing to learn from */
      }
    }
    /* Held until the film has moved on, so the build goes together at a watchable pace. */
    await new Promise((r) => waiting.push(r))

    const step = script.rounds[round++]
    let message
    if (!step) {
      const cost = bill ? ` Parts come to $${bill.total.toFixed(2)}.` : ''
      /* The count the canvas itself shows, so the reply and the page agree. */
      const shown = await page.evaluate(() => {
        const m = /(\d+) wires/.exec(document.querySelector('.cv')?.textContent ?? '')
        return m ? Number(m[1]) : null
      }).catch(() => null)
      message = { role: 'assistant', content: `Placed ${script.parts} parts and ran ${shown ?? script.wires} wires.${cost}` }
      done = true
    } else if (step.kind === 'parts') {
      message = {
        role: 'assistant',
        content: null,
        tool_calls: step.ids.map((id) => {
          const inst = doc.instances[id]
          return call(`p:${id}`, 'add_part', { partId: inst.defId, params: inst.params, label: inst.name, pos: inst.pos, rot: inst.rot })
        }),
      }
    } else if (step.kind === 'wires') {
      message = {
        role: 'assistant',
        content: null,
        tool_calls: step.ids.map((id) => {
          const c = doc.connections[id]
          const end = (e) => `${idOf.get(e.instanceId) ?? e.instanceId}:${e.portId}`
          return call(`w:${id}`, 'connect', { from: end(c.a ?? c.from), to: end(c.b ?? c.to), ...(c.color ? { color: c.color } : {}) })
        }),
      }
    } else {
      message = { role: 'assistant', content: null, tool_calls: [call('net', 'netlist', {}), call('bill', 'bill_of_materials', {})] }
    }
    return route.fulfill({ json: { message, finish: message.tool_calls ? 'tool_calls' : 'stop', model: 'claude-opus-5-5' } })
  })

  await page.clock.install({ time: new Date('2026-11-27T10:12:00') })
  await page.goto(`${BASE}/projects?dev-user=1`, { waitUntil: 'networkidle' })
  await page.waitForSelector('textarea', { timeout: 60_000 })

  doc = await page.evaluate(async (starter) => {
    const m = await import('/src/io/starters.ts')
    return JSON.parse(JSON.stringify(m.STARTERS.find((s) => s.id === starter).build()))
  }, cut.starter)
  /* Wires a template lists that the connect tool refuses, because a
     breadboard already joins those two points. Learned on one run and left
     out of the next, so the film shows no failed steps. */
  const skipFile = resolve(OUT, `.demo-skip-${cutName}.json`)
  const learned = existsSync(skipFile) ? JSON.parse(readFileSync(skipFile, 'utf8')) : []
  script = scriptFor(doc, [...(cut.skip ?? []), ...learned], cut.hide ?? [])
  console.log(`  ${script.parts} parts, ${script.wires} wires, ${script.rounds.length} rounds`)

  /* A pointer, since a screenshot does not include the real one. */
  await page.evaluate(() => {
    const el = document.createElement('div')
    el.id = '__cur'
    el.innerHTML =
      '<svg width="22" height="22" viewBox="0 0 24 24"><path d="M5 3l14 8-6 1.6L10 19z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>'
    el.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;pointer-events:none;transform:translate(640px,640px);filter:drop-shadow(0 2px 3px rgba(0,0,0,.3))'
    document.body.appendChild(el)
  })
  let cur = { x: 640, y: 640 }
  const now = await page.evaluate(() => Date.now())
  await page.clock.pauseAt(now + 200)

  const DT = 1000 / FPS
  const name = (f) => join(FRAMES, `f${String(f).padStart(4, '0')}.jpg`)
  let release = 0

  /* The camera: a point on the page and a zoom, eased toward wherever it
     was last told to look. One track per film shape, a point per frame. */
  const rigs = FORMATS.map((f) => {
    const fit = Math.min((f.w * 0.9) / W, (f.h * 0.9) / H)
    return { f, fit, cam: { x: W / 2, y: H / 2, z: fit }, vel: { x: 0, y: 0, z: 0 }, aim: { x: W / 2, y: H / 2, z: fit }, track: [] }
  })
  let stiff = 5.5
  /** Look at a point at a given zoom. */
  const look = (x, y, z, k = 5.5) => {
    for (const r of rigs) r.aim = { x, y, z: r.f.h > r.f.w ? Math.min(z, 2.05) : z }
    stiff = k
  }
  /** Frame a rectangle of the page, as tightly as each film's shape allows. */
  const lookBox = (b, { pad = 0.92, maxZ = 2.2, tall = 0.86, k = 5.5 } = {}) => {
    for (const r of rigs) r.aim = { x: b.x + b.width / 2, y: b.y + b.height / 2, z: Math.min(maxZ, (r.f.w * pad) / b.width, (r.f.h * tall) / b.height) }
    stiff = k
  }
  const lookAt = async (sel, opts = {}) => {
    const b = await page.locator(sel).first().boundingBox().catch(() => null)
    if (b) lookBox(opts.top ? { ...b, height: Math.min(b.height, opts.top) } : b, opts)
  }
  /** The whole window. A tall film cannot hold it, so it frames one part instead. */
  const lookWide = async (tallSel, k = 3.5, jump = false) => {
    const b = await page.locator(tallSel).first().boundingBox().catch(() => null)
    for (const r of rigs) {
      r.aim = { x: W / 2, y: H / 2, z: r.fit }
      if (r.f.h > r.f.w && b) r.aim = { x: b.x + b.width / 2, y: b.y + b.height / 2, z: Math.min(2, (r.f.w * 0.9) / b.width) }
      if (jump) r.cam = { ...r.aim }
    }
    stiff = k
  }
  const stepCam = () => {
    const dt = 1 / FPS
    for (const r of rigs) {
      for (const key of ['x', 'y', 'z']) {
        const a = stiff * stiff * (r.aim[key] - r.cam[key]) - 2 * stiff * r.vel[key]
        r.vel[key] += a * dt
        r.cam[key] += r.vel[key] * dt
      }
      /* Never past the edge of the window: if the view is wider than the
         page it is centred, otherwise it stops at the side. */
      const vw = r.f.w / r.cam.z
      const vh = r.f.h / r.cam.z
      const m = 26
      const hold = (v, view, size) => (view >= size + 2 * m ? size / 2 : Math.max(view / 2 - m, Math.min(size - view / 2 + m, v)))
      r.track[frame] = { x: hold(r.cam.x, vw, W), y: hold(r.cam.y, vh, H), z: r.cam.z }
    }
  }

  /** Draw one frame of film: step the clock, step the stylesheet's animations, photograph. */
  const tick = async (n = 1) => {
    for (let i = 0; i < n; i++) {
      if (waiting.length && frame >= release) {
        waiting.shift()()
        release = frame + 5
        await page.waitForTimeout(120)
      }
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
      await page.waitForTimeout(25)
      stepCam()
      if (!LEARN && (!STILLS || frame % 15 === 0)) await page.screenshot({ path: name(frame), type: 'jpeg', quality: 93, timeout: 180_000 })
      frame++
      if (frame % 60 === 0) console.log(`  frame ${frame}`)
    }
  }

  /** Glide the pointer somewhere over a few frames, the real mouse with it. */
  const glide = async (x, y, frames = 12) => {
    const from = { ...cur }
    for (let i = 1; i <= frames; i++) {
      const k = i / frames
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2
      cur = { x: from.x + (x - from.x) * e, y: from.y + (y - from.y) * e }
      await page.mouse.move(cur.x, cur.y)
      await page.evaluate(([cx, cy]) => (document.getElementById('__cur').style.transform = `translate(${cx}px,${cy}px)`), [cur.x, cur.y])
      await tick()
    }
  }
  const centre = async (locator) => {
    const b = await locator.boundingBox()
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  }
  const press = async (locator) => {
    const c = await centre(locator)
    await glide(c.x, c.y)
    await tick(3)
    await page.mouse.down()
    await page.mouse.up()
    await page.evaluate(([cx, cy]) => {
      const r = document.createElement('div')
      r.style.cssText = `position:fixed;left:${cx - 14}px;top:${cy - 14}px;width:28px;height:28px;border-radius:50%;border:2px solid rgba(40,90,220,.7);z-index:99998;pointer-events:none`
      document.body.appendChild(r)
      r.animate([{ transform: 'scale(.3)', opacity: 1 }, { transform: 'scale(1.5)', opacity: 0 }], { duration: 380, fill: 'forwards' })
      setTimeout(() => r.remove(), 600)
    }, [cur.x, cur.y])
    await tick(4)
  }

  /* Words over the film, each from the frame it is called on. */
  const caps = []
  const cap = (text, len) => {
    if (!REEL || !text) return
    /* One line at a time: a new one ends the one before it. */
    const prev = caps[caps.length - 1]
    if (prev) prev.len = Math.min(prev.len, frame - prev.at)
    caps.push({ at: frame, len, text })
  }

  /* ---- the take ---- */
  await lookWide('.chat-start-in', 3.5, true)
  await tick(20)
  const box = page.locator('textarea').first()
  await lookAt('.chat-box', { maxZ: 1.45, k: 4 })
  await press(box)
  cap('Just *type* what you want', 70)
  /* Push in on the words as they are typed, following the caret. */
  const caret = () =>
    page.evaluate(() => {
      const t = document.querySelector('textarea')
      const b = t.getBoundingClientRect()
      const cs = getComputedStyle(t)
      const c = document.createElement('canvas').getContext('2d')
      c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
      const inner = b.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
      const w = c.measureText(t.value).width
      return { x: b.left + parseFloat(cs.paddingLeft) + Math.min(w, inner), y: b.top + b.height / 2 }
    })
  for (const ch of cut.ask) {
    await page.keyboard.type(ch)
    const c = await caret()
    look(c.x - 40, c.y + 14, 2.6, 4.5)
    await tick(ch === ' ' ? 2 : 1)
  }
  await tick(8)
  await lookAt('.chat-box', { maxZ: 1.5, k: 5 })
  await tick(12)
  release = frame + 2
  await page.keyboard.press('Enter')

  /* The 3D engine is fetched the first time the canvas opens. Wait for
     it off the clock, so the film does not sit on a loading message. */
  await tick(3)
  await page.waitForSelector('.cv-stage canvas', { timeout: 90_000 })
  await page.waitForTimeout(1500)
  if (REEL) {
    await page.evaluate(async () => {
      const m = await import('/src/state/bench.ts')
      if (m.useBench.getState().outline) m.useBench.getState().toggleOutline()
    })
  }

  /* The turn: every held reply is let go in its time by tick(). The camera
     reads the first steps, then moves across to watch the build go together. */
  await lookAt('.chat-log', { top: 430, maxZ: 2 })
  cap('*Drafter* picks real parts', 60)
  let guard = 0
  let seen = 0
  while (!done && guard++ < 900) {
    if (seen === 34) {
      await lookAt(REEL ? '.cv-stage' : '.cv', { pad: 0.97, tall: 0.94, k: 4 })
      cap(cut.mid, 110)
    }
    seen++
    await tick()
  }
  await tick(16)
  /* Back to the reply, where the count and the cost are. */
  await lookAt('.chat-log', { top: 300, maxZ: 2.3, k: 5 })
  cap(`*${script.parts} parts.* ${script.wires} wires. Zero drawn by hand.`, 56)
  await tick(REEL ? 58 : 50)
  cap(cut.after, 150)

  for (const act of LEARN ? [] : cut.then) {
    if (act === 'orbit') {
      const b = await page.locator('.cv-stage canvas').first().boundingBox()
      if (!b) continue
      await lookAt('.cv-stage', { pad: 1.0, tall: 0.98, maxZ: 2.4, k: 4 })
      await glide(b.x + b.width * 0.5, b.y + b.height * 0.55)
      for (let i = 0; i < 3; i++) {
        await page.mouse.wheel(0, -110)
        await tick(5)
      }
      /* Take hold of the floor in a corner, never of a part: a drag that
         starts on a part moves the part, and the build is not ours to move. */
      await glide(b.x + b.width * 0.1, b.y + b.height * 0.9, 10)
      await page.mouse.down()
      await glide(b.x + b.width * 0.24, b.y + b.height * 0.86, 36)
      await page.mouse.up()
      await page.keyboard.press('Escape')
      await tick(14)
    } else {
      const label = act === 'parts' ? 'Parts' : act === 'schematic' ? 'Schematic' : 'Build'
      await lookAt('.cv', { pad: 0.97, tall: 0.94, k: 4.5 })
      await press(page.locator('.cv-tabs button', { hasText: label }))
      await tick(act === 'build' ? 30 : 48)
    }
  }
  /* Pull back to the whole window to finish. */
  await lookWide('.cv')
  await tick(44)
  const total = frame
  await context.close()
  console.log(`  ${total} frames`)
  const refused = [...failed].filter((id) => id.startsWith('w:')).map((id) => id.slice(2))
  if (refused.length) {
    writeFileSync(skipFile, JSON.stringify([...new Set([...learned, ...refused])]))
    console.log(`  ${refused.length} wires refused; they are left out of the next run`)
  }
  if (LEARN) continue

  /* ---- encode, with the browser's own H.264 encoder ---- */
  const enc = await browser.newPage()
  await enc.route('**/__enc', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>encode</title>' }))
  await enc.route('**/__frame/*', (route) => {
    const f = Number(route.request().url().split('/').pop())
    return route.fulfill({ path: name(f), contentType: 'image/jpeg' })
  })
  await enc.route('**/__logo', (route) => route.fulfill({ path: resolve('public/logo-dark-bg.png'), contentType: 'image/png' }))
  await enc.goto(`${BASE}/__enc`)
  await enc.addScriptTag({ path: resolve('node_modules/mp4-muxer/build/mp4-muxer.js') })
  for (const rig of rigs) {
  const cams = rig.track
  const OUTW = rig.f.w
  const OUTH = rig.f.h
  const FILE = join(OUT, REEL ? `draftrig-reel-${cutName}.mp4` : `draftrig-demo-${cutName}${rig.f.suffix}.mp4`)
  const bytes = await enc.evaluate(
    async ([count, fps, w, h, pw, ph, cams, stills, reel]) => {
      const { Muxer, ArrayBufferTarget } = window.Mp4Muxer
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      ctx.imageSmoothingQuality = 'high'
      const logo = reel ? await createImageBitmap(await (await fetch('/__logo')).blob()) : null
      const blob = (x, y, r, col) => {
        const g = ctx.createRadialGradient(x, y, 0, x, y, r)
        g.addColorStop(0, col)
        g.addColorStop(1, 'rgba(255,255,255,0)')
        ctx.fillStyle = g
        ctx.fillRect(0, 0, w, h)
      }
      /** One frame of film: the backdrop, then the page as a window under the camera. */
      const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.pow(1 - t, 3))
      /** Words that arrive one at a time. `*starred*` words take the accent. `t` is frames since they began. */
      const words = (text, cx, cy, size, t, maxW, out = 1, plate = false) => {
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.font = `800 ${size}px "Segoe UI", "Inter", system-ui, sans-serif`
        ctx.textBaseline = 'middle'
        ctx.textAlign = 'left'
        const toks = []
        let hot = false
        for (const raw of text.split(' ')) {
          const starts = raw.startsWith('*')
          const ends = /\*[.,!?]?$/.test(raw)
          if (starts) hot = true
          toks.push({ word: raw.replace(/\*/g, ''), hot })
          if (ends) hot = false
        }
        const space = ctx.measureText(' ').width
        const lines = [[]]
        let run = 0
        for (const tok of toks) {
          tok.w = ctx.measureText(tok.word).width
          if (run + tok.w > maxW && lines[lines.length - 1].length) {
            lines.push([])
            run = 0
          }
          lines[lines.length - 1].push(tok)
          run += tok.w + space
        }
        const lh = size * 1.16
        if (plate) {
          /* A dark plate under the line, so it reads over a white page. */
          const widest = Math.max(...lines.map((line) => line.reduce((a, k) => a + k.w, 0) + space * (line.length - 1)))
          const a = ease(t / 6) * out
          ctx.globalAlpha = a
          ctx.fillStyle = 'rgba(9,11,19,.86)'
          ctx.beginPath()
          ctx.roundRect(cx - widest / 2 - size * 0.55, cy - (lines.length * lh) / 2 - size * 0.36, widest + size * 1.1, lines.length * lh + size * 0.72, size * 0.42)
          ctx.fill()
          ctx.globalAlpha = 1
        }
        let i = 0
        lines.forEach((line, li) => {
          const lw = line.reduce((a, k) => a + k.w, 0) + space * (line.length - 1)
          let x = cx - lw / 2
          const y = cy + (li - (lines.length - 1) / 2) * lh
          for (const tok of line) {
            const a = ease((t - i * 2.2) / 6) * out
            i++
            if (a > 0) {
              const rise = (1 - a) * size * 0.35
              ctx.globalAlpha = a
              ctx.shadowColor = 'rgba(0,0,0,.55)'
              ctx.shadowBlur = size * 0.35
              ctx.shadowOffsetY = size * 0.06
              ctx.fillStyle = tok.hot ? '#8FB4FF' : '#ffffff'
              ctx.fillText(tok.word, x, y + rise)
            }
            x += tok.w + space
          }
        })
        ctx.globalAlpha = 1
        ctx.shadowColor = 'transparent'
        ctx.shadowBlur = 0
        ctx.shadowOffsetY = 0
      }
      const dim = (a) => {
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.fillStyle = `rgba(6,8,14,${a})`
        ctx.fillRect(0, 0, w, h)
      }
      /** What goes over a reel frame. `o` counts output frames, the hook included. */
      const over = (o) => {
        if (!reel) return
        const f = o - reel.HOOK
        const last = reel.HOOK + count
        if (o < reel.HOOK + 34) {
          const out = 1 - ease((o - (reel.HOOK + 22)) / 12)
          dim(0.62 * (1 - ease((o - reel.HOOK + 6) / 16)))
          words(reel.hook, w / 2, h * 0.2, 96, o - 3, w * 0.86, out)
        }
        for (const c of reel.caps) {
          if (f < c.at || f >= c.at + c.len || o >= last) continue
          const out = 1 - ease((f - (c.at + c.len - 8)) / 8)
          words(c.text, w / 2, h * 0.815, 60, f - c.at, w * 0.8, out, true)
        }
        if (o >= last - 10) {
          const t = o - (last - 10)
          dim(0.9 * ease(t / 14))
          if (logo) {
            /* The logo itself, rising into place. */
            const a = ease((t - 6) / 12)
            const lw = w * 0.66
            const lh = (lw * logo.height) / logo.width
            ctx.globalAlpha = a
            ctx.drawImage(logo, w / 2 - lw / 2, h * 0.43 - lh / 2 + (1 - a) * 28, lw, lh)
            ctx.globalAlpha = 1
          }
          words('Type it. *It gets built.*', w / 2, h * 0.52, 62, t - 18, w * 0.86)
          words('*draftrig.com*', w / 2, h * 0.6, 54, t - 30, w * 0.86)
        }
      }
      const compose = (bitmap, cam) => {
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        const bg = ctx.createLinearGradient(0, 0, w, h)
        bg.addColorStop(0, reel ? '#0a0d15' : '#eef1f7')
        bg.addColorStop(1, reel ? '#161d30' : '#d5dcea')
        ctx.fillStyle = bg
        ctx.fillRect(0, 0, w, h)
        const px = (pw / 2 - cam.x) * 0.25
        const py = (ph / 2 - cam.y) * 0.25
        blob(w * 0.15 + px, h * 0.2 + py, 900, reel ? 'rgba(70,110,255,.34)' : 'rgba(96,140,255,.30)')
        blob(w * 0.9 + px, h * 0.82 + py, 900, reel ? 'rgba(255,140,70,.22)' : 'rgba(255,170,90,.24)')
        ctx.translate(w / 2, h / 2)
        ctx.scale(cam.z, cam.z)
        ctx.translate(-cam.x, -cam.y)
        ctx.shadowColor = reel ? 'rgba(0,0,0,.6)' : 'rgba(24,34,64,.30)'
        ctx.shadowBlur = 70
        ctx.shadowOffsetY = 26
        ctx.fillStyle = '#fff'
        ctx.beginPath()
        ctx.roundRect(0, 0, pw, ph, 14)
        ctx.fill()
        ctx.shadowColor = 'transparent'
        ctx.save()
        ctx.clip()
        ctx.drawImage(bitmap, 0, 0, pw, ph)
        ctx.restore()
        ctx.lineWidth = 1 / cam.z
        ctx.strokeStyle = 'rgba(20,30,50,.16)'
        ctx.stroke()
      }
      const grab = async (f) => createImageBitmap(await (await fetch(`/__frame/${f}`)).blob())
      if (stills) {
        const out = []
        const pad = reel ? reel.HOOK + reel.END : 0
        for (let o = 0; o < count + pad; o += 15) {
          /* Stills are only photographed every fifteenth frame. */
          const f = Math.floor(Math.min(count - 1, Math.max(0, o - (reel ? reel.HOOK : 0))) / 15) * 15
          const bitmap = await grab(f)
          compose(bitmap, cams[f])
          over(o)
          bitmap.close()
          out.push(canvas.toDataURL('image/jpeg', 0.8).split(',')[1])
        }
        return out
      }
      const target = new ArrayBufferTarget()
      const muxer = new Muxer({ target, video: { codec: 'avc', width: w, height: h }, fastStart: 'in-memory' })
      const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => console.error(e) })
      encoder.configure({ codec: 'avc1.640032', width: w, height: h, bitrate: 14_000_000, framerate: fps })
      const pad = reel ? reel.HOOK + reel.END : 0
      for (let o = 0; o < count + pad; o++) {
        const f = Math.min(count - 1, Math.max(0, o - (reel ? reel.HOOK : 0)))
        const bitmap = await grab(f)
        compose(bitmap, cams[f])
        over(o)
        bitmap.close()
        const vf = new VideoFrame(canvas, { timestamp: (o * 1e6) / fps, duration: 1e6 / fps })
        encoder.encode(vf, { keyFrame: o % fps === 0 })
        vf.close()
        while (encoder.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 4))
      }
      await encoder.flush()
      muxer.finalize()
      let s = ''
      const u = new Uint8Array(target.buffer)
      for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000))
      return btoa(s)
    },
    [total, FPS, OUTW, OUTH, W, H, cams, STILLS, REEL ? { hook: cut.hook ?? '', caps, HOOK, END } : null],
  )
  if (STILLS) {
    const dir = join(OUT, `.demo-stills-${cutName}${rig.f.suffix}`)
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
    bytes.forEach((b64, i) => writeFileSync(join(dir, `s${String(i * 15).padStart(4, '0')}.jpg`), Buffer.from(b64, 'base64')))
    console.log(`  ${bytes.length} stills in ${dir}`)
    if (REEL) console.log('  caps', JSON.stringify(caps))
    continue
  }
  writeFileSync(FILE, Buffer.from(bytes, 'base64'))
  console.log(`${FILE}  ${(Buffer.from(bytes, 'base64').length / 1e6).toFixed(1)} MB  ${(total / FPS).toFixed(1)} s`)
  }
  await enc.close()
}

await browser.close()
