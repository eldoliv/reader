// Teste ponta a ponta no Chrome de automação (porta 9333), com tela de celular.
// node testar.js login            -> abre o site, clica "Entrar com Google" e atravessa a tela de consentimento
// node testar.js shot <nome> [js] -> (opcional) executa js na página e tira um print em <nome>.png
const { chromium } = require('C:/Users/elder/Documents/cademi-navegador/node_modules/playwright-core');
const URL_SITE = process.env.SITE || 'http://localhost:8080/';
(async () => {
  const [cmd, a1, a2] = process.argv.slice(2);
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9333');
  const ctx = browser.contexts()[0];
  let page = ctx.pages().find(p => p.url().startsWith(URL_SITE));
  if (!page) { page = await ctx.newPage(); await page.goto(URL_SITE); }
  await page.setViewportSize({ width: 390, height: 844 });
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[console]', m.text().slice(0, 200)); });
  if (cmd === 'login') {
    await page.goto(URL_SITE + '?v=' + Date.now(), { waitUntil: 'load' });
    await page.waitForTimeout(2500);
    const [popup] = await Promise.all([ctx.waitForEvent('page', { timeout: 15000 }), page.getByText('Entrar com Google').click()]);
    await popup.waitForLoadState('domcontentloaded');
    for (let passo = 0; passo < 8 && !popup.isClosed(); passo++) {
      await popup.waitForTimeout(2500);
      if (popup.isClosed()) break;
      const txt = (await popup.innerText('body').catch(() => '')).replace(/\s+/g, ' ');
      console.log('popup:', txt.slice(0, 160));
      const conta = popup.getByText('eldersontao@gmail.com').first();
      if (/Escolha uma conta/.test(txt) && await conta.count()) { await conta.click(); continue; }
      if (/não verificou este app/.test(txt)) {
        const avancado = popup.getByText(/^Avançado$/).first();
        if (await avancado.count()) { await avancado.click().catch(() => {}); await popup.waitForTimeout(1200); }
        const acessar = popup.getByText(/^Acessar .*\(não seguro\)$/).first();
        if (await acessar.count()) { await acessar.click().catch(() => {}); continue; }
      }
      const marcarTudo = popup.getByText(/Selecionar tudo|Select all/).first();
      if (await marcarTudo.count()) await marcarTudo.click().catch(() => {});
      const cont = popup.getByRole('button', { name: /^(Continuar|Continue|Permitir|Allow)$/ }).first();
      if (await cont.count()) { await cont.click().catch(() => {}); continue; }
    }
    await page.waitForTimeout(5000);
  }
  if (cmd === 'shot' && a2) { console.log(await page.evaluate(a2).catch(e => 'eval: ' + e.message)); await page.waitForTimeout(4000); }
  await page.screenshot({ path: (a1 && cmd === 'shot' ? a1 : 'tela') + '.png' });
  console.log('URL:', page.url());
  console.log((await page.innerText('body')).replace(/\s+/g, ' ').slice(0, 400));
  process.exit(0);
})().catch(e => { console.log('ERRO', e.message.split('\n')[0]); process.exit(1); });
