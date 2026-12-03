/* Service worker de Morositos V2
 * - App shell: precargado en la instalación (funciona sin conexión).
 * - CDN (Tailwind, Font Awesome, Google Fonts): se guarda la primera vez que
 *   se usa con internet y luego se sirve desde caché (stale-while-revalidate).
 * - API de la tasa BCV: siempre a la red (la app ya maneja el fallo con la
 *   última tasa guardada en localStorage).
 * Sube VERSION cada vez que cambies index.html para forzar la actualización.
 */
const VERSION = 'v7';
const SHELL_CACHE = 'morositos-shell-' + VERSION;
const RUNTIME_CACHE = 'morositos-runtime-' + VERSION;

const SHELL_FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png'
];

// Recursos externos que conviene tener ya guardados tras la primera visita online
const CDN_FILES = [
  'https://cdn.tailwindcss.com',
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css',
  'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL_CACHE);
    await shell.addAll(SHELL_FILES);

    // Si algún CDN falla no se cancela la instalación
    const runtime = await caches.open(RUNTIME_CACHE);
    await Promise.allSettled(CDN_FILES.map(async url => {
      const res = await fetch(new Request(url, { mode: 'no-cors' }));
      await runtime.put(url, res);
    }));

    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keep = [SHELL_CACHE, RUNTIME_CACHE];
    const names = await caches.keys();
    await Promise.all(names.filter(n => n.startsWith('morositos-') && !keep.includes(n)).map(n => caches.delete(n)));
    await self.clients.claim();
  })());
});

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const network = fetch(request).then(res => {
    // 200 normal u opaca (no-cors) son cacheables
    if (res && (res.status === 200 || res.type === 'opaque')) cache.put(request, res.clone());
    return res;
  }).catch(() => null);
  return cached || (await network) || Response.error();
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Tasa BCV: siempre red, sin caché
  if (url.hostname === 've.dolarapi.com') return;

  // Navegación: red primero con respaldo en caché (así se ven las actualizaciones)
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        const cache = await caches.open(SHELL_CACHE);
        cache.put('./index.html', res.clone());
        return res;
      } catch (e) {
        return (await caches.match('./index.html')) || (await caches.match('./')) || Response.error();
      }
    })());
    return;
  }

  // Mismo origen: caché con actualización en segundo plano
  if (url.origin === self.location.origin) {
    event.respondWith(staleWhileRevalidate(req, SHELL_CACHE));
    return;
  }

  // CDN permitidos
  const cdnHosts = ['cdn.tailwindcss.com', 'cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];
  if (cdnHosts.includes(url.hostname)) {
    event.respondWith(staleWhileRevalidate(req, RUNTIME_CACHE));
  }
});
