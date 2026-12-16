import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'
import { handleApi } from './src/ai/server/api'

/**
 * Packages that pull three.js in behind them.
 *
 * Any one of these landing in the shared vendor chunk puts a static import of
 * three.js on the eager path, and Vite then preloads the whole 3D engine on
 * the marketing page. The list is everything in node_modules that declares
 * three as a dependency; `npm run check:weight` fails the build if a new one
 * appears and is missed.
 */
const THREE_ECOSYSTEM =
  /node_modules\/(@react-three\/|@react-spring\/three|@monogrid\/gainmap-js|camera-controls|detect-gpu|maath|meshline|n8ao|stats-gl|three-mesh-bvh|three-stdlib|troika-three)/

/**
 * `/api/drafter` on a development machine.
 *
 * In production that route is a Cloudflare Worker, and the key it uses is
 * a Worker secret. There is no Worker in front of `vite dev`, so without
 * this the assistant is a feature that can only be tested by deploying it
 * — and the alternative people reach for instead is putting the key in a
 * `VITE_` variable, which inlines it into the bundle. Then it is in the
 * built site, and in the repository the moment somebody commits `.env`.
 *
 * So the same handler the Worker calls runs inside the dev server's own
 * process. `loadEnv` with an empty prefix reads `.env` entries that have
 * no `VITE_`, which are exactly the ones Vite will not expose to the
 * browser: the key stays in Node, where a key belongs.
 */
function drafterDevApi(env: Record<string, string>): Plugin {
  /* The database values are public ones the site is already built with, so
     the dev server borrows them rather than asking for them twice. */
  const apiEnv = {
    ...env,
    SUPABASE_URL: env.SUPABASE_URL || env.VITE_SUPABASE_URL,
    SUPABASE_ANON_KEY: env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY,
  }
  return {
    name: 'drafter-dev-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api', (req, res) => {
        void (async () => {
          try {
            /* Connect gives Node streams; the handler is written against
               the Fetch types the Worker runtime hands it. Adapt here, so
               that the thing being tested on localhost is the code that
               runs in production rather than a second implementation. */
            const chunks: Buffer[] = []
            if (req.method === 'POST') {
              for await (const chunk of req) chunks.push(chunk as Buffer)
            }
            const headers = new Headers()
            for (const [k, v] of Object.entries(req.headers)) {
              if (typeof v === 'string') headers.set(k, v)
            }
            const request = new Request(`http://localhost:5173${req.originalUrl ?? req.url ?? ''}`, {
              method: req.method ?? 'GET',
              headers,
              body: chunks.length ? Buffer.concat(chunks) : undefined,
            })
            const out = await handleApi(request, apiEnv, req.socket.remoteAddress ?? 'local', true)
            res.statusCode = out.status
            out.headers.forEach((v, k) => res.setHeader(k, v))
            /* Streamed replies (the desktop Drafter) are passed on as they come. */
            if (out.body && (out.headers.get('content-type') ?? '').startsWith('text/event-stream')) {
              const reader = out.body.getReader()
              res.on('close', () => void reader.cancel())
              for (;;) {
                const { done, value } = await reader.read()
                if (done) break
                res.write(Buffer.from(value))
              }
              res.end()
              return
            }
            res.end(Buffer.from(await out.arrayBuffer()))
          } catch (err) {
            res.statusCode = 500
            res.setHeader('content-type', 'application/json')
            res.end(
              JSON.stringify({
                error: { message: err instanceof Error ? err.message : 'Dev proxy failed.' },
              }),
            )
          }
        })()
      })
    },
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), drafterDevApi(loadEnv(mode, process.cwd(), ''))],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: { port: 5173 },
  build: {
    rollupOptions: {
      output: {
        /*
         * Everything that is not the 3D stack goes in one shared vendor chunk.
         *
         * The rule that matters is the last one. Naming only the heavy chunks
         * and leaving the rest to Rollup let it fold shared dependencies into
         * them: React and zustand both ended up inside the react-three chunk,
         * because react-three-fiber uses them too. The entry then had to import
         * that chunk simply to get zustand, Vite wrote a modulepreload for it
         * and its dependencies into index.html, and every visitor to the
         * landing page downloaded three.js, about a megabyte of 3D engine, to
         * read a marketing page.
         *
         * Sending everything shared to `vendor` means the 3D chunks are
         * reachable only from the editor's dynamic import, which is the whole
         * point of splitting them out. If this ever regresses, the tell is a
         * modulepreload for three in dist/index.html.
         */
        manualChunks(id: string) {
          const path = id.replace(/\\/g, '/')
          // Vite's own dynamic-import helper. It is a virtual module, so it
          // matches none of the rules below and Rollup parked it in the
          // react-three chunk, which the entry then had to import to be able
          // to lazy-load anything at all.
          if (path.includes('vite/preload-helper')) return 'vendor'
          if (!path.includes('node_modules')) return undefined
          if (path.includes('node_modules/three/')) return 'three'
          if (path.includes('postprocessing')) return 'postfx'
          if (THREE_ECOSYSTEM.test(path)) return 'r3f'
          return 'vendor'
        },
      },
    },
    chunkSizeWarningLimit: 900,
  },
}))
