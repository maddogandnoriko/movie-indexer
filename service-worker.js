const APP_VERSION = "v1.4.6";
const FALLBACK_VERSION = "v1.4.4";
const CACHE_VERSION = `movie-indexer-${APP_VERSION}`;
const ASSETS_TO_CACHE = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icon.png",
  "./css/style.css",
  "./js/app.js",
  "./js/media.js",
  "./js/storage.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(ASSETS_TO_CACHE))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_VERSION)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);
  const isSameOrigin = url.origin === self.location.origin;
  const isAppShell =
    event.request.mode === "navigate" ||
    /\.(?:html|js|css)$/i.test(url.pathname);

  if (isSameOrigin && isAppShell) {
    event.respondWith(
      fetch(event.request)
        .then((networkResponse) => {
          if (
            networkResponse &&
            networkResponse.status === 200 &&
            networkResponse.type === "basic"
          ) {
            const clone = networkResponse.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(event.request, clone));
          }
          return networkResponse;
        })
        .catch(() => caches.match(event.request, { ignoreSearch: true }))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }
      return fetch(event.request).then((networkResponse) => {
        if (
          networkResponse &&
          networkResponse.status === 200 &&
          networkResponse.type === "basic"
        ) {
          const clone = networkResponse.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(event.request, clone));
        }
        return networkResponse;
      });
    })
  );
});

















const ASSETS_TO_CACHE = [
  "./",
  "./index.html",
  "./version.json",
  "./manifest.json",
  "./icon.png",
  "./css/style.css",
  "./js/app.js",
  "./js/media.js",
  "./js/storage.js"
];

async function getAppVersion() {
  try {
    const res = await fetch("./version.json", { cache: "no-store" });
    if (!res.ok) return FALLBACK_VERSION;
    const data = await res.json();
    return String(data?.version || FALLBACK_VERSION).trim();
  } catch {
    return FALLBACK_VERSION;
  }
}

async function getCacheVersion() {
  const version = await getAppVersion();
  return `movie-indexer-${version}`;
}