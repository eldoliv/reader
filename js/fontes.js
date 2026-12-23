'use strict';
// ===================== fontes: Drive e pastas do aparelho, títulos, capítulos, páginas e capas =====================
// Um "nó" é um arquivo ou pasta de qualquer fonte: { fonte, nome, pasta, id, ref, tamanho, caminho }
//   Drive: id = ID do arquivo no Drive (o mesmo da versão 1, assim o progresso antigo continua valendo)
//   Pasta do aparelho: id = "l:<fonte>/<caminho>"
const nos = new Map();
const titulos = new Map();
const cacheLista = new Map();
let fontesLocais = [];  // pastas escolhidas com showDirectoryPicker (guardadas no IndexedDB): [{fonte, handle, permitido}]
const fontesTemp = [];  // pastas escolhidas pelo <input> (navegadores sem showDirectoryPicker): valem só nesta sessão
const IGNORAR = /^(\.|desktop\.ini$|thumbs\.db$|estado-leitor\.json$|progresso-leitor\.json$|__macosx$)/i;

function novoNo(fonte, nome, pasta, id, ref, tamanho, caminho) {
  const n = { fonte, nome, pasta, id, ref, tamanho: Number(tamanho) || 0, caminho };
  nos.set(id, n); return n;
}
function filhoLocal(f, pai, nome, pasta, ref, tamanho) {
  const caminho = pai.caminho ? pai.caminho + '/' + nome : nome;
  return novoNo(f, nome, pasta, `l:${f.id}/${caminho}`, ref, tamanho, caminho);
}
async function listar(no, fresco) {
  if (!fresco && cacheLista.has(no.id)) return cacheLista.get(no.id);
  const f = no.fonte; let itens = [];
  if (f.tipo === 'drive') {
    itens = (await listarDrive(`'${no.ref}' in parents and trashed = false`)).map(x => novoNo(f, x.name, x.mimeType === PASTA_MIME, x.id, x.id, x.size));
  } else if (f.tipo === 'local') {
    for await (const [nome, h] of no.ref.entries()) itens.push(filhoLocal(f, no, nome, h.kind === 'directory', h));
  } else {
    for (const x of no.ref.filhos.values()) itens.push(filhoLocal(f, no, x.nome, !!x.filhos, x.filhos ? x : x.file, x.file && x.file.size));
  }
  itens = itens.filter(n => !IGNORAR.test(n.nome));
  cacheLista.set(no.id, itens);
  return itens;
}
async function obterBlob(no) {
  if (no.fonte.tipo === 'drive') return (await driveFetch(`${API}/files/${no.ref}?alt=media&supportsAllDrives=true`)).blob();
  if (no.fonte.tipo === 'local') return no.ref.getFile();
  return no.ref;
}
// vídeo/áudio do Drive tocam por streaming pelo service worker (sw.js); sem ele, baixa o arquivo inteiro
function urlStream(no) {
  if (no.fonte.tipo !== 'drive' || !navigator.serviceWorker || !navigator.serviceWorker.controller || !tokenValido()) return null;
  return new URL(`__drive/${no.ref}?t=${encodeURIComponent(token.valor)}`, location.href).href;
}

// ---------- fontes ----------
function raizDe(x) {
  const f = x.fonte;
  if (f.tipo === 'drive') return novoNo(f, f.nome, true, f.pastaId, f.pastaId);
  return novoNo(f, f.nome, true, `l:${f.id}/`, f.tipo === 'local' ? x.handle : x.arvore, 0, '');
}
function fontesAtivas() {
  return [
    ...(tokenValido() ? estado.fontes.map(f => ({ fonte: f })) : []),
    ...fontesLocais.filter(x => x.permitido),
    ...fontesTemp,
  ];
}
function listaFontes() {
  return [
    ...estado.fontes.map(f => ({ fonte: f, situacao: tokenValido() ? 'ok' : 'login' })),
    ...fontesLocais.map(x => ({ fonte: x.fonte, situacao: x.permitido ? 'ok' : 'permissao', item: x })),
    ...fontesTemp.map(x => ({ fonte: x.fonte, situacao: 'temp' })),
  ];
}
async function carregarFontesLocais() {
  const todos = (await idb.todos('fontes')) || [];
  fontesLocais = await Promise.all(todos.map(async x => {
    let permitido = false;
    try { permitido = (await x.handle.queryPermission({ mode: 'read' })) === 'granted'; } catch {}
    return { ...x, permitido };
  }));
}
async function permitirLocal(item) {
  try { item.permitido = (await item.handle.requestPermission({ mode: 'read' })) === 'granted'; } catch { item.permitido = false; }
  return item.permitido;
}
function idFonteLocal(nome) {
  const base = 'pc-' + (semAcento(nome).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pasta');
  const usados = new Set([...fontesLocais, ...fontesTemp].map(x => x.fonte.id));
  let id = base, i = 2;
  while (usados.has(id)) id = base + '-' + i++;
  return id;
}
// nome que aparece na tela: o apelido dado pelo usuário ou o nome da pasta (busca a versão atual da fonte)
function nomeFonte(f) {
  const atual = [...estado.fontes, ...fontesLocais.map(x => x.fonte), ...fontesTemp.map(x => x.fonte)].find(y => y.id === f.id) || f;
  return atual.apelido || atual.nome;
}
async function renomearFonte(fonte, apelido) {
  apelido = (apelido || '').trim();
  if (fonte.tipo === 'drive') {
    const f = estado.fontes.find(y => y.id === fonte.id);
    if (f) { if (apelido) f.apelido = apelido; else delete f.apelido; estado.fontesAtualizado = Date.now(); mudou(); }
  } else {
    if (apelido) fonte.apelido = apelido; else delete fonte.apelido;
    const x = fontesLocais.find(y => y.fonte.id === fonte.id);
    if (x) await idb.set('fontes', fonte.id, { fonte: x.fonte, handle: x.handle });
  }
}
async function adicionarFonteDrive() {
  if (!tokenValido()) await pedirToken();
  try { await carregarEstado(); } catch {}
  const r = await escolherPastaDrive();
  if (!r) return false;
  if (estado.fontes.some(f => f.pastaId === r.pastaId)) { aviso('Essa pasta já está na biblioteca'); return false; }
  const nova = { id: 'd' + Date.now().toString(36), tipo: 'drive', pastaId: r.pastaId, nome: r.nome };
  const iguais = listaFontes().filter(x => semAcento(nomeFonte(x.fonte)).startsWith(semAcento(r.nome))).length;
  if (iguais) nova.apelido = `${r.nome} (${iguais + 1})`; // duas fontes com o mesmo nome: numera para distinguir
  estado.fontes.push(nova);
  estado.fontesAtualizado = Date.now(); mudou();
  return true;
}
async function adicionarFonteLocal() {
  if (window.showDirectoryPicker) {
    let h;
    try { h = await showDirectoryPicker({ id: 'leitor', mode: 'read' }); } catch { return false; }
    for (const x of fontesLocais) if (await x.handle.isSameEntry(h).catch(() => false)) { x.permitido = true; aviso('Essa pasta já está na biblioteca'); return true; }
    const fonte = { id: idFonteLocal(h.name), tipo: 'local', nome: h.name };
    await idb.set('fontes', fonte.id, { fonte, handle: h });
    fontesLocais.push({ fonte, handle: h, permitido: true });
    return true;
  }
  return new Promise(ok => {
    const inp = $('#inpPasta'); inp.value = '';
    inp.onchange = () => ok(montarTemp(inp.files));
    inp.oncancel = () => ok(false);
    inp.click();
  });
}
function montarTemp(files) {
  if (!files || !files.length) return false;
  const raizNome = (files[0].webkitRelativePath || '').split('/')[0] || 'Pasta';
  const raiz = { nome: raizNome, filhos: new Map() };
  for (const f of files) {
    const partes = (f.webkitRelativePath || f.name).split('/').slice(1);
    let n = raiz;
    partes.forEach((p, i) => {
      if (i === partes.length - 1) n.filhos.set(p, { nome: p, file: f });
      else { if (!n.filhos.has(p)) n.filhos.set(p, { nome: p, filhos: new Map() }); n = n.filhos.get(p); }
    });
  }
  fontesTemp.push({ fonte: { id: idFonteLocal(raizNome), tipo: 'temp', nome: raizNome }, arvore: raiz });
  return true;
}
async function removerFonte(fonte) {
  if (fonte.tipo === 'drive') { estado.fontes = estado.fontes.filter(f => f.id !== fonte.id); estado.fontesAtualizado = Date.now(); mudou(); await idb.del('capas', 'catalogo:' + fonte.id); }
  else if (fonte.tipo === 'local') { fontesLocais = fontesLocais.filter(x => x.fonte.id !== fonte.id); await idb.del('fontes', fonte.id); }
  else { const i = fontesTemp.findIndex(x => x.fonte.id === fonte.id); if (i >= 0) fontesTemp.splice(i, 1); }
  for (const [id, t] of titulos) if (t.fonte.id === fonte.id) titulos.delete(id);
}

// ---------- títulos ----------
// Na raiz de cada fonte: pastas com nome de categoria ("Mangás", "Novel", "Livro"...) agrupam obras daquela categoria;
// as demais pastas e os arquivos de mídia soltos são obras. Se a raiz já tem imagens, a própria fonte é uma obra.
const ehTitulo = n => n.pasta || EXT_MIDIA.test(n.nome);
function criarTitulo(no, catPasta) {
  const t = { id: no.id, nome: no.pasta ? no.nome : semExt(no.nome), no, fonte: no.fonte, catPasta, arquivo: no.pasta ? null : tipoMidia(no.nome) };
  const velho = titulos.get(t.id);
  if (velho && velho.tipoAuto) t.tipoAuto = velho.tipoAuto;
  titulos.set(t.id, t); return t;
}
async function restaurarCatalogoDrive(f) {
  const salvo = await idb.get('capas', 'catalogo:' + f.id);
  if (!Array.isArray(salvo)) return;
  for (const item of salvo) {
    const no = novoNo(f, item.noNome || item.nome, item.pasta, item.id, item.ref, item.tamanho);
    const t = { id: item.id, nome: item.nome, no, fonte: f, catPasta: item.catPasta, arquivo: item.arquivo };
    if (item.tipoAuto) t.tipoAuto = item.tipoAuto;
    titulos.set(t.id, t);
  }
}
let escaneado = false;
async function escanear(fresco) {
  if (fresco) cacheLista.clear();
  titulos.clear();
  const falhas = [];
  await Promise.all(fontesAtivas().map(async x => {
    try {
      const raiz = raizDe(x);
      const filhos = await listar(raiz, fresco);
      if (filhos.some(n => !n.pasta && RX.img.test(n.nome) && !CAPA_RX.test(n.nome))) { criarTitulo(raiz, null); }
      else {
        await Promise.all(filhos.map(async n => {
          const cat = n.pasta && categoriaDaPasta(n.nome);
          if (cat) { for (const m of await listar(n, fresco)) if (ehTitulo(m)) criarTitulo(m, cat); }
          else if (ehTitulo(n)) criarTitulo(n, null);
        }));
      }
      if (x.fonte.tipo === 'drive') {
        const daFonte = [...titulos.values()].filter(t => t.fonte.id === x.fonte.id).map(t => ({
          id: t.id, nome: t.nome, noNome: t.no.nome, pasta: t.no.pasta, ref: t.no.ref, tamanho: t.no.tamanho,
          catPasta: t.catPasta, arquivo: t.arquivo, tipoAuto: t.tipoAuto || null,
        }));
        idb.set('capas', 'catalogo:' + x.fonte.id, daFonte);
      }
    } catch (e) {
      falhas.push({ fonte: x.fonte, erro: e });
      if (x.fonte.tipo === 'drive') await restaurarCatalogoDrive(x.fonte);
    }
  }));
  if (!tokenValido()) {
    await Promise.all(estado.fontes.map(f => restaurarCatalogoDrive(f)));
  }
  escaneado = true;
  return falhas;
}
async function resolverNo(id) {
  if (nos.has(id)) return nos.get(id);
  const m = /^l:([^/]+)\/(.*)$/.exec(id);
  if (m) {
    const x = [...fontesLocais.filter(y => y.permitido), ...fontesTemp].find(y => y.fonte.id === m[1]);
    if (!x) throw new Error('A pasta do aparelho desta obra não está disponível aqui. Abra-a de novo em Configurações.');
    let no = raizDe(x);
    for (const parte of m[2].split('/').filter(Boolean)) {
      no = (await listar(no)).find(n => n.nome === parte);
      if (!no) throw new Error('Arquivo não encontrado na pasta do aparelho.');
    }
    return no;
  }
  const f = await (await driveFetch(`${API}/files/${encodeURIComponent(id)}?fields=id,name,mimeType,size&supportsAllDrives=true`)).json();
  return novoNo(estado.fontes[0] || { id: 'drive', tipo: 'drive', nome: 'Drive' }, f.name, f.mimeType === PASTA_MIME, f.id, f.id, f.size);
}
async function obterTitulo(id) {
  if (!escaneado) { try { await escanear(); } catch {} }
  return titulos.get(id) || criarTitulo(await resolverNo(id), null);
}
function categoriaDe(t) {
  const p = estado.titulos[t.id];
  if (p && p.categoria) return p.categoria;
  if (t.catPasta) return t.catPasta;
  return { pdf: 'livro', epub: 'livro', texto: 'novel', video: 'video', audio: 'audio' }[t.arquivo || t.tipoAuto] || 'manga';
}

// ---------- capítulos ----------
// subpastas = capítulos de imagens; arquivos de mídia = um capítulo cada; imagens soltas = um capítulo "Imagens"
async function capitulos(t) {
  const cat = categoriaDe(t);
  if (!t.no.pasta) return [{ id: t.no.id, nome: t.no.nome, rotulo: t.nome, tipo: t.arquivo, no: t.no, titulo: t }];
  const filhos = await listar(t.no);
  const caps = [];
  for (const n of filhos) {
    const tipo = n.pasta ? 'pasta' : tipoMidia(n.nome);
    if (tipo) caps.push({ id: n.id, nome: n.nome, rotulo: rotuloCap(n.nome, cat), tipo, no: n, titulo: t });
  }
  ordenar(caps);
  // Se a primeira subpasta não tem imagens mas tem arquivos/pastas (ex.: "Arco 07/001 - Capítulo 1.txt"),
  // as subpastas são agrupadores: o que está dentro delas vira capítulo, com o nome da pasta como grupo.
  const pastas = caps.filter(c => c.tipo === 'pasta');
  if (pastas.length) {
    const amostra = await listar(pastas[0].no);
    if (!amostra.some(n => !n.pasta && RX.img.test(n.nome)) && amostra.some(ehTitulo)) {
      const fila = limitador(4);
      const conteudos = await Promise.all(pastas.map(p => fila(() => listar(p.no))));
      const soltos = caps.filter(c => c.tipo !== 'pasta');
      caps.length = 0; caps.push(...soltos);
      pastas.forEach((p, i) => {
        const dentro = [];
        for (const n of conteudos[i]) {
          const tipo = n.pasta ? 'pasta' : tipoMidia(n.nome);
          if (tipo) { const curto = rotuloCap(n.nome, cat); dentro.push({ id: n.id, nome: n.nome, curto, rotulo: `${p.rotulo} · ${curto}`, grupo: p.rotulo, tipo, no: n, titulo: t }); }
        }
        caps.push(...ordenar(dentro));
      });
    }
  }
  const imgs = filhos.filter(n => !n.pasta && RX.img.test(n.nome));
  const soltas = imgs.filter(n => !CAPA_RX.test(n.nome));
  if (soltas.length || (!caps.length && imgs.length)) {
    caps.unshift({ id: t.no.id + '#imagens', nome: t.nome, rotulo: caps.length ? 'Imagens' : t.nome, tipo: 'imgs', imagens: ordenar(soltas.length ? soltas : imgs), titulo: t });
  }
  const tipos = new Set(caps.map(c => c.tipo));
  if (tipos.size === 1) t.tipoAuto = [...tipos][0];
  return caps;
}

// ---------- páginas (capítulos de imagens, CBZ, CBR/7Z e PDF) ----------
// devolve { total, obter(i, largura) -> Promise<Blob>, fechar() }
function paginasDeNos(lista) { return { total: lista.length, obter: i => obterBlob(lista[i]), fechar() {} }; }
async function paginas(cap) {
  switch (cap.tipo) {
    case 'imgs': return paginasDeNos(cap.imagens);
    case 'pasta': {
      const filhos = await listar(cap.no);
      const imgs = ordenar(filhos.filter(n => !n.pasta && RX.img.test(n.nome)));
      if (!imgs.length) {
        if (filhos.some(ehTitulo)) throw Object.assign(new Error('Esta pasta tem outras pastas ou arquivos dentro.'), { abrirComoTitulo: cap.no });
        throw new Error('Esta pasta não tem imagens.');
      }
      return paginasDeNos(imgs);
    }
    case 'zip': {
      const zip = await JSZip.loadAsync(await obterBlob(cap.no));
      const nomes = Object.values(zip.files).filter(f => !f.dir && RX.img.test(f.name) && !/__MACOSX\//i.test(f.name)).map(f => ({ nome: f.name }));
      ordenar(nomes);
      return { total: nomes.length, obter: i => zip.file(nomes[i].nome).async('blob'), fechar() {} };
    }
    case 'rar': {
      const Archive = await carregarLibarchive();
      const blob = await obterBlob(cap.no);
      const arq = await Archive.open(blob instanceof File ? blob : new File([blob], cap.no.nome));
      await arq.extractFiles();
      const arquivos = (await arq.getFilesArray()).filter(x => x.file instanceof File && RX.img.test(x.file.name) && !/__MACOSX\//i.test(x.path)).map(x => ({ nome: x.path + x.file.name, file: x.file }));
      ordenar(arquivos);
      return { total: arquivos.length, obter: async i => arquivos[i].file, fechar() {} };
    }
    case 'pdf': {
      const doc = await abrirPdf(cap.no);
      return { total: doc.numPages, obter: (i, largura) => renderizarPdf(doc, i, largura), fechar: () => doc.destroy() };
    }
  }
  throw new Error('Tipo de capítulo sem páginas: ' + cap.tipo);
}
let libArchive = null;
function carregarLibarchive() {
  return libArchive || (libArchive = import(new URL('vendor/libarchive/src/libarchive.js', location.href).href).then(m => {
    m.Archive.init({ workerUrl: new URL('vendor/libarchive/dist/worker-bundle.js', location.href).href });
    return m.Archive;
  }, e => { libArchive = null; throw e; }));
}
async function carregarPdfjs() {
  if (!window.pdfjsLib) await carregarScript(CDN.pdfjs + 'pdf.min.js');
  pdfjsLib.GlobalWorkerOptions.workerSrc = CDN.pdfjs + 'pdf.worker.min.js';
  return pdfjsLib;
}
async function abrirPdf(no) {
  const lib = await carregarPdfjs();
  let src;
  if (no.fonte.tipo === 'drive') {
    if (!tokenValido()) throw erroLogin();
    src = { url: `${API}/files/${no.ref}?alt=media&supportsAllDrives=true`, httpHeaders: { Authorization: 'Bearer ' + token.valor }, rangeChunkSize: 262144, disableAutoFetch: true };
  } else src = { data: new Uint8Array(await (await obterBlob(no)).arrayBuffer()) };
  return lib.getDocument(src).promise;
}
async function renderizarPdf(doc, i, largura) {
  largura = largura || Math.min(1600, Math.round(innerWidth * (devicePixelRatio || 1)));
  const pg = await doc.getPage(i + 1);
  const vp = pg.getViewport({ scale: largura / pg.getViewport({ scale: 1 }).width });
  const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await pg.render({ canvasContext: ctx, viewport: vp }).promise;
  pg.cleanup();
  return new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.88));
}

// ---------- capas (cache no IndexedDB) ----------
function limitador(n) {
  let ativos = 0; const fila = [];
  const prox = () => {
    if (ativos >= n || !fila.length) return;
    ativos++; const [fn, ok, falha] = fila.shift();
    fn().then(ok, falha).finally(() => { ativos--; prox(); });
  };
  return fn => new Promise((ok, falha) => { fila.push([fn, ok, falha]); prox(); });
}
const filaCapas = limitador(3);
const capasMem = new Map();
async function capaDe(t) {
  if (capasMem.has(t.id)) return capasMem.get(t.id);
  const p = (async () => {
    const c = await idb.get('capas', t.id);
    if (c instanceof Blob) return c;
    if (c === 'nada') return null;
    const b = await filaCapas(async () => { const img = await imagemDeCapa(t.no, 0); return img ? reduzir(img) : null; });
    await idb.set('capas', t.id, b || 'nada');
    return b;
  })().catch(e => { capasMem.delete(t.id); if (!e.login) console.warn('capa', t.nome, e); return null; });
  capasMem.set(t.id, p);
  return p;
}
async function imagemDeCapa(no, prof) {
  if (!no.pasta) {
    const tipo = tipoMidia(no.nome);
    if (tipo === 'zip' || tipo === 'rar' || tipo === 'pdf') {
      const p = await paginas({ tipo, no });
      try { return p.total ? await p.obter(0, 480) : null; } finally { p.fechar(); }
    }
    if (tipo === 'epub') return capaEpub(no);
    return null;
  }
  const filhos = await listar(no);
  const imgs = ordenar(filhos.filter(n => !n.pasta && RX.img.test(n.nome)));
  const escolhida = imgs.find(n => CAPA_RX.test(n.nome)) || imgs[0];
  if (escolhida) return obterBlob(escolhida);
  if (prof >= 2) return null;
  for (const n of ordenar(filhos.filter(ehTitulo)).slice(0, 2)) {
    const b = await imagemDeCapa(n, prof + 1);
    if (b) return b;
  }
  return null;
}
async function capaEpub(no) {
  await carregarScript(CDN.epubjs);
  const livro = ePub(await (await obterBlob(no)).arrayBuffer());
  try { const u = await livro.coverUrl(); return u ? await (await fetch(u)).blob() : null; } finally { livro.destroy(); }
}
async function reduzir(blob, largura = 360) {
  let fonte;
  try { fonte = await createImageBitmap(blob); }
  catch { fonte = await new Promise((ok, falha) => { const i = new Image(); i.onload = () => ok(i); i.onerror = falha; i.src = URL.createObjectURL(blob); }); }
  const w = fonte.width, h = fonte.height, esc = Math.min(1, largura / w);
  const c = document.createElement('canvas'); c.width = Math.round(w * esc); c.height = Math.round(h * esc);
  c.getContext('2d').drawImage(fonte, 0, 0, c.width, c.height);
  if (fonte.close) fonte.close(); else URL.revokeObjectURL(fonte.src);
  return new Promise(ok => c.toBlob(b => ok(b || blob), 'image/jpeg', 0.82));
}

// ---------- escolher pasta do Drive ----------
// aceita o link da pasta (drive.google.com/drive/folders/<id>, …?id=<id>, /u/1/folders/<id>) ou só o ID
function idDaPastaDrive(texto) {
  const t = (texto || '').trim();
  const m = /\/folders\/([-\w]{10,})/.exec(t) || /[?&]id=([-\w]{10,})/.exec(t) || /^([-\w]{10,})$/.exec(t);
  return m ? m[1] : null;
}
function escolherPastaDrive() {
  return new Promise(ok => {
    const dlg = $('#dlgDrive');
    const trilha = [{ id: 'root', nome: 'Meu Drive' }];
    // resolve na hora (não espera o evento 'close', que o navegador pode atrasar com a aba em segundo plano)
    let feito = false;
    const fim = r => { if (feito) return; feito = true; dlg.onclose = null; if (dlg.open) dlg.close(); ok(r); };
    async function mostrar() {
      const atual = trilha[trilha.length - 1];
      $('#drvTrilha').replaceChildren(...trilha.map((p, i) => el('button', { type: 'button', onclick: () => { trilha.length = i + 1; mostrar(); } }, p.nome)));
      $('#drvUsar').disabled = atual.id === 'compartilhados';
      const ul = $('#drvLista');
      ul.replaceChildren(el('li', {}, el('div', { class: 'abrir muted' }, 'Carregando…')));
      try {
        const q = atual.id === 'compartilhados'
          ? `sharedWithMe and mimeType = '${PASTA_MIME}' and trashed = false`
          : `'${atual.id}' in parents and mimeType = '${PASTA_MIME}' and trashed = false`;
        const pastas = ordenar((await listarDrive(q, 'id,name')).map(x => ({ id: x.id, nome: x.name })));
        if (atual.id === 'root') pastas.unshift({ id: 'compartilhados', nome: 'Compartilhados comigo', virtual: true });
        if (trilha[trilha.length - 1] !== atual) return;
        ul.replaceChildren(...pastas.map(p => el('li', {}, el('button', { class: 'abrir', type: 'button', onclick: () => { trilha.push(p); mostrar(); } },
          el('span', {}, p.virtual ? '👥' : '📁'), el('span', { class: 't' }, p.nome)))));
        if (!pastas.length) ul.replaceChildren(el('li', {}, el('div', { class: 'abrir muted' }, 'Sem subpastas. Use esta pasta ou volte.')));
      } catch (e) { ul.replaceChildren(el('li', {}, el('div', { class: 'abrir' }, e.message))); }
    }
    const msg = t => { $('#drvMsg').hidden = !t; $('#drvMsg').textContent = t || ''; };
    msg(''); $('#drvLink').value = '';
    $('#drvForm').onsubmit = async e => {
      e.preventDefault();
      const id = idDaPastaDrive($('#drvLink').value);
      if (!id) return msg('Não reconheci esse link. Copie o endereço da pasta no Google Drive (ex.: drive.google.com/drive/folders/…).');
      msg('Abrindo a pasta…');
      try {
        const f = await (await driveFetch(`${API}/files/${id}?fields=id,name,mimeType&supportsAllDrives=true`)).json();
        if (f.mimeType !== PASTA_MIME) return msg('Esse link é de um arquivo, não de uma pasta.');
        fim({ pastaId: f.id, nome: f.name });
      } catch (err) {
        msg(err.login ? err.message : 'Não consegui abrir essa pasta. Se ela é de outra conta, precisa estar compartilhada com a sua (ou com “qualquer pessoa com o link”).');
      }
    };
    $('#drvUsar').onclick = () => { const a = trilha[trilha.length - 1]; fim({ pastaId: a.id, nome: a.nome }); };
    $('#drvCancelar').onclick = () => fim(null);
    dlg.onclose = () => fim(null);
    dlg.showModal();
    mostrar();
  });
}
