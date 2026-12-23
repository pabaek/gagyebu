/* 가계부: 인터넷이 있으면 새 화면을 받고, 없을 때만 저장해 둔 화면을 연다. 내역은 여기 저장하지 않는다. */
const C = 'gagyebu-3', INBOX = 'gagyebu-inbox', HOME = new URL(self.registration.scope).pathname;
const SHELL = ['./', 'theme.js', 'app.css', 'config.js', 'cloud.js', 'core.js', 'rules.js', 'store.js', 'dashboard.js', 'catman.js', 'ui.js', 'mobile.js', 'vendor/d3.min.js', 'vendor/pako_inflate.min.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png'];
const LIB = /^https:\/\/www\.gstatic\.com\/firebasejs\//;
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(C).then((c) => Promise.all(SHELL.map((u) => fetch(u, { cache: 'no-cache' }).then((r) => r.ok && c.put(u, r)).catch(() => {}))))); });
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => /^gagyebu-\d+$/.test(n) && n !== C).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const q = e.request, u = new URL(q.url);
  /* [공유로 받기: 시험 기능] 다른 앱의 '공유 → 가계부'로 온 파일을 잠깐 맡아 둔다. 빼려면 이 블록과 manifest-share.webmanifest, mobile.js의 [공유로 받기], ui.js의 [공유로 받기]를 지운다 */
  if (q.method === 'POST' && u.origin === location.origin && u.pathname === `${HOME}receive`) {
    e.respondWith((async () => { try { const f = (await q.formData()).get('file'); if (f && f.size && f.size < 3e7) { const c = await caches.open(INBOX); await c.put('./inbox', new Response(f, { headers: { 'x-name': encodeURIComponent(f.name || '내역 파일'), 'x-at': String(Date.now()) } })); } } catch {} return Response.redirect(`${HOME}?received=1`, 303); })()); return;
  }
  if (q.method !== 'GET') return;
  if (LIB.test(q.url)) { e.respondWith(caches.open(C).then(async (c) => { const h = await c.match(q.url); if (h) return h; const r = await fetch(q); if (r.ok || r.type === 'opaque') c.put(q.url, r.clone()); return r; })); return; }
  if (u.origin !== location.origin || !u.pathname.startsWith(HOME)) return;
  const home = q.mode === 'navigate' && (u.pathname === HOME || u.pathname === `${HOME}index.html`), key = home ? './' : u.pathname;
  e.respondWith((async () => { const c = await caches.open(C); try { const r = await fetch(home ? HOME : q, { cache: 'no-cache' }); if (r.ok) e.waitUntil(c.put(key, r.clone())); return r; } catch (x) { const h = await c.match(key); if (h) return h; throw x; } })());
});
