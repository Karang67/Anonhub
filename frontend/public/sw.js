/**
 * Trinetra Service Worker (sw.js)
 * Network-first for HTML/JS/CSS so users ALWAYS get the latest deployed version
 * without needing manual refreshes. Cache-first only for static media/icons offline.
 */

const CACHE_NAME = 'trinetra-v2';

// Install: activate immediately without waiting for old tabs to close
self.addEventListener('install', () => {
  self.skipWaiting();
});

// Activate: purge ALL previous caches (e.g. trinetra-v1) and take control immediately
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter((name) => name !== CACHE_NAME)
            .map((name) => caches.delete(name))
        )
      )
      .then(() => self.clients.claim())
  );
});

// Fetch handler
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Skip non-GET, cross-origin, API, and socket requests
  if (event.request.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/socket.io/') ||
    url.pathname.startsWith('/upload') ||
    url.pathname.startsWith('/join-') ||
    url.pathname.startsWith('/create-')
  ) {
    return;
  }

  const isStaticMedia = /\.(png|jpg|jpeg|gif|webp|svg|ico|woff2?)$/i.test(url.pathname);

  // Cache-first ONLY for static images/icons/fonts
  if (isStaticMedia) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetch(event.request).then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return res;
        });
      })
    );
    return;
  }

  // Network-first for HTML, JS, CSS, and manifest so updates load on the FIRST visit
  event.respondWith(
    fetch(event.request, { cache: 'no-store' })
      .then((res) => {
        if (res && res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return res;
      })
      .catch(() => {
        return caches.match(event.request).then((cached) => {
          if (cached) return cached;
          if (event.request.mode === 'navigate') {
            return caches.match('/index.html');
          }
          return new Response('Offline', { status: 503, statusText: 'Offline' });
        });
      })
  );
});

// Push notifications
self.addEventListener('push', (event) => {
  let data = { title: 'Trinetra', body: 'New activity!' };
  try {
    if (event.data) data = event.data.json();
  } catch (_) {}
  event.waitUntil(
    self.registration.showNotification(data.title || 'Trinetra', {
      body: data.body || 'You have a new message.',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: 'trinetra-notification',
      renotify: true
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl = event.notification.data?.url || '/';
  let safeUrl = '/';
  try {
    const parsed = new URL(rawUrl, self.location.origin);
    if (parsed.origin === self.location.origin) {
      safeUrl = parsed.pathname + parsed.search + parsed.hash;
    }
  } catch (_) {
    safeUrl = '/';
  }
  event.waitUntil(clients.openWindow(safeUrl));
});
