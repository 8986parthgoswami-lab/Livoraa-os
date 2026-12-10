/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  // In development the browser calls same-origin /api/*, which Vite forwards to FastAPI.
  const apiTarget = env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:8000'
  const proxy = { '/api': { target: apiTarget, changeOrigin: true } }

  // Testing on a real phone (docs/SETUP.md, "Test on your iPhone"): an iPhone only installs the
  // app and shares files over HTTPS. Off unless both certificate paths are set in .env.local.
  // DEV_HOST=0.0.0.0 makes the dev server reachable from other devices on the same Wi-Fi.
  const https =
    env.DEV_HTTPS_CERT && env.DEV_HTTPS_KEY
      ? { cert: readFileSync(env.DEV_HTTPS_CERT), key: readFileSync(env.DEV_HTTPS_KEY) }
      : undefined
  const host = env.DEV_HOST || '127.0.0.1'

  return {
    plugins: [react()],
    server: { host, port: 5173, strictPort: true, https, proxy },
    preview: { host, https, proxy },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      restoreMocks: true,
      // Browser tests (e2e/*.e2e.ts) run with Playwright, not here.
      exclude: ['**/node_modules/**', 'e2e/**'],
    },
  }
})
