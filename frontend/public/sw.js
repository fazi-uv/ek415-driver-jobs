// Service worker for EK415 Driver Jobs — Web Push only.
// The app itself is a normal React SPA; this worker's job is to show a
// phone notification when a push message arrives while the portal is
// closed or the phone is locked, and to open the portal when the
// notification is tapped. It never caches app files.
self.addEventListener('push', (event) => {
  let data = { title: 'EK415 Driver Jobs', body: 'You have a new notification.', url: '/driver', tag: 'ek415' };
  try {
    if (event.data) data = { ...data, ...event.data.json() };
  } catch {
    // Ignore — the default above is shown.
  }
  const options = {
    body: data.body,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: data.tag || 'ek415',
    renotify: true,
    data: { url: data.url || '/driver' },
  };
  event.waitUntil(self.registration.showNotification(data.title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/driver';
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of all) {
        try {
          if (new URL(client.url).pathname === url) {
            await client.focus();
            return;
          }
        } catch {
          // Ignore — fall through to opening a new window.
        }
      }
      if (self.clients.openWindow) await self.clients.openWindow(url);
    })()
  );
});
