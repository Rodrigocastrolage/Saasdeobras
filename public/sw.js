// Avisos e abertura sem internet. NUNCA guarda página nem dado do sistema: só os arquivos fixos abaixo.
const VERSAO = '61deb04c7029' // resumo dos arquivos fixos; o teste confere e diz o valor novo quando algum muda
const FIXOS = ['/offline.html', '/offline.js', '/offline.css', '/icon.svg']
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(FIXOS.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((l) => Promise.all(l.filter((k) => k !== VERSAO).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return
  if (e.request.mode === 'navigate' && !u.pathname.startsWith('/api/')) e.respondWith(fetch(e.request).catch(async () => (await caches.match('/offline.html')) || Response.error()))
  else if (FIXOS.includes(u.pathname)) e.respondWith(caches.match(u.pathname).then((r) => r || fetch(e.request)))
})
self.addEventListener('push', (e) => {
  let m = {}
  try { m = e.data.json() } catch { /* mensagem vazia */ }
  e.waitUntil(self.registration.showNotification(String(m.titulo || 'Obra Certa'), {
    body: String(m.texto || ''), tag: String(m.grupo || 'aviso'), icon: '/icones/192.png', badge: '/icones/selo.png', lang: 'pt-BR', data: { url: m.url },
  }))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const pedido = e.notification.data && e.notification.data.url
  const url = typeof pedido === 'string' && /^\/app(\/|$)/.test(pedido) ? pedido : '/app' // nunca abre endereço de fora
  e.waitUntil(self.clients.openWindow(url))
})
