// Solo avisos push del CRM: no guarda ni intercepta páginas.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch { /* sin datos */ }
  const acciones = Array.isArray(d.actions) ? d.actions.slice(0, 2) : [];
  e.waitUntil(self.registration.showNotification(d.title || 'CRM La Montada', {
    body: d.body || '', icon: '/app-icon-v2-192.png',
    actions: acciones.map((a) => ({ action: a.accion, title: a.titulo })),
    data: { url: d.url || '/lineas/montada-sound/crm', acciones },
  }));
});
const abrir = (ruta) => {
  const url = new URL(ruta || '/', self.location.origin).href;
  return self.clients.matchAll({ type: 'window' }).then((cs) => { const c = cs[0]; return c ? c.navigate(url).then((w) => (w || c).focus()) : self.clients.openWindow(url); });
};
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const d = e.notification.data || {}, a = (d.acciones || []).find((x) => x.accion === e.action);
  // Botón firmado («Sí, contactado», «Sigue en conversación»…): se aplica sin abrir la app.
  if (a && /\/api\/crm\?ruta=accion/.test(a.url)) {
    e.waitUntil(fetch(a.url, { method: 'POST', headers: { Accept: 'application/json' } }).then((r) => r.json()).catch(() => ({ texto: 'No se ha podido guardar: ábrelo en el CRM.' }))
      .then((r) => self.registration.showNotification('CRM La Montada', { body: r.texto || 'Hecho.', icon: '/app-icon-v2-192.png', data: { url: d.url } })));
    return;
  }
  e.waitUntil(abrir(a ? a.url : d.url));
});
