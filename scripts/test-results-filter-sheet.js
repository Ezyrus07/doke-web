'use strict';
// Filtros no celular: a janela encosta embaixo, o "Limpar" e o "Aplicar" nunca ficam atrás de um campo.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 760 }, isMobile: true, hasTouch: true, locale: 'pt-BR' });
    await context.route((url) => !url.href.startsWith(base), (route) => route.abort());
    const page = await context.newPage();
    await page.goto(base + '/resultados.html?category=Pintura');
    await page.waitForSelector('.doke-mobile-shell__filter', { timeout: 15000 });
    await page.waitForTimeout(2000);
    await page.click('.doke-mobile-shell__filter');
    await page.waitForTimeout(900);
    const found = await page.evaluate(() => {
      const sheet = document.querySelector('.results-filters');
      const box = sheet.getBoundingClientRect();
      const style = getComputedStyle(sheet);
      const covered = [...sheet.querySelectorAll('.results-filters__actions button')].filter((button) => {
        const r = button.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !button.parentElement.contains(top); // botão desligado não recebe o toque: vale o rodapé
      }).map((button) => button.textContent.trim());
      const location = getComputedStyle(sheet.querySelector('.results-location-group'));
      return {
        left: Math.round(box.left), right: Math.round(box.right), bottom: Math.round(innerHeight - box.bottom),
        corner: style.borderBottomLeftRadius + ' ' + style.borderBottomRightRadius,
        covered, boxInBox: location.backgroundColor
      };
    });
    assert.deepEqual([found.left, found.right, found.bottom], [0, 390, 0], 'a janela ocupa a largura e encosta embaixo');
    assert.equal(found.corner, '0px 0px', 'sem canto arredondado embaixo, que deixa o fundo aparecer');
    assert.deepEqual(found.covered, [], 'botões sempre por cima: ' + found.covered);
    assert.equal(found.boxInBox, 'rgba(0, 0, 0, 0)', 'sem uma caixa dentro da janela');
    console.log('PASS results filter sheet');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
