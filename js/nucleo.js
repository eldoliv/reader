'use strict';
// ===================== núcleo: utilidades, login Google, Drive, estado sincronizado =====================
const CLIENT_ID = '107559956738-fa5bms1qaoicgd8fojm9bsk09p0igute.apps.googleusercontent.com'; // projeto Google "leitor-mangas"
const ESCOPOS = 'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.appdata';
const API = 'https://www.googleapis.com/drive/v3';
const PASTA_MIME = 'application/vnd.google-apps.folder';
const ARQ_ESTADO = 'estado-leitor.json';     // no appDataFolder (oculto, só este app vê)
const ARQ_ANTIGO = 'progresso-leitor.json';  // formato da versão 1, migrado uma vez
const CDN = {
  pdfjs: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/',
  epubjs: 'https://cdn.jsdelivr.net/npm/epubjs@0.3.93/dist/epub.min.js',
};

// ---------- tipos de mídia ----------
const RX = {
  img: /\.(jpe?g|png|webp|avif|gif|bmp|jxl)$/i,
  zip: /\.(cbz|zip)$/i,
  rar: /\.(cbr|rar|cb7|7z|cbt|tar)$/i,
  pdf: /\.pdf$/i,
  epub: /\.epub$/i,
  texto: /\.(txt|md|markdown)$/i,
  video: /\.(mp4|m4v|webm|mkv|mov|ogv)$/i,
  audio: /\.(mp3|m4a|m4b|aac|ogg|oga|opus|flac|wav)$/i,
};
const EXT_MIDIA = /\.(cbz|zip|cbr|rar|cb7|7z|cbt|tar|pdf|epub|txt|md|markdown|mp4|m4v|webm|mkv|mov|ogv|mp3|m4a|m4b|aac|ogg|oga|opus|flac|wav)$/i;
function tipoMidia(nome) {
  for (const t of ['zip', 'rar', 'pdf', 'epub', 'texto', 'video', 'audio']) if (RX[t].test(nome)) return t;
  return null;
}
const CAPA_RX = /^(capa|cover|folder|poster|thumb)\.(jpe?g|png|webp|avif)$/i;
const CATEGORIAS = { manga: 'Mangá', novel: 'Novel', livro: 'Livro', video: 'Vídeo', audio: 'Áudio' };
const ICONE_CAT = { manga: '📖', novel: '📘', livro: '📕', video: '🎬', audio: '🎧' };
// pasta de categoria (ex.: "Leitura/Mangás", "Leitura/Novel") -> categoria
const CAT_PASTA = [
  [/^(mangas?|hqs?|quadrinhos|comics?|manhwas?|manhuas?|webtoons?)$/, 'manga'],
  [/^(novels?|light ?novels?|web ?novels?|romances?)$/, 'novel'],
  [/^(livros?|books?|e-?books?|pdfs?)$/, 'livro'],
  [/^(videos?|animes?|filmes?|series?|movies?)$/, 'video'],
  [/^(audios?|audiobooks?|audiolivros?|musicas?|podcasts?)$/, 'audio'],
];
const categoriaDaPasta = nome => { const n = semAcento(nome).trim(); for (const [rx, c] of CAT_PASTA) if (rx.test(n)) return c; return null; };

// ---------- utilidades ----------
const $ = s => document.querySelector(s);
const semAcento = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// ordenação natural própria (não depende do Intl do navegador): "2" < "10" < "10.5" < "100"
function natural(a, b) {
  const re = /\d+(?:[.,]\d+)?|\D+/g;
  const pa = String(a).match(re) || [], pb = String(b).match(re) || [];
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
    const x = pa[i], y = pb[i], nx = /^\d/.test(x), ny = /^\d/.test(y);
    if (nx && ny) {
      const d = parseFloat(x.replace(',', '.')) - parseFloat(y.replace(',', '.'));
      if (d) return d;
      if (x.length !== y.length) return x.length - y.length;
    } else if (nx !== ny) return nx ? -1 : 1;
    else { const sx = semAcento(x), sy = semAcento(y); if (sx !== sy) return sx < sy ? -1 : 1; }
  }
  return pa.length - pb.length;
}
const ordenar = (lista, campo = 'nome') => lista.sort((a, b) => natural(a[campo], b[campo]));
const semExt = n => n.replace(/\.[^./]{1,9}$/, '');
function rotuloCap(nome, cat) {
  const n = semExt(nome).trim();
  if (/^\d+([.,]\d+)?$/.test(n)) return ({ video: 'Episódio ', audio: 'Faixa ', livro: 'Volume ', novel: 'Volume ' }[cat] || 'Capítulo ') + n.replace(/^0+(?=\d)/, '');
  return n;
}
const fmtTempo = s => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), ss = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`; };
function el(tag, attrs = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v; else if (k === 'html') e.innerHTML = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v != null && v !== false) e.setAttribute(k, v);
  }
  for (const f of filhos) if (f != null && f !== false) e.append(f);
  return e;
}
function aviso(msg) { const a = el('div', { class: 'aviso' }, msg); document.body.append(a); setTimeout(() => a.remove(), 2200); }
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};
const scriptsCarregados = {};
function carregarScript(src) {
  return scriptsCarregados[src] || (scriptsCarregados[src] = new Promise((ok, falha) => {
    const s = document.createElement('script'); s.src = src;
    s.onload = ok; s.onerror = () => { delete scriptsCarregados[src]; falha(new Error('Não consegui carregar ' + src.split('/').pop())); };
    document.head.append(s);
  }));
}

// ---------- preferências (por aparelho) ----------
const pref = Object.assign({ modo: 'rolagem', dir: 'rtl', tema: 'auto', filtro: 'todos', epubFluxo: 'paginated', fonte: 110 }, ls.get('pref', {}));
const salvarPref = () => ls.set('pref', pref);
function aplicarTema() { if (pref.tema === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.dataset.theme = pref.tema; }
const temaEscuro = () => pref.tema === 'dark' || (pref.tema === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
aplicarTema();

// ---------- login Google e persistência ----------
let token = ls.get('token', null);
const tokenValido = () => !!(token && token.expira > Date.now() + 60000);
let renovandoPromessa = null;

function notificarServiceWorkerToken() {
  if (navigator.serviceWorker && navigator.serviceWorker.controller && token && token.valor) {
    navigator.serviceWorker.controller.postMessage({ tipo: 'token', valor: token.valor });
  }
}

async function salvarEmailUsuario() {
  try {
    if (!tokenValido()) return;
    const r = await fetch(`${API}/about?fields=user(emailAddress)`, {
      headers: { Authorization: 'Bearer ' + token.valor }
    });
    if (r.ok) {
      const j = await r.json();
      if (j.user && j.user.emailAddress) ls.set('login_email', j.user.emailAddress);
    }
  } catch (e) {
    console.warn('Não foi possível obter email do usuário:', e);
  }
}

function pedirToken(silencioso = false) {
  if (silencioso && tokenValido()) return Promise.resolve(token);
  if (renovandoPromessa) return renovandoPromessa;
  renovandoPromessa = new Promise((ok, falha) => {
    if (!window.google || !google.accounts) {
      renovandoPromessa = null;
      return falha(new Error('O login do Google ainda está carregando. Tente de novo.'));
    }
    const email = ls.get('login_email', null);
    const client = google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: ESCOPOS,
      callback: async r => {
        renovandoPromessa = null;
        if (r.error) {
          if (r.error !== 'access_denied') ls.del('login_email');
          return falha(new Error(r.error));
        }
        token = { valor: r.access_token, expira: Date.now() + (Number(r.expires_in) || 3600) * 1000 };
        ls.set('token', token);
        notificarServiceWorkerToken();
        if (!email) await salvarEmailUsuario();
        ok(token);
      },
      error_callback: e => {
        renovandoPromessa = null;
        falha(new Error(e.type === 'popup_closed' ? 'login cancelado' : (e.type || 'login cancelado')));
      },
    });

    const opts = { prompt: '' }; // Nunca força tela de consentimento se já autorizou
    if (email) opts.login_hint = email;
    client.requestAccessToken(opts);
  });
  return renovandoPromessa;
}

// Deve ser chamada sincronamente no início de um clique/toque para preservar o gesto do usuário
function garantirTokenNoClique(fonte) {
  if (tokenValido()) return Promise.resolve(true);
  if (fonte && fonte.tipo !== 'drive') return Promise.resolve(true);
  if (!estado.fontes.length) return Promise.resolve(true);
  return pedirToken(false).then(() => true, e => {
    aviso('Não foi possível reconectar: ' + e.message);
    return false;
  });
}

const erroLogin = () => Object.assign(new Error('Entre com o Google para ver as pastas do Drive.'), { login: true });

async function driveFetch(url, opcoes = {}) {
  if (!tokenValido()) throw erroLogin();
  const r = await fetch(url, { ...opcoes, headers: { ...(opcoes.headers || {}), Authorization: 'Bearer ' + token.valor } });
  if (r.status === 401) { token = null; ls.del('token'); throw erroLogin(); }
  if (!r.ok) throw new Error(`O Drive respondeu ${r.status}`);
  return r;
}
async function listarDrive(q, campos = 'id,name,mimeType,size,modifiedTime', espaco) {
  const itens = []; let pagina = '';
  do {
    // fora do appData, inclui também drives compartilhados (pasta de outra pessoa ou de equipe)
    const extra = espaco ? '&spaces=' + espaco : '&supportsAllDrives=true&includeItemsFromAllDrives=true&corpora=allDrives';
    const j = await (await driveFetch(`${API}/files?q=${encodeURIComponent(q)}&fields=nextPageToken,files(${campos})&pageSize=1000${extra}${pagina ? '&pageToken=' + pagina : ''}`)).json();
    itens.push(...j.files); pagina = j.nextPageToken || '';
  } while (pagina);
  return itens;
}

// ---------- IndexedDB: capas em cache e pastas locais autorizadas ----------
const idb = (() => {
  let db = null;
  const abrir = () => db || (db = new Promise(ok => {
    try {
      const r = indexedDB.open('leitor-mangas', 2);
      r.onupgradeneeded = () => { for (const s of ['capas', 'fontes']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
      r.onsuccess = () => ok(r.result); r.onerror = () => ok(null);
    } catch { ok(null); }
  }));
  const op = (loja, modo, fn) => abrir().then(d => d && new Promise(ok => { try { const t = d.transaction(loja, modo); const req = fn(t.objectStore(loja)); t.oncomplete = () => ok(req && req.result); t.onerror = () => ok(null); } catch { ok(null); } }));
  return {
    get: (loja, k) => op(loja, 'readonly', s => s.get(k)),
    set: (loja, k, v) => op(loja, 'readwrite', s => s.put(v, k)),
    del: (loja, k) => op(loja, 'readwrite', s => s.delete(k)),
    todos: (loja) => op(loja, 'readonly', s => s.getAll()),
  };
})();

// ---------- estado sincronizado (appDataFolder do Drive + cópia local) ----------
// estado = { versao, fontes: [{id, tipo:'drive', pastaId, nome}], fontesAtualizado, titulos: { [id]: {...} }, migrado }
// titulos[id] = { nome, capitulo, capNome, pagina, total, pos, pct, tempo, leitura, lidos[], categoria, favorito, marcadores[], atualizado }
let estado = ls.get('estado', null) || { versao: 2, fontes: [], fontesAtualizado: 0, titulos: ls.get('progresso', {}) || {} };
let estadoArqId = null, estadoCarregado = false, salvarTimer = null;
const est = id => (estado.titulos[id] = estado.titulos[id] || { lidos: [], marcadores: [] });

function mesclar(remoto) {
  if (!remoto) return;
  const titulos = remoto.titulos || remoto; // aceita o formato antigo (só títulos)
  for (const [id, r] of Object.entries(titulos)) {
    if (!r || typeof r !== 'object') continue;
    const l = estado.titulos[id];
    const lidos = [...new Set([...(l && l.lidos || []), ...(r.lidos || [])])];
    const base = (!l || (r.atualizado || 0) > (l.atualizado || 0)) ? r : l;
    estado.titulos[id] = { ...base, lidos, marcadores: base.marcadores || [] };
  }
  if (remoto.fontes && (remoto.fontesAtualizado || 0) > (estado.fontesAtualizado || 0)) { estado.fontes = remoto.fontes; estado.fontesAtualizado = remoto.fontesAtualizado; }
  if (remoto.migrado) estado.migrado = true;
  ls.set('estado', estado);
}
async function carregarEstado() {
  if (estadoCarregado || !tokenValido()) return;
  const achados = await listarDrive(`name = '${ARQ_ESTADO}' and trashed = false`, 'id', 'appDataFolder');
  if (achados.length) { estadoArqId = achados[0].id; mesclar(await (await driveFetch(`${API}/files/${estadoArqId}?alt=media`)).json()); }
  if (!estado.migrado) { // traz o progresso da versão 1 (arquivo progresso-leitor.json, onde quer que esteja)
    try { for (const f of await listarDrive(`name = '${ARQ_ANTIGO}' and trashed = false`, 'id')) mesclar(await (await driveFetch(`${API}/files/${f.id}?alt=media`)).json()); } catch {}
    estado.migrado = true; mudou();
  }
  estadoCarregado = true;
}
function mudou() { ls.set('estado', estado); clearTimeout(salvarTimer); salvarTimer = setTimeout(salvarEstado, 2500); }
async function salvarEstado() {
  clearTimeout(salvarTimer);
  if (!tokenValido()) return;
  try {
    if (estadoArqId) { try { mesclar(await (await driveFetch(`${API}/files/${estadoArqId}?alt=media`)).json()); } catch {} }
    const corpo = JSON.stringify(estado);
    if (estadoArqId) {
      await driveFetch(`https://www.googleapis.com/upload/drive/v3/files/${estadoArqId}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: corpo });
    } else {
      const fr = 'xx' + Math.random().toString(36).slice(2);
      const meta = JSON.stringify({ name: ARQ_ESTADO, parents: ['appDataFolder'], mimeType: 'application/json' });
      const body = `--${fr}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${fr}\r\nContent-Type: application/json\r\n\r\n${corpo}\r\n--${fr}--`;
      estadoArqId = (await (await driveFetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + fr }, body })).json()).id;
    }
  } catch (e) { console.warn('estado não salvo no Drive', e); }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') salvarEstado(); });

// ---------- progresso, categoria, favorito, marcadores ----------
function registrarLeitura(t, cap, dados) {
  const p = est(t.id);
  Object.assign(p, { nome: t.nome, capitulo: cap.id, capNome: cap.rotulo, pagina: null, total: null, pos: null, pct: null, tempo: null }, dados, { leitura: Date.now(), atualizado: Date.now() });
  const fim = dados.total ? dados.pagina >= dados.total - 1 : (dados.pct != null && dados.pct >= 0.985);
  if (fim && !p.lidos.includes(cap.id)) p.lidos.push(cap.id);
  mudou();
}
function marcarLido(t, cap) { const p = est(t.id); if (!p.lidos.includes(cap.id)) { p.lidos.push(cap.id); p.atualizado = Date.now(); mudou(); } }
function definirCategoria(t, c) { const p = est(t.id); p.nome = t.nome; p.categoria = c; p.atualizado = Date.now(); mudou(); }
function alternarFavorito(t) { const p = est(t.id); p.nome = t.nome; p.favorito = !p.favorito; p.atualizado = Date.now(); mudou(); return p.favorito; }
// "terminado" é marcado à mão pelo usuário (não automático ao ler o último capítulo)
function alternarTerminado(t) { const p = est(t.id); p.nome = t.nome; p.terminado = !p.terminado; p.terminadoEm = p.terminado ? Date.now() : null; p.atualizado = Date.now(); mudou(); return p.terminado; }
function adicionarMarcador(t, cap, m) { const p = est(t.id); p.marcadores = p.marcadores || []; p.marcadores.push({ cap: cap.id, capNome: cap.rotulo, ...m, criado: Date.now() }); p.nome = t.nome; p.atualizado = Date.now(); mudou(); }
function removerMarcador(t, criterio) { const p = est(t.id); p.marcadores = (p.marcadores || []).filter(m => !criterio(m)); p.atualizado = Date.now(); mudou(); }
function textoProgresso(p) {
  if (!p || !p.capNome) return null;
  const pos = p.total ? `pág. ${(p.pagina || 0) + 1} de ${p.total}` : p.tempo != null ? fmtTempo(p.tempo) : p.pct != null ? `${Math.round(p.pct * 100)}%` : '';
  if (p.capNome === p.nome) return pos || null;
  return pos ? `${p.capNome} · ${pos}` : p.capNome;
}
const fracaoProgresso = p => !p ? null : p.total ? (p.pagina + 1) / p.total : p.pct;
