/* Touffu Gestion — service worker des notifications (Web Push, 2026-12-15).
   Rôle unique : afficher les notifications envoyées par le relais Supabase (« woo-commandes ») même quand l'appli est fermée,
   et rouvrir l'appli sur la bonne page au toucher. Aucun cache : l'appli se charge toujours comme avant. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { texte: e.data ? e.data.text() : '' }; }
  const opts = {
    body: d.texte || '',
    icon: 'icons/icone-192.png?v=20261216a',
    badge: 'icons/badge-96.png?v=20261216a',
    tag: d.tag || undefined,
    renotify: !!d.tag,
    data: { url: d.url || '#/' },
    vibrate: d.type === 'commandes' ? [120, 60, 120] : undefined
  };
  e.waitUntil(self.registration.showNotification(d.titre || 'Touffu Gestion', opts));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const hash = (e.notification.data && e.notification.data.url) || '#/';
  const url = new URL(hash, self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const c = list.find(w => w.url.startsWith(self.registration.scope));
    if (c) { c.postMessage({ touffuGo: hash }); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
