// Offline copy of the app files: network first, cache as the fallback. Dishes and GitHub calls are never cached here.
const CACHE = 'cookbook-3';
const FILES = ['./', 'style.css', 'config.js', 'store.js', 'seed.js', 'app.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png',
  ...['nunito-latin-wght', 'nunito-latin-ext-wght', 'hanken-grotesk-latin-wght', 'hanken-grotesk-latin-ext-wght', 'chakra-petch-latin-500', 'chakra-petch-latin-700', 'chakra-petch-latin-ext-500', 'chakra-petch-latin-ext-700'].map(f => `fonts/${f}-normal.woff2`)];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('cookbook-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', e => {
  const url = e.request.url;
  if (e.request.method !== 'GET' || !url.startsWith(self.registration.scope) || url.includes('/api/')) return;
  e.respondWith(
    fetch(e.request).then(res => {
      if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); }
      return res;
    }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || Response.error())
  );
});
