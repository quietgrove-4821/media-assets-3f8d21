const SHELL = 'tmnt-shell-v52';
const VIDEOS = 'tmnt-videos-v1';
const SHELL_FILES = ['./','./index.html','./manifest.webmanifest','./library.json','./episodes.json','./poster-tmnt2003.jpg','./icon-192.png','./icon-512.png','./icon-maskable-512.png','./apple-touch-icon.png','./favicon-32.png'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    await Promise.all(SHELL_FILES.map(f => c.add(new Request(f, {cache:'reload'})).catch(()=>{})));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== SHELL && k !== VIDEOS).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', e => {
  if(e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // تنزيل من متصفح الموبايل: الرابط على نفس الأصل، فكروم بيسلّمه لمدير التنزيلات
  // وده اللي بيكمّل وهو بره التطبيق. السيرفس وركر بيجيب البايتات من هوست الفيديو ويمرّرها.
  if (url.pathname === '/dl' || url.pathname === '/dl/') {
    e.respondWith((async () => {
      const src = url.searchParams.get('u');
      const name = (url.searchParams.get('n') || 'episode.mp4').replace(/[\\"\r\n]/g, '');
      if (!src) return new Response('missing u', {status: 400});
      let r;
      try { r = await fetch(src, {cache: 'no-store'}); }
      catch (err) { return new Response('upstream failed', {status: 502}); }
      if (!r.ok || !r.body) return new Response('upstream ' + r.status, {status: 502});
      const h = new Headers();
      h.set('content-type', r.headers.get('content-type') || 'video/mp4');
      const len = r.headers.get('content-length');
      if (len) h.set('content-length', len);
      h.set('content-disposition',
        'attachment; filename="' + name.replace(/[^\x20-\x7e]/g, '_') + '"; filename*=UTF-8\'\'' + encodeURIComponent(name));
      return new Response(r.body, {status: 200, headers: h});
    })());
    return;
  }

  const isVideo = req.destination === 'video' || /\.mp4($|\?)/i.test(url.pathname);

  if (isVideo) {
    // طلبات Range (تنزيل مجزّأ) لازم تروح للشبكة: الكاش بيرجّع الملف كامل وما بيدعمش Range،
    // فلو خدناها من الكاش هنرجع بايتات غلط.
    if (req.headers.get('range')) return;
    // Videos are never precached and never cached by the SW: only the page's
    // explicit download flow puts them in Cache Storage.
    e.respondWith((async () => {
      const c = await caches.open(VIDEOS);
      const hit = await c.match(req.url);
      if (hit) return hit;
      return fetch(req);
    })());
    return;
  }

  const isData = /(episodes|library)\.json$/i.test(url.pathname);
  const dataKey = /library\.json$/i.test(url.pathname) ? './library.json' : './episodes.json';

  if (req.mode === 'navigate' || isData) {
    e.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        const c = await caches.open(SHELL);
        c.put(isData ? dataKey : './index.html', fresh.clone());
        return fresh;
      } catch (err) {
        const c = await caches.open(SHELL);
        const hit = isData ? await c.match(dataKey)
                           : (await c.match('./index.html') || await c.match('./'));
        return hit || new Response('offline', {status:503, headers:{'content-type':'text/plain'}});
      }
    })());
    return;
  }

  e.respondWith((async () => {
    const c = await caches.open(SHELL);
    const hit = await c.match(req, {ignoreSearch:true});
    if (hit) {
      fetch(req).then(r => { if (r && r.ok) c.put(req, r.clone()); }).catch(()=>{});
      return hit;
    }
    try {
      const fresh = await fetch(req);
      if (fresh && fresh.ok) c.put(req, fresh.clone());
      return fresh;
    } catch (err) {
      return new Response('', {status:504});
    }
  })());
});
