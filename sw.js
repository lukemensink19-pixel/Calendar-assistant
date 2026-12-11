// Luke's Calendar service worker.
// 1. Offline: try the network first so updates show up straight away,
//    and fall back to the last saved copy when there's no connection.
// 2. Morning briefings: when the relay's 10am wake-up arrives, write the
//    briefing from the calendar copy kept on this device and show it.
importScripts("briefing.js");

const CACHE = "lukes-calendar-v3";
const SHELL = ["./", "index.html", "styles.css", "app.js", "briefing.js", "local-assistant.js", "manifest.webmanifest",
  "images/meadow-wide.jpg", "images/meadow-tall.jpg", "images/apple-touch-icon.png", "images/icon-192.png", "images/icon-512.png", "images/favicon-32.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // never cache calls to Claude or the relay
  if (url.hostname.endsWith("anthropic.com") || url.pathname.includes("/relay/") || url.hostname.endsWith("workers.dev")) return;
  const cacheable = url.origin === location.origin || /fonts\.(googleapis|gstatic)\.com|esm\.sh/.test(url.hostname);
  if (!cacheable) return;
  e.respondWith(
    fetch(req).then((res) => {
      if (res.ok || res.type === "opaque") { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then((hit) => hit || (req.mode === "navigate" ? caches.match("index.html") : Response.error())))
  );
});

// ---------- 10am briefing ----------
self.addEventListener("push", (e) => {
  e.waitUntil((async () => {
    let data = null;
    try { data = await self.Briefing.load(); } catch {}
    const b = data ? self.Briefing.forToday(data) : { kind: "daily", title: "Good morning", body: "Open Luke's to see what's on today." };
    await self.registration.showNotification(b.kind === "weekly" ? `${b.title}` : `Today: ${b.title}`, {
      body: b.body,
      icon: "images/icon-192.png",
      badge: "images/favicon-32.png",
      tag: "briefing",
      renotify: true,
      data: { url: `./?brief=${b.kind}` },
    });
  })());
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "./", self.registration.scope).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) {
      if ("navigate" in w) { const n = await w.navigate(url).catch(() => null); if (n) return n.focus(); }
    }
    return self.clients.openWindow(url);
  })());
});
