// Renderiza icone.svg em icone-192.png e icone-512.png usando o Chrome de automação (porta 9333).
const { chromium } = require('C:/Users/elder/Documents/cademi-navegador/node_modules/playwright-core');
const fs = require('fs');
const path = require('path');
(async () => {
  const svg = fs.readFileSync(path.join(__dirname, 'icone.svg'), 'utf8');
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9333');
  const page = await browser.contexts()[0].newPage();
  for (const t of [192, 512]) {
    await page.setViewportSize({ width: t, height: t });
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${t}" height="${t}" `)}</body></html>`);
    await page.screenshot({ path: path.join(__dirname, `icone-${t}.png`), omitBackground: true, clip: { x: 0, y: 0, width: t, height: t } });
  }
  await page.close();
  console.log('ok');
  process.exit(0);
})();
