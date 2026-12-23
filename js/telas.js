'use strict';
// ===================== telas: biblioteca, obra, configurações e rotas =====================
const conteudo = $('#conteudo');
const ROTULO_FILTRO = { manga: 'Mangás', novel: 'Novels', livro: 'Livros', video: 'Vídeos', audio: 'Áudios' };
const ROTULO_TIPO = { pdf: 'PDF', epub: 'EPUB', zip: 'CBZ', rar: 'CBR', texto: 'TXT', video: 'Vídeo', audio: 'Áudio', imgs: 'Imagens' };
const PALAVRA_CAPS = { manga: 'capítulos', novel: 'capítulos', video: 'episódios', audio: 'faixas' };
const ICONE_LAPIS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>';
const origemDe = t => (t.fonte.tipo === 'drive' ? '☁️ ' : '💻 ') + nomeFonte(t.fonte);
const ICONE_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const ICONE_X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6L6 18"/></svg>';
let rotaGen = 0, falhasEscaneamento = [], buscaTexto = '';

function topo(titulo, voltar) { $('#titulo').textContent = titulo; document.title = titulo; $('#voltar').hidden = !voltar; $('#btnAtualizar').hidden = !listaFontes().length; }
function carregando(msg) { conteudo.replaceChildren(el('div', { class: 'centro' }, el('div', {}, el('div', { class: 'spinner', style: 'margin:0 auto 12px' }), el('div', { class: 'muted' }, msg || 'Carregando…')))); }
async function entrarGoogle(botao) {
  if (botao) botao.disabled = true;
  try {
    await pedirToken(false);
    estadoCarregado = false; escaneado = false;
    await carregarEstado();
    rotear();
  } catch (e) { if (botao) botao.disabled = false; aviso('Não foi possível entrar: ' + e.message); }
}
function telaLogin(msg) {
  topo('Biblioteca');
  conteudo.replaceChildren(el('div', { class: 'centro' }, el('div', {},
    el('div', { style: 'font-size:3rem' }, '📚'),
    el('h2', {}, 'Sua biblioteca'),
    el('p', { class: 'muted' }, msg || 'Leia mangás, novels e livros e veja vídeos e áudios das suas pastas do Google Drive ou deste aparelho.'),
    el('div', { class: 'acoes', style: 'justify-content:center' },
      el('button', { class: 'btn', onclick: e => entrarGoogle(e.currentTarget) }, 'Entrar com Google'),
      el('button', { class: 'btn sec', onclick: async () => { if (await adicionarFonteLocal()) { escaneado = false; rotear(); } } }, 'Usar pasta deste aparelho')))));
}
function telaSemFontes() {
  topo('Biblioteca');
  conteudo.replaceChildren(el('div', { class: 'centro' }, el('div', {},
    el('div', { style: 'font-size:3rem' }, '📁'),
    el('h2', {}, 'Escolha onde estão seus arquivos'),
    el('p', { class: 'muted' }, 'Pode ser uma pasta do Google Drive (por exemplo “Leitura”, com subpastas Mangás, Novel e Livro) ou uma pasta deste aparelho. Dá para usar várias.'),
    el('div', { class: 'acoes', style: 'justify-content:center' },
      el('button', { class: 'btn', onclick: () => adicionarFonteDrive().then(ok => { if (ok) { escaneado = false; rotear(); } }, e => aviso(e.message)) }, 'Pasta do Google Drive'),
      el('button', { class: 'btn sec', onclick: () => adicionarFonteLocal().then(ok => { if (ok) { escaneado = false; rotear(); } }) }, 'Pasta deste aparelho')))));
}
function telaErro(e) {
  if (e && e.login) return telaLogin('Sua sessão do Google expirou. Entre de novo para continuar.');
  conteudo.replaceChildren(el('div', { class: 'erro' }, String(e && e.message || e)), el('button', { class: 'btn sec', onclick: () => rotear(true) }, 'Tentar de novo'));
}
const capasUrl = new Map();
function observarCapas(raiz) {
  const io = new IntersectionObserver(ents => ents.forEach(async en => {
    if (!en.isIntersecting) return;
    io.unobserve(en.target);
    const id = en.target.dataset.id, t = titulos.get(id);
    if (!t) return;
    let u = capasUrl.get(id);
    if (!u) { const b = await capaDe(t); if (!b) return; u = URL.createObjectURL(b); capasUrl.set(id, u); }
    en.target.replaceChildren(el('img', { src: u, alt: '' }));
  }), { rootMargin: '300px' });
  raiz.querySelectorAll('.capa[data-id]').forEach(c => io.observe(c));
}
const posicaoSalva = p => !p ? '' : p.total ? p.pagina : p.tempo != null ? Math.floor(p.tempo) : (p.pos ?? '');

// ---------- biblioteca ----------
async function telaBiblioteca(forcar, g) {
  topo('Biblioteca');
  const fontes = listaFontes();
  if (!fontes.length) return tokenValido() ? telaSemFontes() : telaLogin();
  if (forcar || !escaneado) { carregando('Lendo suas pastas…'); falhasEscaneamento = await escanear(forcar); }
  if (g !== rotaGen) return;
  const lista = ordenar([...titulos.values()]);
  // obras com o mesmo nome em fontes diferentes mostram de onde vêm
  const contagem = new Map();
  for (const t of lista) contagem.set(semAcento(t.nome), (contagem.get(semAcento(t.nome)) || 0) + 1);
  const origemSe = t => contagem.get(semAcento(t.nome)) > 1 ? origemDe(t) : null;
  const cats = new Map(lista.map(t => [t.id, categoriaDe(t)]));
  const frag = document.createDocumentFragment();

  const driveSemLogin = estado.fontes.length && !tokenValido();
  if (driveSemLogin) {
    const msgFaixa = lista.length
      ? 'Sessão do Google expirada — toque em qualquer obra ou em Reconectar.'
      : `Entre com o Google para ver ${estado.fontes.length === 1 ? 'a pasta' : 'as ' + estado.fontes.length + ' pastas'} do Drive.`;
    frag.append(el('div', { class: 'faixa' }, el('span', {}, msgFaixa), el('button', { class: 'btn', onclick: e => entrarGoogle(e.currentTarget) }, lista.length ? 'Reconectar' : 'Entrar')));
  }
  for (const x of fontesLocais.filter(y => !y.permitido)) {
    frag.append(el('div', { class: 'faixa' }, el('span', {}, `Permitir de novo o acesso à pasta “${nomeFonte(x.fonte)}”.`), el('button', { class: 'btn', onclick: async () => { if (await permitirLocal(x)) { escaneado = false; rotear(); } } }, 'Permitir')));
  }
  for (const f of falhasEscaneamento) if (!f.erro.login) frag.append(el('div', { class: 'erro' }, `${f.fonte.nome}: ${f.erro.message}`));

  const quando = p => p.leitura || p.atualizado || 0;
  const recente = lista.map(t => [t, estado.titulos[t.id]]).filter(([, p]) => p && p.capitulo && !p.terminado).sort((a, b) => quando(b[1]) - quando(a[1]))[0];
  if (recente) {
    const [t, p] = recente;
    frag.append(el('button', { class: 'continuar', onclick: async () => {
      if (t.fonte.tipo === 'drive' && !tokenValido()) {
        if (!(await garantirTokenNoClique(t.fonte))) return;
        carregarEstado().catch(() => {});
      }
      abrir(t.id, p.capitulo, posicaoSalva(p));
    } },
      el('div', { class: 'capa', 'data-id': t.id }, ICONE_CAT[cats.get(t.id)]),
      el('div', { style: 'min-width:0' }, el('div', { class: 'muted', style: 'font-size:.8rem' }, 'Continuar'), el('div', { style: 'font-weight:600' }, t.nome), origemSe(t) ? el('div', { class: 'muted', style: 'font-size:.8rem' }, origemSe(t)) : null, el('div', { class: 'muted', style: 'font-size:.85rem' }, textoProgresso(p)))));
  }

  const busca = el('input', { type: 'search', placeholder: 'Pesquisar pelo nome', value: buscaTexto, 'aria-label': 'Pesquisar pelo nome', enterkeyhint: 'search' });
  frag.append(el('div', { class: 'busca' }, el('span', { html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>' }), busca));
  const presentes = Object.keys(ROTULO_FILTRO).filter(c => [...cats.values()].includes(c));
  if (!['todos', 'favoritos', 'terminados'].includes(pref.filtro) && !presentes.includes(pref.filtro)) pref.filtro = 'todos';
  const filtros = [['todos', 'Todos'], ...presentes.map(c => [c, ROTULO_FILTRO[c]]), ['favoritos', '★ Favoritos'], ['terminados', '✓ Terminados']];
  const chips = el('div', { class: 'chips', role: 'toolbar', 'aria-label': 'Filtrar' }, ...filtros.map(([v, rot]) => el('button', { class: 'chip', 'data-v': v, 'aria-pressed': String(pref.filtro === v) }, rot)));
  frag.append(chips);

  const grade = el('div', { class: 'grade' });
  const vazio = el('div', { class: 'centro', hidden: true }, el('p', { class: 'muted' }, ''));
  const cards = lista.map(t => {
    const p = estado.titulos[t.id], cat = cats.get(t.id), fr = fracaoProgresso(p);
    const fav = el('button', { class: 'fav-btn', 'aria-label': 'Favorito', 'aria-pressed': String(!!(p && p.favorito)), html: p && p.favorito ? ICONE_ESTRELA : ICONE_ESTRELA_VAZIA,
      onclick: e => { e.stopPropagation(); const f = alternarFavorito(t); e.currentTarget.setAttribute('aria-pressed', String(f)); e.currentTarget.innerHTML = f ? ICONE_ESTRELA : ICONE_ESTRELA_VAZIA; aviso(f ? 'Adicionado aos favoritos' : 'Removido dos favoritos'); if (pref.filtro === 'favoritos') aplicar(); } });
    const ir = async () => {
      if (t.fonte.tipo === 'drive' && !tokenValido()) {
        if (!(await garantirTokenNoClique(t.fonte))) return;
        carregarEstado().catch(() => {});
      }
      location.hash = '#/t/' + enc(t.id);
    };
    const card = el('div', { class: 'card', role: 'link', tabindex: '0', onclick: ir, onkeydown: e => { if (e.key === 'Enter') ir(); } },
      el('div', { class: 'capa', 'data-id': t.id }, el('span', { class: 'muted' }, ICONE_CAT[cat])),
      el('span', { class: 'cat' }, CATEGORIAS[cat]),
      fav,
      fr != null && !(p && p.terminado) ? el('div', { class: 'barra' }, el('i', { style: `width:${Math.min(100, fr * 100)}%` })) : null,
      el('div', { class: 'info' }, el('div', { class: 'nome' }, t.nome), origemSe(t) ? el('div', { class: 'origem' }, origemSe(t)) : null, p && p.terminado ? el('div', { class: 'sub fim' }, '✓ Terminado') : el('div', { class: 'sub' }, textoProgresso(p) || 'Não iniciado')));
    card._t = t;
    return card;
  });
  grade.append(...cards);
  frag.append(grade, vazio);

  function aplicar() {
    const q = semAcento(buscaTexto.trim());
    let n = 0;
    for (const c of cards) {
      const t = c._t, p = estado.titulos[t.id] || {};
      const okBusca = !q || semAcento(t.nome).includes(q);
      const okFiltro = pref.filtro === 'todos' || (pref.filtro === 'favoritos' ? !!p.favorito : pref.filtro === 'terminados' ? !!p.terminado : cats.get(t.id) === pref.filtro);
      c.hidden = !(okBusca && okFiltro); if (!c.hidden) n++;
    }
    vazio.hidden = n > 0;
    vazio.firstChild.textContent = !lista.length
      ? (driveSemLogin ? 'Entre com o Google para ver as obras do Drive.' : 'Nenhuma obra encontrada nas pastas. Crie uma pasta por obra (com capítulos em subpastas, ou arquivos .cbz, .cbr, .pdf, .epub, .txt, vídeos ou áudios). Pastas chamadas “Mangás”, “Novel” ou “Livro” separam as categorias.')
      : pref.filtro === 'favoritos' && !q ? 'Nenhum favorito ainda. Toque na ☆ de uma obra para favoritar.'
      : pref.filtro === 'terminados' && !q ? 'Nada terminado ainda. Na página da obra, toque em “Marcar terminado” quando acabar.' : 'Nada encontrado.';
    chips.querySelectorAll('.chip').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === pref.filtro)));
  }
  busca.addEventListener('input', () => { buscaTexto = busca.value; aplicar(); });
  chips.addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) { pref.filtro = b.dataset.v; salvarPref(); aplicar(); } });
  aplicar();
  conteudo.replaceChildren(frag);
  observarCapas(conteudo);
}

// ---------- obra ----------
function textoPosCap(p) { return p.total ? `pág. ${(p.pagina || 0) + 1}` : p.tempo != null ? fmtTempo(p.tempo) : p.pct != null ? `${Math.round(p.pct * 100)}%` : 'em andamento'; }
async function telaTitulo(id, g) {
  carregando();
  const t = await obterTitulo(id);
  const caps = await capitulos(t);
  if (g !== rotaGen) return;
  topo(t.nome, true);
  const p = estado.titulos[id] || { lidos: [], marcadores: [] };
  const lidos = new Set(p.lidos || []);
  const atualIdx = caps.findIndex(c => c.id === p.capitulo);
  const proximo = atualIdx >= 0 ? (lidos.has(p.capitulo) && caps[atualIdx + 1] ? caps[atualIdx + 1] : caps[atualIdx]) : caps[0];
  const posDe = c => c.id === p.capitulo && !lidos.has(c.id) ? posicaoSalva(p) : '';
  const cat = categoriaDe(t);
  const umArquivo = !t.no.pasta || (caps.length === 1 && caps[0].tipo === 'imgs');

  const segCat = el('span', { class: 'seg', role: 'group', 'aria-label': 'Categoria' }, ...Object.entries(CATEGORIAS).map(([v, rot]) => el('button', { 'data-v': v, 'aria-pressed': String(cat === v) }, rot)));
  segCat.addEventListener('click', e => { const v = e.target.dataset.v; if (!v) return; definirCategoria(t, v); segCat.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v))); aviso(`Categoria: ${CATEGORIAS[v]}`); });
  const fav = el('button', { class: 'btn-fav', 'aria-pressed': String(!!p.favorito), html: (p.favorito ? ICONE_ESTRELA : ICONE_ESTRELA_VAZIA) + '<span>Favorito</span>' });
  fav.onclick = () => { const f = alternarFavorito(t); fav.setAttribute('aria-pressed', String(f)); fav.innerHTML = (f ? ICONE_ESTRELA : ICONE_ESTRELA_VAZIA) + '<span>Favorito</span>'; };
  const rotuloFim = () => '<span>' + (p.terminado ? 'Terminado' : 'Marcar terminado') + '</span>';
  const fimBtn = el('button', { class: 'btn-fav ok', 'aria-pressed': String(!!p.terminado), html: ICONE_CHECK + rotuloFim() });
  fimBtn.onclick = () => { const f = alternarTerminado(t); p.terminado = f; fimBtn.setAttribute('aria-pressed', String(f)); fimBtn.innerHTML = ICONE_CHECK + rotuloFim(); aviso(f ? '✓ Marcado como terminado' : 'Desmarcado'); };
  const verbo = cat === 'video' ? 'Assistir' : cat === 'audio' ? 'Ouvir' : 'Começar a ler';
  const lidosN = caps.filter(c => lidos.has(c.id)).length;
  const resumo = umArquivo ? (textoProgresso(p) || ROTULO_TIPO[caps[0] && caps[0].tipo] || 'Arquivo') : `${caps.length} ${PALAVRA_CAPS[cat] || 'volumes'} · ${lidosN} ${cat === 'video' ? 'vistos' : cat === 'audio' ? 'ouvidos' : 'lidos'}`;

  const abrirComLogin = async (capId, pos) => {
    if (t.fonte.tipo === 'drive' && !tokenValido()) {
      if (!(await garantirTokenNoClique(t.fonte))) return;
    }
    abrir(id, capId, pos);
  };
  const cab = el('div', { class: 'cab-titulo' },
    el('div', { class: 'capa', 'data-id': id }, ICONE_CAT[cat]),
    el('div', { style: 'min-width:0' },
      el('h2', {}, t.nome),
      el('div', { class: 'muted', style: 'font-size:.9rem' }, resumo),
      listaFontes().length > 1 ? el('div', { class: 'muted', style: 'font-size:.8rem' }, origemDe(t)) : null,
      el('div', { class: 'acoes' }, proximo ? el('button', { class: 'btn', onclick: () => abrirComLogin(proximo.id, posDe(proximo)) }, atualIdx >= 0 ? (p.terminado ? (cat === 'video' ? 'Ver de novo' : cat === 'audio' ? 'Ouvir de novo' : 'Ler de novo') : 'Continuar') : verbo) : null, fav, fimBtn),
      el('div', { class: 'acoes' }, segCat)));
  const partes = [cab];
  if (!caps.length) partes.push(el('p', { class: 'muted' }, 'Esta pasta não tem nada que eu saiba abrir.'));

  const ordem = c => caps.findIndex(x => x.id === c);
  const lugar = m => m.pagina ?? (parseFloat(m.pos) || 0);
  const marcadores = (p.marcadores || []).filter(m => ordem(m.cap) >= 0).sort((a, b) => ordem(a.cap) - ordem(b.cap) || lugar(a) - lugar(b) || a.criado - b.criado);
  if (marcadores.length) {
    partes.push(el('h3', { class: 'secao' }, `🔖 Marcadores (${marcadores.length})`));
    const ulm = el('ul', { class: 'lista' });
    for (const m of marcadores) {
      const onde = m.pagina != null ? `página ${m.pagina + 1}` : (m.rotulo || '');
      const li = el('li', {},
        el('button', { class: 'abrir', onclick: () => abrirComLogin(m.cap, m.pagina ?? m.pos) }, el('span', { class: 't' }, umArquivo ? onde.replace(/^p/, 'P') : `${m.capNome} · ${onde}`)),
        el('button', { class: 'icone-btn', 'aria-label': 'Remover marcador', html: ICONE_X, onclick: () => { removerMarcador(t, x => x.cap === m.cap && x.criado === m.criado); li.remove(); aviso('Marcador removido'); } }));
      ulm.append(li);
    }
    partes.push(ulm);
  }
  if (!umArquivo && caps.length) {
    if (!caps[0].grupo) partes.push(el('h3', { class: 'secao' }, cat === 'manga' ? 'Capítulos' : cat === 'video' ? 'Episódios' : cat === 'audio' ? 'Faixas' : 'Volumes'));
    const misto = new Set(caps.map(c => c.tipo)).size > 1;
    let ul = el('ul', { class: 'lista' }), grupo;
    for (const c of caps) {
      if (c.grupo !== grupo && c.grupo) {
        if (ul.children.length) partes.push(ul);
        partes.push(el('h3', { class: 'secao' }, c.grupo));
        ul = el('ul', { class: 'lista' });
      }
      grupo = c.grupo;
      const marca = misto && c.tipo !== 'pasta' ?el('span', { class: 'marca' }, ROTULO_TIPO[c.tipo]) : null;
      ul.append(el('li', { class: (lidos.has(c.id) ? 'lido ' : '') + (c.id === p.capitulo ? 'atual' : '') },
        el('button', { class: 'abrir', onclick: () => abrirComLogin(c.id, posDe(c)) },
          el('span', { class: 't' }, c.curto || c.rotulo), marca,
          c.id === p.capitulo ? el('span', { class: 'marca' }, textoPosCap(p)) : lidos.has(c.id) ? el('span', { class: 'marca' }, '✓') : null)));
    }
    partes.push(ul);
  }
  conteudo.replaceChildren(...partes);
  observarCapas(conteudo);
  const atualEl = conteudo.querySelector('.lista .atual');
  if (atualEl) atualEl.scrollIntoView({ block: 'center' });
}

// ---------- configurações e fontes ----------
let fontesMudaram = false;
function marcarSeg(id, v) { document.querySelectorAll(`#${id} button`).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v))); }
function desenharFontes() {
  const ul = $('#cfgFontes');
  const SIT = { login: 'entre no Google', permissao: 'sem permissão', temp: 'só nesta sessão' };
  const itens = listaFontes().map(x => el('li', {},
    el('div', { class: 'abrir' }, el('span', {}, x.fonte.tipo === 'drive' ? '☁️' : '💻'), el('span', { class: 't' }, nomeFonte(x.fonte), x.fonte.apelido ? el('span', { class: 'muted', style: 'font-size:.8rem' }, ` · pasta ${x.fonte.nome}`) : null), SIT[x.situacao] ? el('span', { class: 'marca' }, SIT[x.situacao]) : null),
    x.situacao === 'permissao' ? el('button', { class: 'btn sec', style: 'padding:6px 12px', onclick: async () => { if (await permitirLocal(x.item)) { fontesMudaram = true; desenharFontes(); } } }, 'Permitir') : null,
    el('button', { class: 'icone-btn', 'aria-label': 'Dar um apelido a ' + nomeFonte(x.fonte), html: ICONE_LAPIS, onclick: async () => { const novo = prompt('Apelido desta fonte (deixe vazio para usar o nome da pasta):', x.fonte.apelido || ''); if (novo == null) return; await renomearFonte(x.fonte, novo); fontesMudaram = true; desenharFontes(); } }),
    el('button', { class: 'icone-btn', 'aria-label': 'Remover ' + nomeFonte(x.fonte), html: ICONE_X, onclick: async () => { if (!confirm(`Tirar “${nomeFonte(x.fonte)}” da biblioteca? Os arquivos não são apagados.`)) return; await removerFonte(x.fonte); fontesMudaram = true; desenharFontes(); } })));
  ul.replaceChildren(...(itens.length ? itens : [el('li', {}, el('div', { class: 'abrir muted' }, 'Nenhuma pasta ainda.'))]));
}
$('#btnConfig').onclick = () => {
  marcarSeg('segModo', pref.modo); marcarSeg('segDir', pref.dir); marcarSeg('segTema', pref.tema); marcarSeg('segEpub', pref.epubFluxo);
  $('#cfgSair').hidden = !tokenValido();
  const nota = $('#cfgLocalAviso');
  nota.hidden = false;
  nota.textContent = window.showDirectoryPicker
    ? 'Uma pasta deste aparelho só aparece neste navegador. Para ler no celular, use pastas do Google Drive.'
    : 'Neste navegador a pasta do aparelho vale só até fechar a página. No Chrome ou Edge do computador ela fica guardada.';
  fontesMudaram = false;
  desenharFontes();
  $('#dlgConfig').showModal();
};
$('#cfgAddDrive').onclick = async () => { try { if (await adicionarFonteDrive()) { fontesMudaram = true; desenharFontes(); } } catch (e) { aviso(e.message); } };
$('#cfgAddLocal').onclick = async () => { if (await adicionarFonteLocal()) { fontesMudaram = true; desenharFontes(); } };
$('#segModo').onclick = e => { const v = e.target.dataset.v; if (v) { pref.modo = v; salvarPref(); marcarSeg('segModo', v); } };
$('#segDir').onclick = e => { const v = e.target.dataset.v; if (v) { pref.dir = v; salvarPref(); marcarSeg('segDir', v); } };
$('#segEpub').onclick = e => { const v = e.target.dataset.v; if (v) { pref.epubFluxo = v; salvarPref(); marcarSeg('segEpub', v); } };
$('#segTema').onclick = e => { const v = e.target.dataset.v; if (v) { pref.tema = v; salvarPref(); aplicarTema(); marcarSeg('segTema', v); } };
$('#dlgConfig').addEventListener('close', () => { if (fontesMudaram) { fontesMudaram = false; escaneado = false; rotear(); } });
$('#cfgOk').onclick = () => $('#dlgConfig').close();
$('#cfgSair').onclick = () => {
  salvarEstado();
  try { if (token) google.accounts.oauth2.revoke(token.valor); } catch {}
  token = null; ls.del('token'); ls.del('login_email');
  estadoCarregado = false; fontesMudaram = true;
  $('#dlgConfig').close();
  rotear();
};
$('#voltar').onclick = () => { location.hash = '#/'; };
$('#btnAtualizar').onclick = async () => {
  if (estado.fontes.length && !tokenValido()) {
    if (!(await garantirTokenNoClique())) return;
    await carregarEstado().catch(() => {});
  }
  capasMem.clear();
  rotear(true);
};

// ---------- rotas ----------
let iniciado = false;
async function iniciar() {
  await carregarFontesLocais();
  if (tokenValido()) {
    if (!ls.get('login_email')) salvarEmailUsuario();
    try { await carregarEstado(); } catch (e) { if (!e.login) console.warn(e); }
  }
  iniciado = true;
}
async function rotear(forcar) {
  const g = ++rotaGen;
  const partes = location.hash.replace(/^#\/?/, '').split('/').map(s => { try { return decodeURIComponent(s); } catch { return s; } });
  if (partes[0] !== 'l' && leitor.classList.contains('aberto')) fecharLeitor();
  try {
    if (!iniciado) { carregando('Abrindo sua biblioteca…'); await iniciar(); }
    if (forcar && partes[0] !== '') { falhasEscaneamento = await escanear(true); }
    if (partes[0] === 't' && partes[1]) return await telaTitulo(partes[1], g);
    if (partes[0] === 'l' && partes[1]) return await telaLeitor(partes[1], partes[2], partes[3]);
    return await telaBiblioteca(forcar, g);
  } catch (e) { if (g === rotaGen) { if (leitor.classList.contains('aberto')) erroLeitor(e); else telaErro(e); } }
}
window.addEventListener('hashchange', () => rotear());
window.addEventListener('load', () => rotear());
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => notificarServiceWorkerToken()).catch(e => console.warn('service worker', e));
}
