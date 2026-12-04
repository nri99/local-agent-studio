// Service worker: only for notifications. Phone browsers (Chrome on Android, Safari for home-screen
// apps) can't show `new Notification(...)` from a page; they need a service worker to show them and
// to open the right agent when one is tapped. Nothing is cached, so the UI is always current.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// Web Push from Agent Studio (server/push.js): reminders, questions, approvals, finished tasks, price
// drops, also when no page is open. A page in front shows its own toast, so the push is skipped then;
// the same tag replaces a notification the page already showed instead of adding a second one.
self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data?.json() || {}; } catch { m = { body: e.data?.text() || '' }; }
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (wins.some((w) => w.visibilityState === 'visible' && w.focused)) return;
    await self.registration.showNotification(m.title || 'Agent Studio', { body: m.body || '', tag: m.tag, data: { agentId: m.agentId }, icon: '/icon.svg', badge: '/icon.svg' });
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const agentId = e.notification.data?.agentId;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = wins.find((w) => new URL(w.url).origin === self.location.origin);
    if (win) {
      await win.focus();
      if (agentId) win.postMessage({ openAgent: agentId });
      return;
    }
    await self.clients.openWindow(agentId ? `/?agent=${encodeURIComponent(agentId)}` : '/');
  })());
});
