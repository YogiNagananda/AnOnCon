const keyFor = (userId: string) => `anon:browser-message-alerts:${userId}`;

export function browserAlertsEnabled(userId: string) {
  return typeof Notification !== 'undefined' && Notification.permission === 'granted' &&
    localStorage.getItem(keyFor(userId)) === '1';
}

export async function setBrowserAlerts(userId: string, enabled: boolean) {
  if (!enabled) {
    localStorage.removeItem(keyFor(userId));
    return false;
  }
  if (typeof Notification === 'undefined' || !('serviceWorker' in navigator)) {
    throw new Error('This browser does not support message alerts.');
  }
  if (await Notification.requestPermission() !== 'granted') {
    throw new Error('Notifications are blocked. Allow them in your browser’s site settings and try again.');
  }
  await navigator.serviceWorker.register('/message-alerts-sw.js');
  localStorage.setItem(keyFor(userId), '1');
  return true;
}

export async function showBrowserAlert(userId: string, eventId: string, href: string, body = 'You received a new message.') {
  if (!browserAlertsEnabled(userId)) return;
  const worker = await navigator.serviceWorker.getRegistration('/');
  if (!worker?.active) return;
  await worker.showNotification('Anon Connect', {
    body,
    tag: `anon-alert-${eventId}`,
    data: { href },
  });
}
