const cacheName = 'impact-shell-v1'
self.addEventListener('install', (event) =>
  event.waitUntil(
    caches
      .open(cacheName)
      .then((cache) =>
        cache.addAll([
          '/',
          '/impactenergy-logo-header-full.png',
          '/manifest.webmanifest',
          '/icon-192.png',
          '/icon-512.png',
        ]),
      ),
  ),
)
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      await self.clients.claim()
      const cache = await caches.open(cacheName)
      const html = await (await cache.match('/')).text()
      const assets = Array.from(
        html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g),
        (match) => match[1],
      )
      await cache.addAll(assets)
    })(),
  ),
)
self.addEventListener('fetch', (event) => {
  const req = event.request
  const url = new URL(req.url)
  if (
    req.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/')
  )
    return
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(async (response) => {
          if (
            response.ok &&
            response.headers.get('content-type')?.includes('text/html')
          ) {
            const cache = await caches.open(cacheName)
            await cache.put('/', response.clone())
          }
          return response
        })
        .catch(() => caches.match('/')),
    )
  } else if (
    url.pathname.startsWith('/assets/') ||
    [
      '/impactenergy-logo-header-full.png',
      '/icon-192.png',
      '/icon-512.png',
      '/manifest.webmanifest',
    ].includes(url.pathname)
  ) {
    event.respondWith(
      caches.open(cacheName).then(async (cache) => {
        const hit = await cache.match(req)
        if (hit) return hit
        const response = await fetch(req)
        if (response.ok) await cache.put(req, response.clone())
        return response
      }),
    )
  }
})
