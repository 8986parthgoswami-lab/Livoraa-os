// LIVORAA OS service worker. Speed only: it keeps the app's own built files so the next launch
// is fast. It never stores or answers API requests (bookings, guests, money): offline mode is
// excluded from V1, and private data must not sit in a phone's cache.
const ASSETS = 'livoraa-assets-v1'
const SHELL = 'livoraa-shell-v1'
const KEEP = [ASSETS, SHELL]
const MAX_ASSETS = 80

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(names.filter((n) => !KEEP.includes(n)).map((n) => caches.delete(n))),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  // Never touch the API: always the network, never a cache.
  if (url.pathname.startsWith('/api/')) return

  // Built files have a content hash in their name, so a cached copy is always correct.
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(request))
    return
  }
  // The page itself: always try the network first so a new version shows at once. The saved copy
  // is used only when there is no connection; the app then says it cannot reach the server.
  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request))
  }
})

async function cacheFirst(request) {
  const cache = await caches.open(ASSETS)
  const hit = await cache.match(request)
  if (hit) return hit
  const response = await fetch(request)
  if (response.ok) {
    await cache.put(request, response.clone())
    // Old versions' files are never asked for again; drop the oldest beyond a limit.
    const keys = await cache.keys()
    await Promise.all(
      keys.slice(0, Math.max(0, keys.length - MAX_ASSETS)).map((k) => cache.delete(k)),
    )
  }
  return response
}

async function networkFirst(request) {
  const cache = await caches.open(SHELL)
  try {
    const response = await fetch(request)
    if (response.ok) await cache.put('/', response.clone())
    return response
  } catch (error) {
    const saved = await cache.match('/')
    if (saved) return saved
    throw error
  }
}
