// Solo avisos push del CRM: no guarda ni intercepta páginas.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch { /* sin datos */ }
  e.waitUntil(self.registration.showNotification(d.title || 'CRM La Montada', { body: d.body || '', icon: '/app-icon-v2-192.png', data: { url: d.url || '/lineas/montada-sound/crm' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((cs) => { const c = cs[0]; return c ? c.navigate(url).then((w) => (w || c).focus()) : self.clients.openWindow(url); }));
});
