// Service worker do leitor: faz streaming de vídeo/áudio do Google Drive com suporte a Range (avançar/voltar).
// O <video>/<audio> pede ".../__drive/<id>?t=<token>"; este worker troca por uma chamada à API do Drive com
// o cabeçalho Authorization. O pedido nunca sai do navegador com o token na URL (só é usado com o worker ativo).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

let tokenAtual = null;
self.addEventListener('message', e => {
  if (e.data && e.data.tipo === 'token' && e.data.valor) tokenAtual = e.data.valor;
});

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== self.location.origin) return;
  const i = u.pathname.indexOf('/__drive/');
  if (i < 0) return;
  const id = decodeURIComponent(u.pathname.slice(i + 9));
  const token = u.searchParams.get('t');
  e.respondWith(streamDrive(id, token, e.request));
});

const tamanhos = new Map();
async function tamanho(id, token) {
  if (!tamanhos.has(id)) {
    const r = await fetch(`https://www.googleapis.com/drive/v3/files/${id}?fields=size&supportsAllDrives=true`, { headers: { Authorization: 'Bearer ' + token } });
    if (!r.ok) return 0;
    tamanhos.set(id, Number((await r.json()).size) || 0);
  }
  return tamanhos.get(id);
}

async function streamDrive(id, token, req) {
  const tok = tokenAtual || token;
  if (!tok || !/^[-\w]+$/.test(id)) return new Response('pedido inválido', { status: 400 });
  const headers = { Authorization: 'Bearer ' + tok };
  const range = req.headers.get('range');
  if (range) headers.Range = range;
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media&supportsAllDrives=true`, { headers });
  const h = new Headers();
  for (const k of ['content-type', 'content-length', 'content-range', 'last-modified', 'etag']) {
    const v = r.headers.get(k); if (v) h.set(k, v);
  }
  // A API do Drive não expõe Content-Range por CORS; sem ele o <video> não consegue avançar. Remonta a partir do tamanho.
  if (r.status === 206 && !h.has('content-range')) {
    const total = await tamanho(id, token);
    const ini = Number((/bytes=(\d+)-/.exec(range) || [])[1] || 0);
    const len = Number(h.get('content-length'));
    if (total && len) h.set('content-range', `bytes ${ini}-${ini + len - 1}/${total}`);
  }
  h.set('accept-ranges', 'bytes');
  h.set('cache-control', 'no-store');
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
}
