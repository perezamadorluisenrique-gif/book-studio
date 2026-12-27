// Keeps the page that opens a readers' copy on the device, so a book already opened on a phone can be read with no
// network. The network comes first, so a new version shows up. It is browser code, not Obsidian code.
const CACHE = "bs-reader";
const FILES = ["./", "read.js", "read.css"];
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith(
    fetch(request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          event.waitUntil(caches.open(CACHE).then((c) => c.put(request, copy)));
        }
        return res;
      })
      .catch(() => caches.open(CACHE).then((c) => c.match(request, { ignoreSearch: true })).then((r) => r || Response.error())),
  );
});
