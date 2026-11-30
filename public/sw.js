// Offline support. Pages AND our own assets are network-first, so an edited file shows up on the next
// load and the real 404 status always comes from the server. The cache is only a fallback for offline:
// real pages come from it and anything else gets the cached 404 (still status 404).
// (Assets used to be stale-while-revalidate, which kept serving an old 404.css after a fix. Don't go back.)
// Bump CACHE whenever this file's strategy changes; activate() deletes every other cache.
const CACHE = 'orix-haunt-v11';
const PAGES = ['/', '/about', '/pricing', '/blog', '/contact'];
const FILES = [
  '/404.html', '/favicon.svg', '/assets/css/404.css', '/assets/css/site.css',
  '/assets/js/main.js', '/assets/js/globe.js', '/assets/js/blood.js', '/assets/js/skull.js', '/assets/js/skull-worker.js', '/assets/js/seed.js', '/assets/js/store.js', '/assets/js/game.js', '/assets/js/tint.js', '/assets/js/tour.js',
  '/assets/js/i18n.js', '/assets/js/sound.js', '/assets/js/guess.js', '/assets/js/guestbook.js',
  '/assets/js/portal.js', '/assets/js/portal-go.js', '/assets/js/arrive.js', '/assets/js/haunt.js', '/assets/css/haunt.css', '/assets/css/haunt-site.css',
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await Promise.all([...PAGES, ...FILES].map(async (u) => {
      try {
        const r = await fetch(u, { cache: 'reload' });
        if (r.ok) await c.put(u, r);
      } catch { /* skip what we can't reach */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const old = (await caches.keys()).filter((k) => k !== CACHE);
    for (const k of old) await caches.delete(k);
    await self.clients.claim();
    // An update (an older cache existed): any page open right now was drawn by the old worker with old
    // files. Reload those pages once from here, so the fix shows without a hard refresh. This lives in the
    // worker, not the page, because the page's own script may itself be one of the old files.
    if (old.length) for (const w of await self.clients.matchAll({ type: 'window' })) w.navigate(w.url).catch(() => {});
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === location.origin;
  if (sameOrigin && url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        return await fetch(req);
      } catch {
        const c = await caches.open(CACHE);
        const hit = await c.match(url.pathname.replace(/\/+$/, '') || '/');
        if (hit) return hit;
        const nf = await c.match('/404.html');
        if (nf) return new Response(await nf.text(), { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
        return new Response('404. Offline, and the page is hiding.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }
    })());
    return;
  }

  if (sameOrigin) {
    // Our own CSS/JS/SVG: always ask the server first ('no-cache' revalidates even if the HTTP cache
    // thinks its copy is fresh), keep the answer for offline, fall back to it only when offline.
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      try {
        const r = await fetch(req, { cache: 'no-cache' });
        if (r.ok) c.put(req, r.clone());
        return r;
      } catch {
        return (await c.match(req)) || Response.error();
      }
    })());
    return;
  }

  // Google Fonts never change at a given URL: cache first, fill the cache on the first visit.
  const isFont = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!isFont) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(req);
    if (hit) return hit;
    const r = await fetch(req);
    if (r.ok || r.type === 'opaque') c.put(req, r.clone());
    return r;
  })());
});
