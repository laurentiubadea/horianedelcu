// Service worker pentru dashboard-ul de admin: doar notificări push (fără cache, datele sunt mereu proaspete).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { body: e.data ? e.data.text() : '' };
  }
  const url = d.url || '/admin/';
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title || 'Horia Nedelcu · Admin', {
      body: d.body || '',
      tag: d.tag || undefined,
      icon: '/admin/icon-192.png',
      badge: '/admin/icon-192.png',
      data: { url },
    }),
    self.navigator.setAppBadge ? self.navigator.setAppBadge().catch(() => {}) : null,
    // Dacă aplicația e deschisă, își reîncarcă lista
    self.clients.matchAll({ type: 'window' }).then((cs) => cs.forEach((c) => c.postMessage({ type: 'refresh' }))),
  ]));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/admin/', self.location.origin);
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    const open = cs.find((c) => new URL(c.url).pathname.startsWith('/admin'));
    if (open) {
      open.postMessage({ type: 'open', hash: url.hash.slice(1) });
      return open.focus();
    }
    return self.clients.openWindow(url.href);
  }));
});
