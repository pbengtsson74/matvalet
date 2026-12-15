
const cacheName = "bengtssons-preview-6225e6006e270f32";
const assets = ["./","./index.html","./catalog.html","./manifest.webmanifest","./favicon.ico","./apple-touch-icon.png","./icon-192.png","./icon-512.png","./icon-maskable-512.png","./brand-mark.svg","./food/beef.webp","./food/casserole.webp","./food/chicken.webp","./food/pasta.webp","./food/pizza.webp","./food/pork.webp","./food/potato.webp","./food/rice.webp","./food/sausage.webp","./food/soup.webp","./food/stew.webp","./food/vegetable.webp","./assets/app-DfZkLJCH.js","./assets/catalog-BlIcUQVE.js","./assets/style-oPiWgtDQ.js","./assets/catalog-DGIbm8Qy.css","./assets/style-D48ZoS21.css"].map(path => new URL(path, self.registration.scope).href);
const fallbackFood = new URL("./food/vegetable.webp", self.registration.scope).href;
const foodPath = new URL("./food/", self.registration.scope).href;
const installIcons = ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png']
  .map(path => new URL(path, self.registration.scope).href);
const precache = assets.filter(url => (!url.startsWith(foodPath) && !installIcons.includes(url)) || url === fallbackFood);
self.addEventListener("install", event => event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(precache.map(url => new Request(url, { cache: "reload" }))))));
self.addEventListener("activate", event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith("bengtssons-preview-") && key !== cacheName).map(key => caches.delete(key)))).then(() => self.clients.claim())));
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