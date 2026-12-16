/* This worker receives Web Push without an open portal tab. It does not cache app pages. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('message', event => {
  if (event.data?.type === 'PUSH_OWNER') event.waitUntil(caches.open('justfai-push-owner').then(cache =>
    cache.put('/__push_owner', new Response(String(event.data.userId || '')))));
});
self.addEventListener('push', event => {
  event.waitUntil((async () => {
    let payload;
    try { payload = event.data.json(); } catch { return; }
    const stored = await (await caches.open('justfai-push-owner')).match('/__push_owner');
    const owner = stored && await stored.text();
    if (!owner || owner !== payload.recipient) return;
    await self.registration.showNotification(payload.title || 'JustfAI notification', {
      body: payload.body || 'You have a new notification.', tag: `justfai-${payload.id}`,
      data: {url: '/notifications'},
    });
  })());
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const target = new URL('/notifications', self.location.origin).href;
    const windows = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    for (const window of windows) {
      if (new URL(window.url).origin === self.location.origin) {
        await window.navigate(target); return window.focus();
      }
    }
    return self.clients.openWindow(target);
  })());
});
