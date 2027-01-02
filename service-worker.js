const FALLBACK_VERSION= "v1.5.8";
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
  "./js/edit-modal.js",
  "./js/library-view.js",
  "./js/media.js",
  "./js/scanner.js",
  "./js/storage.js",
  "./js/ui-chrome.js",
  "./js/vendor/mediabunny.min.mjs"
];






const FALLBACK_VERSION = "v1.5.6";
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
  "./js/edit-modal.js",
  "./js/library-view.js",
  "./js/media.js",
  "./js/storage.js",
  "./js/scanner.js",
  "./js/ui-chrome.js",
  "./js/vendor/mediabunny.min.mjs"
];

let activeCacheName = null;

async function resolveCacheName() {
  if (activeCacheName) return activeCacheName;
  const version = await getAppVersion();
  activeCacheName = `${CACHE_PREFIX}${version}`;
  return activeCacheName;
}

async function matchFromAnyCache(request) {
  const primaryName = await resolveCacheName();
  const primaryCache = await caches.open(primaryName);
  const direct =
    (await primaryCache.match(request, { ignoreSearch: true })) ||
    (await caches.match(request, { ignoreSearch: true }));
  if (direct) return direct;

  if (request.mode === "navigate") {
    return (
      (await primaryCache.match("./index.html")) ||
      (await caches.match("./index.html"))
    );
  }
  return null;
}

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
    resolveCacheName().then((cacheVersion) =>
      caches.open(cacheVersion).then((cache) => cache.addAll(ASSETS_TO_CACHE))
    )
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      activeCacheName = null;
      const cacheVersion = await resolveCacheName();
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== cacheVersion)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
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
            const cacheVersion = await resolveCacheName();
            const clone = networkResponse.clone();
            caches.open(cacheVersion).then((cache) => cache.put(event.request, clone));
          }
          return networkResponse;
        })
        .catch(() => matchFromAnyCache(event.request))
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
          const cacheVersion = await resolveCacheName();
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