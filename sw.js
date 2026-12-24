// Keeps the page itself on the device, so it opens at once and without a network.
// Tasks never pass through here. VERSION is written by dev/stamp.mjs.
const VERSION = 'c34bf9f5ddc6';
const FILES = ['./', 'config.js', 'app.js', 'style.css', 'check.svg', 'icon.svg', 'manifest.webmanifest',
  'adi/', 'adi/config.js', 'adi/manifest.webmanifest',
  'fonts/rubik-hebrew.woff2', 'fonts/rubik-latin.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION)
  .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request)));
});
