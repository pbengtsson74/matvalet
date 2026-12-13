
const cacheName = "staging-matvalet-b14482c4e10c44f0";
const assets = ["./","./index.html","./manifest.webmanifest","./favicon.ico","./apple-touch-icon.png","./icon-192.png","./icon-512.png","./icon-maskable-512.png","./brand-mark.svg","./food/beef.webp","./food/casserole.webp","./food/chicken.webp","./food/pasta.webp","./food/pizza.webp","./food/pork.webp","./food/potato.webp","./food/rice.webp","./food/sausage.webp","./food/soup.webp","./food/stew.webp","./food/vegetable.webp","./assets/index-DlS1pw98.js","./assets/index-fgb6btvA.css"].map(path => new URL(path, self.registration.scope).href);
const fallbackFood = new URL("./food/vegetable.webp", self.registration.scope).href;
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
        if (response.ok) {
          await cache.put(event.request, response.clone());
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