const VERSION = "sentra-v2";
const TILE_CACHE = `${VERSION}-tiles`;
const TILE_LIMIT = 900;

const SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/styles.css",
  "./js/main.js",
  "./js/settings.js",
  "./js/format.js",
  "./js/geo.js",
  "./js/map.js",
  "./js/nav.js",
  "./js/trip.js",
  "./js/media.js",
  "./js/telemetry.js",
  "./js/voice.js",
  "./js/guide.js",
  "./js/ui.js",
  "./vendor/leaflet/leaflet.js",
  "./vendor/leaflet/leaflet.css",
  "./vendor/fonts/Saira.ttf",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(VERSION);
      await Promise.all(SHELL.map((url) => cache.add(url).catch(() => {})));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== VERSION && k !== TILE_CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

async function trimTiles(cache) {
  const keys = await cache.keys();
  if (keys.length <= TILE_LIMIT) return;
  for (const key of keys.slice(0, keys.length - TILE_LIMIT + 200)) {
    await cache.delete(key);
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    if (req.mode === "navigate") {
      event.respondWith(
        (async () => {
          try {
            return await fetch(req);
          } catch {
            const cache = await caches.open(VERSION);
            return (await cache.match("./index.html")) || Response.error();
          }
        })(),
      );
      return;
    }

    event.respondWith(
      (async () => {
        const cache = await caches.open(VERSION);
        const cached = await cache.match(req, { ignoreSearch: false });
        const network = fetch(req)
          .then((res) => {
            if (res && res.ok) cache.put(req, res.clone());
            return res;
          })
          .catch(() => null);
        return cached || (await network) || new Response("", { status: 504 });
      })(),
    );
    return;
  }

  if (url.hostname.endsWith("basemaps.cartocdn.com")) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(TILE_CACHE);
        const hit = await cache.match(req);
        if (hit) return hit;
        try {
          const res = await fetch(req);
          // cross-origin tiles arrive as opaque responses, which are still cacheable
          if (res.ok || res.type === "opaque") {
            await cache.put(req, res.clone());
            trimTiles(cache);
          }
          return res;
        } catch {
          return new Response("", { status: 504 });
        }
      })(),
    );
  }
});
