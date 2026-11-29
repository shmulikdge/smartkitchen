/* KitchenSmart service worker: app-shell cache + offline fallback. Bump V when you ship a new index.html. */
const V = 'ks-ff682ee27c';
const SHELL = ["./", "index.html", "manifest.webmanifest", "manifest.json", "icon.svg", "icon-192.png", "icon-512.png", "assets/app.38c6330f9e.css", "assets/app.785047bcd6.js", "assets/react-18.3.1.js", "assets/react-dom-18.3.1.js", "assets/rubik-hebrew.197b6dbe5c.woff2", "assets/rubik-latin.691cd1d9b4.woff2", "assets/assistant-hebrew.f9805e7a16.woff2", "assets/assistant-latin.26b77cc317.woff2"];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.hostname.endsWith('supabase.co') || u.hostname.endsWith('supabase.in') || u.pathname.indexOf('/api/') === 0) return; /* never cache auth or data calls */
  if (r.mode === 'navigate') {
    e.respondWith(fetch(r).then((res) => { const cp = res.clone(); caches.open(V).then((c) => c.put('index.html', cp)); return res; }).catch(() => caches.match('index.html')));
    return;
  }
  e.respondWith(caches.match(r).then((hit) => {
    const net = fetch(r).then((res) => { if (res && (res.ok || res.type === 'opaque')) { const cp = res.clone(); caches.open(V).then((c) => c.put(r, cp)); } return res; }).catch(() => hit);
    return hit || net;
  }));
});
