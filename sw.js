/* 예전 /gagyebu/ 서비스 워커 정리용. gagyebu-share 캐시는 건드리지 않는다. */
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys
        .filter((n) => /^gagyebu-\d+$/.test(n) || n === 'gagyebu-inbox')
        .map((n) => caches.delete(n)));
    } catch {}
    try { await self.registration.unregister(); } catch {}
    try {
      const list = await self.clients.matchAll({ type: 'window' });
      for (const c of list) { try { c.navigate(c.url); } catch {} }
    } catch {}
  })());
});
