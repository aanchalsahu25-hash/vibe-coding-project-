const CACHE_NAME = 'clean-city-pro-v1';
const ASSETS = [
    './',
    'index.html',
    'style.css',
    'script.js',
    'report.html',
    'leaderboard.html',
    'my-reports.html',
    'admin.html',
    'tracking.html',
    'scanner.html',
    'marketplace.html',
    'events.html',
    'dust-voting.html',
    'firebase-config.js'
];

self.addEventListener('install', (e) => {
    e.waitUntil(
        caches.open(CACHE_NAME).then((cache) => {
            return cache.addAll(ASSETS);
        })
    );
    self.skipWaiting();
});

self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
        )
    );
    self.clients.claim();
});

// Network First, Falling back to Cache
self.addEventListener('fetch', (e) => {
    if (e.request.method !== 'GET') return;

    e.respondWith(
        fetch(e.request)
            .then((response) => {
                const resClone = response.clone();
                caches.open(CACHE_NAME).then((cache) => {
                    cache.put(e.request, resClone);
                });
                return response;
            })
            .catch(() => caches.match(e.request))
    );
});
