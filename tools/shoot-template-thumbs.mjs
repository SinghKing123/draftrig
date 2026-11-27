import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import pkg from 'playwright'

/**
 * The picture on every template card.
 *
 *   npm run dev
 *   node tools/shoot-template-thumbs.mjs            every template
 *   node tools/shoot-template-thumbs.mjs arcade rover
 *
 * Photographs /thumb?id=… (src/routes/Thumb.tsx) into public/thumbs: the
 * whole build on the same light ground, lit and framed the same way, so
 * a page of cards reads as one set. 1280 x 800, a 16:10 card at twice the
 * size it is shown.
 */

const { chromium } = pkg
const BASE = process.env.BASE ?? 'http://localhost:5173'
const OUT = resolve('public/thumbs')
mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch({ channel: 'msedge' })
const page = await browser.newPage({ viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 })
page.on('pageerror', (e) => console.log('  page error:', String(e).slice(0, 200)))

await page.goto(`${BASE}/thumb`, { waitUntil: 'networkidle' })
await page.waitForFunction(() => Boolean(window.__thumb), null, { timeout: 60_000 })
const all = await page.evaluate(() => window.__thumb.ids)
const asked = process.argv.slice(2)
const ids = asked.length ? asked : all

for (const id of ids) {
  await page.goto(`${BASE}/thumb?id=${id}`, { waitUntil: 'networkidle' })
  /* Models arrive after the first draw; give them time to land and settle. */
  await page.waitForTimeout(1800)
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(500)
  await page.screenshot({ path: resolve(OUT, `${id}.jpg`), type: 'jpeg', quality: 86 })
  console.log(' ', id)
}
await browser.close()
