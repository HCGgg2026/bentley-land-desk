// LotSignal x Bentley Homes offline PWA service worker.
// Caches the app shell and previously viewed Esri aerial thumbnails for fast field browsing.
// Strictly NEVER caches Google Maps or Google Street View assets (per Google Maps Platform terms).
const SHELL = "ls-shell-v110";
const AERIALS = "ls-aerials-v1";
const MAX_AERIALS = 260;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL)
      .then((c) => c.addAll(["./", "./manifest.webmanifest", "./favicon.svg", "./icon-180.png", "./icon-192.png", "./apple-touch-icon.png"]))
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith("ls-shell-") && k !== SHELL).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

function trimCache(cache) {
  cache.keys().then((keys) => {
    if (keys.length > MAX_AERIALS) {
      keys.slice(0, keys.length - MAX_AERIALS).forEach((k) => cache.delete(k));
    }
  }).catch(() => {});
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  let url;
  try { url = new URL(req.url); } catch (e) { return; }

  // Never intercept or store Google Maps / Street View requests
  if (url.hostname.endsWith("googleapis.com") || url.hostname.endsWith("gstatic.com") || url.hostname.endsWith("google.com")) {
    return;
  }

  // Cache-first for public Esri aerial thumbnails & Clarity tiles only
  const isEsriAerial = (
    ((url.hostname === "server.arcgisonline.com" || url.hostname === "services.arcgisonline.com") && url.pathname.includes("/World_Imagery/MapServer/export")) ||
    (url.hostname === "clarity.maptiles.arcgis.com" && url.pathname.includes("/World_Imagery/MapServer/tile/"))
  );
  if (isEsriAerial) {
    event.respondWith(
      caches.open(AERIALS).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const resp = await fetch(req);
        if (resp.ok || resp.type === "opaque") {
          cache.put(req, resp.clone());
          trimCache(cache);
        }
        return resp;
      }).catch(() => Response.error())
    );
    return;
  }

  // The map library is versioned and never changes, so one saved copy keeps the map code working offline
  if (url.hostname === "unpkg.com" && url.pathname.startsWith("/leaflet@")) {
    event.respondWith(
      caches.open(SHELL).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const resp = await fetch(req);
        if (resp.ok) cache.put(req, resp.clone());
        return resp;
      }).catch(() => Response.error())
    );
    return;
  }

  if (url.origin !== self.location.origin || url.pathname.endsWith("/sw.js")) return;

  // Network-first for HTML navigation so fresh builds always appear immediately when online
  if (req.mode === "navigate") {
    // A page in a folder below this one has its own helper. Saving it here would swap the two pages when there is no signal.
    const home = new URL("./", self.location).pathname;
    if (url.pathname !== home && url.pathname !== home + "index.html") return;
    event.respondWith(
      fetch(req, { cache: "no-store" })
        .then((resp) => {
          if (resp.ok && resp.type === "basic" && !resp.redirected) {
            const copy = resp.clone();
            caches.open(SHELL).then((c) => c.put("./", copy)).catch(() => {});
          }
          return resp;
        })
        .catch(() => caches.open(SHELL).then((c) => c.match("./")).then((m) => m || Response.error()))
    );
    return;
  }

  event.respondWith(caches.match(req).then((m) => m || fetch(req).catch(() => Response.error())));
});
