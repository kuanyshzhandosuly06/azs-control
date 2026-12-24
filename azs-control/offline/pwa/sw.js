const C = 'azs-v3'
const FILES = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png']
self.addEventListener('install', (e) => { e.waitUntil(caches.open(C).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())) })
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== C).map((k) => caches.delete(k)))).then(() => self.clients.claim())) })
// Бет: алдымен желіден (жаңа нұсқа), желі жоқ болса кэштен. Қалғаны: кэштен.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).pathname.includes('/cloud/')) return // бұлттық нұсқа өз кэшін өзі басқарады
  const isPage = e.request.mode === 'navigate' || /\/(index\.html)?$/.test(new URL(e.request.url).pathname)
  e.respondWith(isPage
    ? fetch(e.request).then((r) => { const copy = r.clone(); caches.open(C).then((c) => c.put('./index.html', copy)); return r }).catch(() => caches.match('./index.html'))
    : caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request)))
})
