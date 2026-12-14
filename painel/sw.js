// Service worker mínimo: permite instalar o Cronômetro como app.
// De propósito NÃO guarda páginas nem dados em cache: cada abertura busca a versão
// mais nova no servidor, e os dados do Supabase nunca ficam salvos no aparelho.
// Só a página "sem internet" fica guardada, para não aparecer a tela de erro do navegador.
const CACHE = 'cronometro-v1';
const OFFLINE = 'offline.html';

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.add(OFFLINE)));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(chaves => Promise.all(chaves.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate') return; // o resto vai direto para a rede
  e.respondWith(fetch(e.request).catch(() => caches.match(OFFLINE)));
});
