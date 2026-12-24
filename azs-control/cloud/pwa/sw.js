const C = 'azs-cloud-v1'
const FILES = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png']
self.addEventListener('install', (e) => { e.waitUntil(caches.open(C).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())) })
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== C).map((k) => caches.delete(k)))).then(() => self.clients.claim())) })
// Тек осы сайттың файлдары: бет желіден (жаңа нұсқа), желі жоқ болса кэштен. Supabase сұраулары кэштелмейді.
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== location.origin) return
  const isPage = e.request.mode === 'navigate' || /\/(index\.html)?$/.test(u.pathname)
  e.respondWith(isPage
    ? fetch(e.request).then((r) => { const copy = r.clone(); caches.open(C).then((c) => c.put('./index.html', copy)); return r }).catch(() => caches.match('./index.html'))
    : caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request)))
})
