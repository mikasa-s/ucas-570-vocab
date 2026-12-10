'use strict';
const revision = 'awl-v2';
const prefix = 'academic-vocab/' + self.registration.scope + '/';
const cacheName = prefix + revision;
const voiceCache = 'ucas-vocab-voices-1/'+self.registration.scope;
const assets = ['index.html','styles.css','app.js','core.js','voice.js','audio/index.js','words.js','manifest.webmanifest','icon-192.png','icon-512.png','icon-maskable.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets.map(item => new Request(item,{cache:'reload'})))));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

async function playback(request) {
  const cache=await caches.open(voiceCache);
  const cached=await cache.match(request.url);
  if (!cached) {
    const response=await fetch(request);
    if (response.status===200 && request.destination==='audio') {
      try { await cache.put(request.url,response.clone()); } catch (_) {}
    }
    return response;
  }
  const range=request.headers.get('Range');
  if (!range) return cached;
  const bytes=await cached.arrayBuffer();
  const length=bytes.byteLength;
  const m=/^bytes=(\d*)-(\d*)$/.exec(range);
  const invalid=()=>new Response(null,{status:416,headers:{'Content-Range':'bytes */'+length}});
  if (!m || (!m[1] && !m[2])) return invalid();
  const start=m[1]?Number(m[1]):Math.max(0,length-Number(m[2]));
  const end=m[1]&&m[2]?Math.min(length-1,Number(m[2])):length-1;
  if (start>end) return invalid();
  return new Response(bytes.slice(start,end+1),{status:206,headers:{
    'Content-Type':'audio/mpeg','Accept-Ranges':'bytes','Content-Range':'bytes '+start+'-'+end+'/'+length,'Content-Length':String(end-start+1)
  }});
}

self.addEventListener('fetch', event => {
  const {request}=event;
  const url=new URL(request.url);
  if (request.method!=='GET'||!url.href.startsWith(self.registration.scope)) return;
  const path=url.href.slice(self.registration.scope.length).split(/[?#]/)[0];
  if (/^audio\/(female|male)\/(?:10|[1-9])-\d{1,2}-[0-2]\.mp3$/.test(path)) {
    event.respondWith(playback(request));
    return;
  }
  if(request.mode!=='navigate' && !assets.includes(path)) return;
  event.respondWith((async()=>{
    const cache=await caches.open(cacheName);
    return (await cache.match(request.mode==='navigate'?'index.html':path)) || fetch(request);
  })());
});

