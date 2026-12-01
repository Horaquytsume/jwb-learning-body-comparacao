/* App shell and static assets only. API responses are deliberately never cached. */
const CACHE_NAME = 'jwb-comparacao-pwa-v16';
const APP_BASE = new URL('./', self.registration.scope);
const CORE_FILES = [
  './',
  './index.html',
  './atlas.html',
  './atlas-ossos.html',
  './atlas-ossos-detalhado.html',
  './atlas-cardiorrespiratorio.html',
  './atlas-animado-3d.html',
  './manifest.webmanifest',
  './guide.css',
  './guide.js',
  './public-medicine-search.js',
  './speech.js',
  './study-background.svg',
  './clinic-background.webp',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];
const CDN_HOSTS = new Set(['cdnjs.cloudflare.com', 'unpkg.com']);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(CORE_FILES.map((path) => new URL(path, APP_BASE).href));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith('jwb-comparacao-pwa-') && key !== CACHE_NAME).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin === APP_BASE.origin && url.pathname.startsWith(APP_BASE.pathname + 'api/')) return;

  if (url.origin === APP_BASE.origin && url.pathname.endsWith('/Skeleton_NIH3D.glb')) {
    // The optional 9.2 MiB detailed mesh is intentionally not precached or copied into the offline cache.
    event.respondWith(fetch(request));
    return;
  }

  // Navigation prefers the current published page; offline falls back only to the
  // matching cached page, not to an unrelated screen. Query parameters are kept
  // in the browser address so module deep links still select the right view.
  if (url.origin === APP_BASE.origin && request.mode === 'navigate' && url.pathname.startsWith(APP_BASE.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone());
        return response;
      } catch (error) {
        const cached = await cache.match(request, {ignoreSearch: true});
        if (cached) return cached;
        throw error;
      }
    })());
    return;
  }

  if (url.origin === APP_BASE.origin) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response.ok && url.pathname.startsWith(APP_BASE.pathname)) cache.put(request, response.clone());
        return response;
      } catch (error) {
        if (request.mode === 'navigate') {
          const home = await cache.match(new URL('./index.html', APP_BASE).href);
          if (home) return home;
        }
        throw error;
      }
    })());
    return;
  }

  if (CDN_HOSTS.has(url.hostname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      try {
        const response = await fetch(request);
        if (response.ok || response.type === 'opaque') cache.put(request, response.clone());
        return response;
      } catch (error) {
        if (cached) return cached;
        throw error;
      }
    })());
  }
});
