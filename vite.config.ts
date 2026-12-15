import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { foodFiles, fallbackFood } from './src/food-registry.ts'

export default defineConfig(({mode}) => ({
  base: './',
  build: mode === 'preview' ? {rollupOptions:{input:{app:'index.html',catalog:'catalog.html'}}} : undefined,
  plugins: [react(), {
    name: 'matvalet-offline',
    transformIndexHtml(html) {
      if (mode === 'staging') return html.replace('Matvalet – veckans middagar', 'Matvalet – testmiljö')
        .replace('name="apple-mobile-web-app-title" content="Matvalet"', 'name="apple-mobile-web-app-title" content="Matvalet Staging"')
        .replace('</head>', `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src https://xwuuwqkiqlntxjepmawg.supabase.co; style-src 'self' 'unsafe-inline'; img-src 'self' data:; form-action 'none'; base-uri 'none'; object-src 'none'">\n    </head>`)
      if (mode !== 'preview') return html
      return html.replace('Matvalet – veckans middagar', 'Matvalet – förhandsvisning')
        .replace('name="apple-mobile-web-app-title" content="Matvalet"', 'name="apple-mobile-web-app-title" content="Matvalet Preview"')
        .replace('</head>', `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; form-action 'none'; base-uri 'none'; object-src 'none'">\n    </head>`)
    },
    writeBundle({dir}) {
      if ((mode !== 'preview' && mode !== 'staging') || !dir) return
      const path = dir + '/manifest.webmanifest'
      const manifest = JSON.parse(readFileSync(path, 'utf8'))
      manifest.id = mode === 'staging' ? '/matvalet/staging/' : '/matvalet/preview/'
      manifest.name = mode === 'staging' ? 'Matvalet – testmiljö' : 'Matvalet – förhandsvisning'
      manifest.short_name = mode === 'staging' ? 'Matvalet Staging' : 'Matvalet Preview'
      writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n')
    },
    generateBundle(_, bundle) {
      const staticFiles = ['manifest.webmanifest', 'favicon.ico', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'brand-mark.svg']
      staticFiles.push(...foodFiles)
      const assets = ['./', './index.html', ...(mode === 'preview' ? ['./catalog.html'] : []), ...staticFiles.map(name => './' + name), ...Object.keys(bundle).map(name => './' + name)]
      const hash = createHash('sha256')
      for (const file of Object.values(bundle)) hash.update(file.type === 'chunk' ? file.code : file.source)
      for (const name of staticFiles) hash.update(readFileSync('public/' + name))
      hash.update(readFileSync('index.html'))
      if (mode === 'preview') hash.update(readFileSync('catalog.html'))
      hash.update(readFileSync('vite.config.ts'))
      hash.update(mode)
      const cachePrefix = mode === 'preview' ? 'bengtssons-preview-' : mode === 'staging' ? 'staging-matvalet-' : 'matvalet-'
      const version = hash.digest('hex').slice(0, 16)
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: `
const cacheName = "${cachePrefix}${version}";
const assets = ${JSON.stringify(assets)}.map(path => new URL(path, self.registration.scope).href);
const fallbackFood = new URL(${JSON.stringify(fallbackFood)}, self.registration.scope).href;
const foodPath = new URL("./food/", self.registration.scope).href;
const installIcons = ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png']
  .map(path => new URL(path, self.registration.scope).href);
const precache = assets.filter(url => (!url.startsWith(foodPath) && !installIcons.includes(url)) || url === fallbackFood);
self.addEventListener("install", event => event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(precache.map(url => new Request(url, { cache: "reload" }))))));
self.addEventListener("activate", event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith("${cachePrefix}") && key !== cacheName).map(key => caches.delete(key)))).then(() => self.clients.claim())));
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
});${mode === 'preview' ? '' : `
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
});`
}` })
    },
  }],
  test: { include: ['tests/**/*.test.ts'], testTimeout: 25000 },
}))
