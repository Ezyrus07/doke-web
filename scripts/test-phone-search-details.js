'use strict';
// Detalhes do celular: janela de endereço acima do topo, modo IA com a pergunta inteira e foto que ainda não chegou.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
// O banco de mentira do teste da busca de Produtos: sem dados a busca não liga.
const source = fs.readFileSync(path.join(ROOT, 'scripts/test-store-search.js'), 'utf8').replace(/\r\n/g, '\n');
const head = source.slice(source.indexOf('const settings ='), source.indexOf('\n(async () => {'));
const { store, ME } = new Function('fs', 'path', 'ROOT', head + '\nreturn { store, ME };')(fs, path, ROOT);
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.webp': 'image/webp' };

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(ROOT, decodeURIComponent(request.url.split('?')[0]).slice(1));
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 800 } });
    await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
    await context.addInitScript(store, { me: ME, logged: true });
    const page = await context.newPage();

    await page.goto(base + '/inicio.html');
    await page.waitForSelector('.doke-mobile-shell');
    const layers = await page.evaluate(() => {
      const menu = document.querySelector('.home-location-popover') || Object.assign(document.body.appendChild(document.createElement('div')), { className: 'home-location-popover' });
      return [Number(getComputedStyle(menu).zIndex), Number(getComputedStyle(document.querySelector('.doke-mobile-shell')).zIndex)];
    });
    assert.ok(layers[0] > layers[1], 'a janela de endereço fica acima do topo: ' + layers);

    await page.goto(base + '/produtos.html');
    await page.waitForSelector('[data-store-search]');
    await page.evaluate(() => document.querySelector('.doke-document-preloader')?.remove());
    await page.locator('[data-store-search]').click();
    await page.locator('.store-find').waitFor({ state: 'visible' });
    await page.locator('[data-search-guide-open]:visible').first().click();
    assert.equal(await page.locator('.is-ai .store__search-filter').isVisible(), false, 'filtro não serve para a IA');
    assert.equal(await page.locator('[data-store-search]').evaluate((node) => node.scrollWidth <= node.clientWidth), true, 'a pergunta cabe no campo');

    const colors = await page.evaluate(() => {
      const card = Object.assign(document.body.appendChild(document.createElement('div')), { className: 'store-card__media' });
      return [getComputedStyle(card).backgroundColor, getComputedStyle(document.body).backgroundColor];
    });
    assert.notEqual(colors[0], 'rgba(0, 0, 0, 0)');
    assert.notEqual(colors[0], colors[1], 'a área da foto aparece antes de a foto chegar');
    console.log('PASS detalhes da busca no celular');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
