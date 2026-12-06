self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const href = event.notification.data?.href;
  if (typeof href !== 'string' || (href !== '/dashboard/discover?tab=requests' &&
      !/^\/dashboard\/chat\/[0-9a-f-]{36}$/i.test(href))) return;
  const target = new URL(href, self.location.origin);
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
    const existing = clients.find((client) => client.url === target.href) ??
      clients.find((client) => client.url.startsWith(`${target.origin}/dashboard/`));
    if (existing) {
      if (existing.url !== target.href) await existing.navigate(target.href);
      return existing.focus();
    }
    return self.clients.openWindow(target.href);
  }));
});
