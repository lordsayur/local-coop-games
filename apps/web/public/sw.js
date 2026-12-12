// Network first, cache as the fallback. Online you always get the newest files (no stale
// app, which is the trap with cache-first); offline the last visit's files still open, so a
// phone can join a LAN-only game without internet. Only same-origin GETs: the PeerJS
// signalling server and WebRTC traffic are never touched.
const CACHE = "lcg-runtime";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const r = e.request;
  if (r.method !== "GET" || new URL(r.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(r)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(r, copy));
        }
        return res;
      })
      // query strings (?peer=…) differ per session but the app files are the same
      .catch(() => caches.match(r, { ignoreSearch: true }).then((m) => m ?? Response.error())),
  );
});
