/*
 * WORLD_API_PROXY=http://localhost:8787 points /api at a running
 * `wrangler dev`, so the game served by vite can talk to the real Worker
 * (sessions, passkeys, saved worlds). Pair it with VITE_WORLD_API=1, which
 * tells src/account.js the API exists. Off by default: plain `npm run dev`
 * and the test suite stay fully offline, exactly as before.
 */
const apiProxy = process.env.WORLD_API_PROXY
  ? { '/api': { target: process.env.WORLD_API_PROXY, changeOrigin: false } }
  : undefined

export default {
  // WORLD_PUBLIC_DIR: the deploy build points vite at a staging copy of
  // public/ (scripts/build-deploy.mjs), so local vanilla assets stay put.
  publicDir: process.env.WORLD_PUBLIC_DIR || 'public',
  server: { port: 5173, proxy: apiProxy },
  // es2022 rather than es2020 for TOP-LEVEL AWAIT, which main.js uses to gate
  // boot on the terrain asset. Every browser that can run WebGL2 has it.
  build: {
    target: 'es2022',
    rolldownOptions: {
      output: {
        /*
         * ONE CHUNK FOR node_modules (Babylon, noa and its helpers).
         *
         * Left to itself the bundler cuts Babylon into whichever pieces the
         * dynamic imports happen to share, and mixes the rest into the app's
         * index chunk: 17 boot chunks, and every deploy that touches src/
         * changes the hash on ~230 KB gzip of mostly-Babylon code. With the
         * engine in its own chunk, a returning visitor after a src-only deploy
         * re-downloads only the app (~130 KB gzip) and keeps the ~280 KB
         * vendor chunk from its immutable cache. It also compresses better as
         * one file: boot JS 406 -> 388 KB brotli.
         *
         * Rejected: one chunk for everything. Smallest cold download, but any
         * change to any file re-sends the whole engine.
         */
        codeSplitting: { groups: [{ name: 'vendor', test: /node_modules/ }] },
      },
    },
  },
}
