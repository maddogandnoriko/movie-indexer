const FALLBACK_VERSION= "v1.4.28";
const CACHE_PREFIX = "movie-indexer-";
const ASSETS_TO_CACHE = [
  "./",
  "./index.html",
  "./version.json",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png",
  "./css/styles.css",
  "./js/app.js",
  "./js/library-view.js",
  "./js/media.js",
  "./js/storage.js",
  "./js/scanner.js",
  "./js/ui-chrome.js",
  "./js/vendor/mediabunny.min.mjs"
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
  return `${CACHE_PREFIX}${version}`;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    getCacheVersion().then((cacheVersion) =>
      caches.open(cacheVersion).then((cache) => cache.addAll(ASSETS_TO_CACHE))
    )
  );
  // self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    getCacheVersion().then((cacheVersion) =>
      caches.keys().then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== cacheVersion)
            .map((key) => caches.delete(key))
        )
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
        .then(async (networkResponse) => {
          if (
            networkResponse &&
            networkResponse.status === 200 &&
            networkResponse.type === "basic"
          ) {
            const cacheVersion = await getCacheVersion();
            const clone = networkResponse.clone();
            caches.open(cacheVersion).then((cache) => cache.put(event.request, clone));
          }
          return networkResponse;
        })
        .catch(async () => {
          const cacheVersion = await getCacheVersion();
          const cache = await caches.open(cacheVersion);
          return (
            (await cache.match(event.request, { ignoreSearch: true })) ||
            caches.match(event.request, { ignoreSearch: true })
          );
        })
    );
    return;
  }

  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }
      return fetch(event.request).then(async (networkResponse) => {
        if (
          networkResponse &&
          networkResponse.status === 200 &&
          networkResponse.type === "basic"
        ) {
          const cacheVersion = await getCacheVersion();
          const clone = networkResponse.clone();
          caches.open(cacheVersion).then((cache) => cache.put(event.request, clone));
        }
        return networkResponse;
      });
    })
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});