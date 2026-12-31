import { defineConfig, devices } from '@playwright/test'
import { GL_FLAGS } from './helpers/launch.js'

/* Playwright Test for webServer and worker-scoped fixtures. One worker: specs share one booted world, which is global mutable state. */
// FIXED_SURFACE pins 1x (Desktop Safari is 2x, which breaks viewport crops and sharp composites); the device spread still selects the engine. WORLD_PORT gives each worktree its own server.
const PORT = Number(process.env.WORLD_PORT) || 5173
const BASE = `http://localhost:${PORT}`

const FIXED_SURFACE = {
  viewport: { width: 1280, height: 720 },
  deviceScaleFactor: 1,
}

const SHOT_SPECS = ['**/*-shots.spec.js', '**/88-photograph.spec.js']

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.js',
  testIgnore: process.env.SHOTS ? [] : SHOT_SPECS,

  // The first boot under software GL is slow.
  timeout: 60_000,
  expect: { timeout: 10_000 },

  fullyParallel: false,
  workers: 1,

  // No retries: a physics regression should not become a flake.
  retries: 0,

  reporter: [['list']],

  // Keep output inside the self-ignoring screenshots dir.
  outputDir: './screenshots/.playwright',

  use: {
    baseURL: BASE,
    // Per project, or the device descriptor wins.
    ...FIXED_SURFACE,
  },

  // Chromium and WebKit (Safari's engine). GL_FLAGS are Chromium switches, so they live on the chromium project only.
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...FIXED_SURFACE,
        launchOptions: { args: GL_FLAGS },
      },
    },
    {
      name: 'webkit',
      use: {
        ...devices['Desktop Safari'],
        ...FIXED_SURFACE,
      },
    },
  ],

  webServer: {
    command: PORT === 5173 ? 'npm run dev' : `npx vite --port ${PORT} --strictPort`,
    url: BASE,
    // Never reuse a server in CI.
    reuseExistingServer: !process.env.CI,
    // Cold vite dep optimization can exceed 60 s.
    timeout: 180_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
})
