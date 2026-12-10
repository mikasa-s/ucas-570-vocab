'use strict';
const revision = 'awl-v1';
const prefix = 'academic-vocab/' + self.registration.scope + '/';
const cacheName = prefix + revision;
const assets = ['index.html','styles.css','app.js','core.js','words.js','manifest.webmanifest','icon-192.png','icon-512.png','icon-maskable.png'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets.map(item => new Request(item, {cache:'reload'})))));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const {request} = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return;
  const path = url.href.slice(self.registration.scope.length).split(/[?#]/)[0];
  if (request.mode !== 'navigate' && !assets.includes(path)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const match = await cache.match(request.mode === 'navigate' ? 'index.html' : path);
    return match || fetch(request);
  })());
});

