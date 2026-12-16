/**
 * Worker entry point, for the Cloudflare Workers deployment.
 *
 * Only /api/* reaches this: `run_worker_first` in wrangler.jsonc sends those
 * paths here and lets every other request be served straight from ./dist as a
 * static file. What the routes are and do is in src/ai/server/api.ts, which
 * the dev server calls too.
 *
 * Secrets, each set once with `npx wrangler secret put NAME`:
 *
 *   ANTHROPIC_API_KEY            the model. (GROQ_API_KEY is used if this is absent.)
 *   SUPABASE_URL                 the same two values the site is built with:
 *   SUPABASE_ANON_KEY            the database works out whose token it is.
 *   SUPABASE_SERVICE_ROLE_KEY    writes the credit count. Only this Worker has it.
 *
 * and, for Draftrig Pro:
 *
 *   STRIPE_SECRET_KEY
 *   STRIPE_WEBHOOK_SECRET
 *   STRIPE_PRICE_ID              the recurring price Pro is sold at
 *
 * Optional: ANTHROPIC_MODEL, GROQ_MODEL.
 *
 * With no model key the assistant answers `unconfigured` and the editor runs
 * its prepared tour instead. With a key but no database it also answers
 * `unconfigured`: a key nobody is counting is not put on the internet.
 */

import { handleApi, type ApiEnv } from '../src/ai/server/api'
import { withRanges } from './ranges'

interface Env extends ApiEnv {
  /** Bound in wrangler.jsonc; serves anything in ./dist. */
  ASSETS: { fetch: (request: Request) => Promise<Response> }
}

export default {
  async fetch(request: Request, env: Env, ctx: { waitUntil: (work: Promise<unknown>) => void }): Promise<Response> {
    const { pathname } = new URL(request.url)
    if (pathname.startsWith('/api/')) {
      const who = request.headers.get('cf-connecting-ip') ?? 'unknown'
      /* waitUntil lets a streamed round settle its credits even when the
         program that asked for it has gone away. */
      return handleApi(request, env, who, false, (work) => ctx.waitUntil(work))
    }
    // Videos come through here (run_worker_first in wrangler.jsonc) so that
    // Safari can ask for byte ranges, which the static assets do not answer.
    if (pathname.endsWith('.mp4')) {
      const url = new URL(request.url)
      return withRanges(request, await env.ASSETS.fetch(new Request(url, { method: 'GET' })))
    }
    // Anything else that reaches here falls through to the static site
    // rather than 404ing.
    return env.ASSETS.fetch(request)
  },
}
