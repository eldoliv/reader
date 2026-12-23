'use strict';
// ===================== leitor: imagens (rolagem/página), EPUB, texto, vídeo e áudio =====================
const ICONE_ESTRELA = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z"/></svg>';
const ICONE_ESTRELA_VAZIA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z"/></svg>';
const L = { t: null, caps: [], idx: 0, tipo: null, gen: 0, pgs: null, pag: 0, cache: [], urls: [], io: null, ioVis: null, livro: null, rend: null, rtl: false, epubFim: false, midiaEl: null };
const leitor = $('#leitor'), rolagem = $('#rolagem'), paginado = $('#paginado'), pgImg = $('#pgImg');
const enc = encodeURIComponent;
const rotaLeitor = (tid, capId, pos) => `#/l/${enc(tid)}/${enc(capId)}/${enc(pos == null ? '' : pos)}`;
function abrir(tid, capId, pos) { location.hash = rotaLeitor(tid, capId, pos); }
const capAtual = () => L.caps[L.idx];
const tipoLeitor = c => ({ epub: 'epub', texto: 'texto', video: 'midia', audio: 'midia' }[c.tipo] || 'imagens');

async function telaLeitor(tid, capId, pos) {
  L.t = await obterTitulo(tid);
  L.caps = await capitulos(L.t);
  L.idx = Math.max(0, L.caps.findIndex(c => c.id === capId));
  leitor.classList.add('aberto'); document.body.style.overflow = 'hidden';
  await carregarCapitulo(pos);
}
function limparCapitulo() {
  L.gen++;
  if (L.io) L.io.disconnect(); if (L.ioVis) L.ioVis.disconnect();
  if (L.pgs) { try { L.pgs.fechar(); } catch {} L.pgs = null; }
  if (L.livro) { try { L.livro.destroy(); } catch {} L.livro = L.rend = null; }
  if (L.midiaEl) { L.midiaEl.pause(); L.midiaEl.removeAttribute('src'); L.midiaEl.load(); L.midiaEl = null; }
  while (L.urls.length) URL.revokeObjectURL(L.urls.pop());
  L.cache = []; L.epubFim = false; L.pos = null;
  leitor.querySelectorAll('.zona').forEach(z => z.remove());
  $('#epub').replaceChildren(); $('#texto').replaceChildren(); $('#midia').replaceChildren();
}
function mostrarArea(area) {
  for (const [id, a] of [['#rolagem', 'rolagem'], ['#paginado', 'paginado'], ['#epub', 'epub'], ['#texto', 'texto'], ['#midia', 'midia']]) $(id).hidden = a !== area;
}
function configurarBarras() {
  const imagens = L.tipo === 'imagens', midia = L.tipo === 'midia';
  $('#lModo').hidden = !imagens;
  $('#lFonte').hidden = !(L.tipo === 'epub' || L.tipo === 'texto');
  $('#lSlider').hidden = $('#lContador').hidden = midia;
  $('#lSlider').min = imagens ? 1 : 0; $('#lSlider').max = imagens ? L.pgs.total : 1000;
  $('#lAnt').disabled = L.idx === 0; $('#lProx').disabled = L.idx >= L.caps.length - 1;
  $('#lAnt').hidden = $('#lProx').hidden = L.caps.length < 2;
  $('#lMarcar').setAttribute('aria-pressed', 'false');
  if (midia) leitor.classList.remove('oculto');
  const escuro = temaEscuro();
  leitor.style.setProperty('--leitura-bg', escuro ? '#121214' : '#fbfaf7');
  leitor.style.setProperty('--leitura-fg', escuro ? '#dcdce2' : '#1b1b1f');
  atualizarModoBtn();
}
async function carregarCapitulo(pos) {
  limparCapitulo();
  const g = L.gen, cap = capAtual();
  L.tipo = tipoLeitor(cap);
  $('#lTitulo').textContent = L.t.no.pasta && cap.rotulo !== L.t.nome ? `${L.t.nome} · ${cap.rotulo}` : L.t.nome;
  mostrarArea('rolagem');
  rolagem.replaceChildren(el('div', { class: 'centro' }, el('div', { class: 'spinner' })));
  try {
    if (L.tipo === 'imagens') {
      const pgs = await paginas(cap);
      if (g !== L.gen) return pgs.fechar();
      L.pgs = pgs;
      if (!pgs.total) throw new Error('Não encontrei páginas aqui.');
      configurarBarras();
      L.pag = Math.min(Math.max(0, parseInt(pos, 10) || 0), pgs.total - 1);
      if (pref.modo === 'rolagem') montarRolagem(); else mostrarPagina(L.pag);
    } else if (L.tipo === 'epub') await abrirEpub(cap, pos, g);
    else if (L.tipo === 'texto') await abrirTexto(cap, pos, g);
    else await abrirMidia(cap, pos, g);
  } catch (e) { if (g === L.gen) erroLeitor(e); }
}
function erroLeitor(e) {
  if (e && e.login) {
    mostrarArea('rolagem');
    const repetir = L.tipo === 'imagens' ? L.pag : L.pos;
    rolagem.replaceChildren(el('div', { class: 'fim-cap' },
      el('p', {}, 'Sua sessão do Google expirou.'),
      el('button', { class: 'btn', onclick: async () => {
        if (await garantirTokenNoClique(L.t && L.t.fonte)) carregarCapitulo(repetir);
      } }, 'Reconectar e continuar')));
    return;
  }
  if (e && e.abrirComoTitulo) { const no = e.abrirComoTitulo; criarTitulo(no, categoriaDe(L.t)); fecharLeitor(); return location.replace('#/t/' + enc(no.id)); }
  mostrarArea('rolagem');
  const repetir = L.tipo === 'imagens' ? L.pag : L.pos;
  rolagem.replaceChildren(el('div', { class: 'fim-cap' }, el('p', {}, String(e && e.message || e)), el('button', { class: 'btn', onclick: async () => {
    if (L.t && L.t.fonte.tipo === 'drive' && !tokenValido()) {
      if (!(await garantirTokenNoClique(L.t.fonte))) return;
    }
    carregarCapitulo(repetir);
  } }, 'Tentar de novo')));
}
function fimDeCapitulo() {
  const prox = L.caps[L.idx + 1];
  return el('div', { class: 'fim-cap' },
    el('div', { class: 'muted' }, L.caps.length > 1 ? `Fim de ${capAtual().rotulo}` : 'Fim'),
    prox ? el('button', { class: 'btn', onclick: () => irCapitulo(1) }, `Próximo: ${prox.rotulo}`) : L.caps.length > 1 ? el('p', {}, 'Você chegou ao último disponível.') : null,
    // no fim do último: atalho para marcar a obra como terminada (só se o usuário tocar)
    !prox && !(estado.titulos[L.t.id] || {}).terminado ? el('div', {}, el('button', { class: 'btn sec', onclick: e => { alternarTerminado(L.t); e.currentTarget.replaceWith(el('p', {}, '✓ Marcado como terminado')); } }, '✓ Marcar como terminado')) : null);
}
async function irCapitulo(delta) {
  const n = L.idx + delta;
  if (n < 0 || n >= L.caps.length) return;
  if (L.t && L.t.fonte.tipo === 'drive' && !tokenValido()) {
    if (!(await garantirTokenNoClique(L.t.fonte))) return;
  }
  L.idx = n; leitor.classList.remove('oculto');
  history.replaceState(null, '', rotaLeitor(L.t.id, capAtual().id, ''));
  carregarCapitulo(0);
}
function fecharLeitor() {
  limparCapitulo();
  leitor.classList.remove('aberto', 'oculto'); document.body.style.overflow = '';
  salvarEstado();
}

// ---------- imagens ----------
function urlPagina(i) {
  if (!L.cache[i]) {
    const g = L.gen;
    L.cache[i] = L.pgs.obter(i).then(b => {
      const u = URL.createObjectURL(b);
      if (g === L.gen) L.urls.push(u); else URL.revokeObjectURL(u);
      return u;
    });
    L.cache[i].catch(() => { if (g === L.gen) delete L.cache[i]; });
  }
  return L.cache[i];
}
function montarRolagem() {
  mostrarArea('rolagem');
  if (L.io) L.io.disconnect(); if (L.ioVis) L.ioVis.disconnect();
  const imgs = Array.from({ length: L.pgs.total }, (_, i) => el('img', { 'data-i': i, alt: `Página ${i + 1}`, decoding: 'async' }));
  rolagem.replaceChildren(...imgs, fimDeCapitulo());
  const carregar = i => {
    const im = imgs[i]; if (!im || im.dataset.req) return;
    im.dataset.req = 1;
    urlPagina(i).then(u => { im.onload = () => { im.dataset.ok = 1; }; im.src = u; }).catch(e => { delete im.dataset.req; if (e.login) erroLeitor(e); });
  };
  L.io = new IntersectionObserver(ents => ents.forEach(en => { if (en.isIntersecting) { const i = +en.target.dataset.i; for (let k = i; k < i + 3; k++) carregar(k); } }), { root: rolagem, rootMargin: '150% 0px' });
  imgs.forEach(im => L.io.observe(im));
  L.ioVis = new IntersectionObserver(ents => ents.forEach(en => { if (en.isIntersecting) definirPagina(+en.target.dataset.i, false); }), { root: rolagem, rootMargin: '-50% 0px -50% 0px' });
  imgs.forEach(im => L.ioVis.observe(im));
  const alvo = L.pag;
  carregar(alvo);
  requestAnimationFrame(() => { if (alvo > 0) { for (let k = 0; k <= alvo; k++) carregar(k); setTimeout(() => imgs[alvo] && imgs[alvo].scrollIntoView(), 500); } else rolagem.scrollTop = 0; });
  definirPagina(alvo, false);
}
function mostrarPagina(i) {
  if (i >= L.pgs.total) {
    mostrarArea('rolagem'); rolagem.replaceChildren(fimDeCapitulo());
    registrarLeitura(L.t, capAtual(), { pagina: L.pgs.total - 1, total: L.pgs.total });
    return;
  }
  mostrarArea('paginado');
  L.pag = Math.max(0, i);
  $('#pgCarregando').hidden = false;
  urlPagina(L.pag).then(u => { if (L.pag === i) { pgImg.src = u; $('#pgCarregando').hidden = true; } }).catch(e => erroLeitor(e));
  for (let k = 1; k <= 2; k++) if (L.pag + k < L.pgs.total) urlPagina(L.pag + k).catch(() => {});
  definirPagina(L.pag, false);
}
const temMarcadorPagina = (i) => { const p = estado.titulos[L.t.id]; return !!(p && (p.marcadores || []).some(m => m.cap === capAtual().id && m.pagina === i)); };
function definirPagina(i, rolar) {
  L.pag = i;
  $('#lContador').textContent = `${i + 1} / ${L.pgs.total}`;
  $('#lSlider').value = i + 1;
  $('#lMarcar').setAttribute('aria-pressed', String(temMarcadorPagina(i)));
  history.replaceState(null, '', rotaLeitor(L.t.id, capAtual().id, i));
  registrarLeitura(L.t, capAtual(), { pagina: i, total: L.pgs.total });
  if (rolar) { const im = rolagem.querySelector(`img[data-i="${i}"]`); if (im) im.scrollIntoView(); }
}
function atualizarModoBtn() {
  $('#lModo').innerHTML = pref.modo === 'rolagem'
    ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="3" width="14" height="18" rx="2"/></svg>'
    : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v18M7 8l5-5 5 5M7 16l5 5 5-5"/></svg>';
  $('#lModo').setAttribute('aria-label', pref.modo === 'rolagem' ? 'Mudar para página a página' : 'Mudar para rolagem');
}

// ---------- EPUB (epub.js) ----------
function temaEpub(r) {
  const escuro = temaEscuro();
  r.themes.override('color', escuro ? '#dcdce2' : '#1b1b1f');
  r.themes.override('background', escuro ? '#121214' : '#fbfaf7');
  r.themes.fontSize(pref.fonte + '%');
}
async function abrirEpub(cap, pos, g) {
  await carregarScript(CDN.epubjs);
  const dados = await (await obterBlob(cap.no)).arrayBuffer();
  if (g !== L.gen) return;
  const livro = L.livro = ePub(dados);
  await livro.ready;
  if (g !== L.gen) return;
  L.rtl = (livro.package && livro.package.metadata && livro.package.metadata.direction) === 'rtl';
  mostrarArea('epub');
  configurarBarras();
  $('#lContador').textContent = '…';
  const paginadoEpub = pref.epubFluxo === 'paginated';
  const r = L.rend = livro.renderTo($('#epub'), { width: '100%', height: '100%', flow: pref.epubFluxo, spread: 'auto', minSpreadWidth: 900, allowScriptedContent: false });
  temaEpub(r);
  if (paginadoEpub) leitor.append(el('div', { class: 'zona esq' }), el('div', { class: 'zona dir' }));
  let locaisProntos = false;
  r.on('relocated', loc => {
    if (g !== L.gen) return;
    const cfi = loc.start.cfi;
    const pct = locaisProntos ? livro.locations.percentageFromCfi(cfi) : (loc.start.percentage || 0);
    L.epubFim = !!loc.atEnd;
    L.pos = cfi;
    $('#lContador').textContent = locaisProntos ? `${Math.round(pct * 100)}%` : '…';
    if (locaisProntos) $('#lSlider').value = Math.round(pct * 1000);
    history.replaceState(null, '', rotaLeitor(L.t.id, cap.id, cfi));
    registrarLeitura(L.t, cap, { pos: cfi, pct: loc.atEnd ? 1 : pct });
  });
  r.on('click', e => { if (!paginadoEpub || !e.target.closest('a')) leitor.classList.toggle('oculto'); });
  let ini = null;
  r.on('touchstart', e => { if (e.touches.length === 1) ini = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() }; });
  r.on('touchend', e => { if (ini && paginadoEpub) deslizar(e.changedTouches[0].clientX - ini.x, e.changedTouches[0].clientY - ini.y, Date.now() - ini.t); ini = null; });
  r.on('keydown', teclaLeitor);
  await r.display(pos && String(pos).startsWith('epubcfi(') ? pos : undefined);
  // percentuais exatos: gera (uma vez) e guarda o mapa de posições do livro
  const chave = 'loc:' + cap.id;
  const salvo = await idb.get('capas', chave);
  if (g !== L.gen) return;
  if (typeof salvo === 'string') livro.locations.load(salvo);
  else { await livro.locations.generate(1200); if (g !== L.gen) return; idb.set('capas', chave, livro.locations.save()); }
  locaisProntos = true;
  const atual = r.currentLocation();
  if (atual && atual.start) r.emit('relocated', atual);
}

// ---------- texto (.txt / .md) ----------
async function abrirTexto(cap, pos, g) {
  const buf = await (await obterBlob(cap.no)).arrayBuffer();
  if (g !== L.gen) return;
  let txt = new TextDecoder('utf-8').decode(buf);
  if ((txt.match(/\uFFFD/g) || []).length > 3) txt = new TextDecoder('windows-1252').decode(buf);
  const caixa = $('#texto');
  caixa.style.fontSize = pref.fonte + '%';
  caixa.replaceChildren(el('div', {}, txt), fimDeCapitulo());
  mostrarArea('texto');
  configurarBarras();
  const ratio = Math.min(1, Math.max(0, parseFloat(pos) || 0));
  requestAnimationFrame(() => { caixa.scrollTop = ratio * (caixa.scrollHeight - caixa.clientHeight); atualizarTexto(); });
  let espera = null;
  caixa.onscroll = () => { if (!espera) espera = setTimeout(() => { espera = null; if (g === L.gen) atualizarTexto(); }, 400); };
}
function atualizarTexto() {
  const caixa = $('#texto'), max = caixa.scrollHeight - caixa.clientHeight;
  const r = max > 0 ? Math.min(1, caixa.scrollTop / max) : 1;
  L.pos = r.toFixed(4);
  $('#lContador').textContent = `${Math.round(r * 100)}%`;
  $('#lSlider').value = Math.round(r * 1000);
  history.replaceState(null, '', rotaLeitor(L.t.id, capAtual().id, L.pos));
  registrarLeitura(L.t, capAtual(), { pos: L.pos, pct: r });
}

// ---------- vídeo e áudio ----------
async function abrirMidia(cap, pos, g) {
  const video = cap.tipo === 'video';
  const m = L.midiaEl = el(video ? 'video' : 'audio', { controls: true, playsinline: true, preload: 'metadata' });
  let src = urlStream(cap.no);
  if (!src) {
    if (cap.no.fonte.tipo === 'drive') aviso('Baixando o arquivo inteiro antes de tocar…');
    const b = await obterBlob(cap.no);
    if (g !== L.gen) return;
    src = URL.createObjectURL(b); L.urls.push(src);
  }
  const inicio = parseFloat(pos) || 0;
  m.addEventListener('loadedmetadata', () => { if (inicio > 0 && inicio < m.duration - 3) m.currentTime = inicio; }, { once: true });
  let ultimo = 0;
  const salvar = () => {
    if (g !== L.gen || !m.duration) return;
    L.pos = Math.floor(m.currentTime);
    history.replaceState(null, '', rotaLeitor(L.t.id, cap.id, L.pos));
    registrarLeitura(L.t, cap, { tempo: m.currentTime, pct: m.currentTime / m.duration });
  };
  m.addEventListener('timeupdate', () => { if (Date.now() - ultimo > 5000) { ultimo = Date.now(); salvar(); } });
  m.addEventListener('pause', salvar);
  m.addEventListener('ended', () => { marcarLido(L.t, cap); if (L.caps[L.idx + 1]) irCapitulo(1); });
  m.addEventListener('error', () => { if (g === L.gen && m.getAttribute('src')) erroLeitor(new Error('Não consegui tocar este arquivo. Se faz mais de uma hora que você entrou, entre de novo com o Google; alguns formatos (como .mkv) também não tocam em todos os navegadores.')); });
  const midia = $('#midia');
  if (video) midia.replaceChildren(m);
  else {
    const capa = el('div', { class: 'capa', style: 'width:180px;margin:0 auto;border-radius:12px' }, ICONE_CAT.audio);
    capaDe(L.t).then(b => { if (b && g === L.gen) { const u = URL.createObjectURL(b); L.urls.push(u); capa.replaceChildren(el('img', { src: u, alt: '' })); } });
    midia.replaceChildren(el('div', { class: 'audio' }, capa, el('h3', {}, cap.rotulo), m));
  }
  mostrarArea('midia');
  configurarBarras();
  m.src = src;
  m.play().catch(() => {});
}

// ---------- controles ----------
function passo(d) {
  if (L.tipo === 'imagens') {
    if (pref.modo === 'rolagem') return;
    const novo = L.pag + d;
    if (novo < 0) return L.idx > 0 && irCapitulo(-1);
    mostrarPagina(novo);
  } else if (L.tipo === 'epub' && L.rend) {
    if (d > 0 && L.epubFim && L.caps[L.idx + 1]) return irCapitulo(1);
    if (d > 0) L.rend.next(); else L.rend.prev();
  }
}
function passoLado(lado) {
  const rtl = L.tipo === 'imagens' ? pref.dir === 'rtl' : L.rtl;
  passo((rtl ? lado === 'esq' : lado === 'dir') ? 1 : -1);
}
function deslizar(dx, dy, dt) {
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5 && dt < 600) { passoLado(dx > 0 ? 'esq' : 'dir'); return true; }
  return false;
}
function teclaLeitor(e) {
  if (!leitor.classList.contains('aberto')) return;
  if (e.key === 'Escape') return $('#lFechar').click();
  if (L.tipo === 'midia' || L.tipo === 'texto' || (L.tipo === 'imagens' && pref.modo !== 'pagina')) return;
  if (e.key === 'ArrowLeft') passoLado('esq'); else if (e.key === 'ArrowRight') passoLado('dir');
}
document.addEventListener('keydown', teclaLeitor);
let toque = null;
leitor.addEventListener('touchstart', e => { toque = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null; }, { passive: true });
leitor.addEventListener('touchend', e => {
  const paginavel = (L.tipo === 'imagens' && pref.modo === 'pagina') || (L.tipo === 'epub' && e.target.closest('.zona'));
  if (!toque || !paginavel || e.target.closest('.barras, .fim-cap')) return;
  if (deslizar(e.changedTouches[0].clientX - toque.x, e.changedTouches[0].clientY - toque.y, Date.now() - toque.t)) e.preventDefault();
  toque = null;
});
leitor.addEventListener('click', e => {
  if (e.target.closest('.barras, .fim-cap, button, #midia')) return;
  const zona = e.target.closest('.zona');
  if (zona) return passoLado(zona.classList.contains('esq') ? 'esq' : 'dir');
  const x = e.clientX / innerWidth;
  if (L.tipo === 'imagens' && pref.modo === 'pagina' && (x < .3 || x > .7)) passoLado(x < .3 ? 'esq' : 'dir');
  else leitor.classList.toggle('oculto');
});
$('#lModo').onclick = () => {
  pref.modo = pref.modo === 'rolagem' ? 'pagina' : 'rolagem'; salvarPref();
  if (pref.modo === 'rolagem') montarRolagem(); else mostrarPagina(L.pag);
  atualizarModoBtn();
};
$('#lFonte').onclick = () => {
  const tamanhos = [90, 100, 110, 125, 140, 160];
  pref.fonte = tamanhos[(tamanhos.indexOf(pref.fonte) + 1) % tamanhos.length] || 110; salvarPref();
  if (L.rend) L.rend.themes.fontSize(pref.fonte + '%');
  if (L.tipo === 'texto') $('#texto').style.fontSize = pref.fonte + '%';
  aviso(`Letra ${pref.fonte}%`);
};
$('#lMarcar').onclick = () => {
  const cap = capAtual();
  if (L.tipo === 'imagens') {
    const on = !temMarcadorPagina(L.pag);
    if (on) adicionarMarcador(L.t, cap, { pagina: L.pag }); else removerMarcador(L.t, m => m.cap === cap.id && m.pagina === L.pag);
    $('#lMarcar').setAttribute('aria-pressed', String(on));
    return aviso(on ? `🔖 Página ${L.pag + 1} marcada` : 'Marcador removido');
  }
  if (L.pos == null) return;
  const rotulo = L.tipo === 'midia' ? fmtTempo(L.pos) : $('#lContador').textContent;
  adicionarMarcador(L.t, cap, { pos: L.pos, rotulo });
  aviso(`🔖 Marcado em ${rotulo}`);
};
$('#lFechar').onclick = () => { location.hash = '#/t/' + enc(L.t.id); };
$('#lAnt').onclick = () => irCapitulo(-1);
$('#lProx').onclick = () => irCapitulo(1);
$('#lSlider').oninput = e => {
  const v = Number(e.target.value);
  if (L.tipo === 'imagens') { if (pref.modo === 'rolagem') definirPagina(v - 1, true); else mostrarPagina(v - 1); }
  else if (L.tipo === 'texto') { const c = $('#texto'); c.scrollTop = v / 1000 * (c.scrollHeight - c.clientHeight); }
  else if (L.tipo === 'epub' && L.livro && L.livro.locations.length()) L.rend.display(L.livro.locations.cfiFromPercentage(v / 1000));
};
