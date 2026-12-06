// Service worker: abre la app sin conexión y recibe recordatorios.
// Estrategia "red primero": con internet siempre obtienes la versión más nueva;
// sin internet usa la copia guardada.
const CACHE = "constancia-v4";
const SHELL = [
  "./",
  "index.html",
  "css/styles.css",
  "js/app.js",
  "js/store.js",
  "js/streaks.js",
  "js/voice.js",
  "js/physical.js",
  "js/vocab.js",
  "js/drill.js",
  "js/words-en.js",
  "js/progress.js",
  "js/sync.js",
  "js/exporter.js",
  "js/push.js",
  "js/config.js",
  "manifest.webmanifest",
  "icons/icon-192.png",
  "icons/apple-touch-icon.png",
  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => Promise.allSettled(SHELL.map((u) => c.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Nunca guardar en caché la base de datos ni los archivos privados.
  if (url.hostname.endsWith("supabase.co")) return;
  const cacheable = url.origin === location.origin || url.hostname === "cdn.jsdelivr.net";
  if (!cacheable) return;

  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(req, { ignoreSearch: url.origin === location.origin }).then((r) => r || caches.match("index.html"))
      )
  );
});

// ---------- Recordatorios ----------
self.addEventListener("push", (e) => {
  let data = {};
  try {
    data = e.data ? e.data.json() : {};
  } catch {
    data = { body: e.data?.text() };
  }
  e.waitUntil(
    self.registration.showNotification(data.title || "Constancia", {
      body: data.body || "Tienes tareas pendientes hoy.",
      icon: "icons/icon-192.png",
      badge: "icons/icon-192.png",
      tag: "constancia-recordatorio",
      data: { url: data.url || "./" },
    })
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const target = new URL(e.notification.data?.url || "./", self.registration.scope).href;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.startsWith(self.registration.scope) && "focus" in c) return c.focus();
      }
      return self.clients.openWindow(target);
    })
  );
});
