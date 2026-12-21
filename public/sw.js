/* MizanFlow — service worker minimal : rend l'application installable et affiche une page « hors ligne »
   quand le réseau manque. Rien d'autre n'est mis en cache : les données (API) et le code viennent toujours du serveur. */
const OFFLINE = 'mf-offline-v1';
const PAGE = '/offline.html';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(OFFLINE).then((c) => c.addAll([PAGE, '/icons/icon-192.png'])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== OFFLINE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => caches.match(PAGE)));
});
