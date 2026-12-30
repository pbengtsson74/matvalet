
const cacheName = "staging-matvalet-86d31789fab79dce";
const assets = ["./","./index.html","./manifest.webmanifest","./favicon.ico","./apple-touch-icon.png","./icon-192.png","./icon-512.png","./icon-maskable-512.png","./brand-mark.svg","./food/IMG-001.webp","./food/IMG-002.webp","./food/IMG-003.webp","./food/IMG-004.webp","./food/IMG-005.webp","./food/IMG-006.webp","./food/IMG-007.webp","./food/IMG-008.webp","./food/IMG-009.webp","./food/IMG-010.webp","./food/IMG-011.webp","./food/IMG-012.webp","./food/IMG-013.webp","./food/IMG-014.webp","./food/IMG-015.webp","./food/IMG-016.webp","./food/IMG-017.webp","./food/IMG-018.webp","./food/IMG-019.webp","./food/IMG-021.webp","./food/IMG-022.webp","./food/IMG-023.webp","./food/IMG-024.webp","./food/IMG-025.webp","./food/IMG-026.webp","./food/IMG-027.webp","./food/IMG-028.webp","./food/IMG-029.webp","./food/IMG-030.webp","./food/IMG-031.webp","./food/IMG-032.webp","./food/IMG-033.webp","./food/IMG-034.webp","./food/IMG-035.webp","./food/IMG-036.webp","./food/IMG-037.webp","./food/IMG-038.webp","./food/IMG-039.webp","./food/IMG-040.webp","./food/IMG-041.webp","./food/IMG-042.webp","./food/IMG-043.webp","./food/IMG-044.webp","./food/IMG-045.webp","./food/IMG-046.webp","./food/IMG-047.webp","./food/IMG-048.webp","./food/IMG-049.webp","./food/IMG-050.webp","./food/IMG-051.webp","./food/IMG-052.webp","./food/IMG-053.webp","./food/IMG-054.webp","./food/IMG-055.webp","./food/IMG-056.webp","./food/IMG-057.webp","./food/IMG-058.webp","./food/IMG-059.webp","./food/IMG-060.webp","./food/IMG-061.webp","./food/IMG-062.webp","./food/IMG-063.webp","./food/IMG-064.webp","./food/IMG-065.webp","./food/IMG-066.webp","./food/IMG-067.webp","./food/IMG-068.webp","./food/IMG-069.webp","./food/IMG-070.webp","./food/IMG-071.webp","./food/IMG-072.webp","./food/IMG-073.webp","./food/IMG-074.webp","./food/IMG-075.webp","./food/IMG-076.webp","./food/IMG-077.webp","./food/IMG-078.webp","./food/IMG-079.webp","./food/IMG-080.webp","./food/IMG-081.webp","./food/IMG-082.webp","./food/IMG-083.webp","./food/IMG-084.webp","./food/IMG-085.webp","./food/IMG-086.webp","./food/IMG-087.webp","./food/IMG-088.webp","./food/IMG-089.webp","./food/IMG-090.webp","./food/IMG-091.webp","./food/IMG-092.webp","./food/IMG-093.webp","./food/IMG-094.webp","./food/IMG-095.webp","./food/IMG-096.webp","./food/IMG-097.webp","./food/IMG-098.webp","./food/IMG-099.webp","./food/IMG-100.webp","./food/IMG-101.webp","./food/IMG-102.webp","./food/IMG-103.webp","./food/IMG-104.webp","./food/IMG-105.webp","./food/IMG-106.webp","./food/IMG-107.webp","./food/IMG-108.webp","./food/IMG-109.webp","./food/IMG-110.webp","./food/IMG-111.webp","./food/IMG-112.webp","./food/IMG-113.webp","./food/IMG-114.webp","./food/IMG-115.webp","./food/IMG-116.webp","./food/IMG-117.webp","./food/IMG-118.webp","./food/beef.webp","./food/casserole.webp","./food/chicken.webp","./food/neutral.svg","./food/pasta.webp","./food/pizza.webp","./food/pork.webp","./food/potato.webp","./food/rice.webp","./food/sausage.webp","./food/soup.webp","./food/stew.webp","./food/vegetable.webp","./assets/index-99EYw8Hx.js","./assets/index-DcFlOhr7.css"].map(path => new URL(path, self.registration.scope).href);
const fallbackFood = new URL("./food/neutral.svg", self.registration.scope).href;
const foodPath = new URL("./food/", self.registration.scope).href;
const installIcons = ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png']
  .map(path => new URL(path, self.registration.scope).href);
const precache = assets.filter(url => (!url.startsWith(foodPath) && !installIcons.includes(url)) || url === fallbackFood);
self.addEventListener("install", event => event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(precache.map(url => new Request(url, { cache: "reload" }))))));
self.addEventListener("activate", event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith("staging-matvalet-") && key !== cacheName).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  if (event.request.mode === "navigate" && event.request.url.startsWith(self.registration.scope)) {
    event.respondWith(fetch(event.request, { signal: AbortSignal.timeout(3500) }).catch(() => caches.open(cacheName).then(async cache => (await cache.match(event.request,{ignoreSearch:true})) || cache.match(assets[0]))));
  } else if (assets.includes(event.request.url) && event.request.url.startsWith(foodPath)) {
    event.respondWith(caches.open(cacheName).then(async cache => {
      const known = await cache.match(event.request, { ignoreVary: true });
      if (known) return known;
      try {
        const response = await fetch(event.request);
        if (response.ok && response.headers.get("content-type")?.startsWith("image/")) {
          await cache.put(event.request, response.clone()).catch(() => undefined);
          return response;
        }
      } catch { }
      return cache.match(fallbackFood);
    }));
  } else if (assets.includes(event.request.url)) {
    event.respondWith(caches.open(cacheName).then(cache => cache.match(event.request, { ignoreVary: true })).then(response => response || fetch(event.request)));
  }
});
self.addEventListener("push", event => {
  let payload;
  try { payload = event.data?.json(); } catch { return; }
  if (!payload || typeof payload.title !== "string" || typeof payload.body !== "string") return;
  event.waitUntil(self.registration.showNotification(payload.title, {
    body: payload.body, icon: new URL("icon-192.png", self.registration.scope).href,
    data: { url: payload.url }
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const scope = new URL(self.registration.scope);
    let target;
    try { target = new URL(event.notification.data?.url ?? scope.href, scope); } catch { target = scope; }
    if (target.origin !== scope.origin || target.pathname !== scope.pathname) target = scope;
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const window = windows.find(client => new URL(client.url).pathname === scope.pathname);
    if (window) {
      const updated = await window.navigate(target.href);
      if (updated) return updated.focus();
    }
    return self.clients.openWindow(target.href);
  })());
});