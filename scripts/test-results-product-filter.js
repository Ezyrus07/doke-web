'use strict';
// Filtro de Produtos nos Resultados: escolher liga o Aplicar, e a lista muda.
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

    await page.goto(base + '/resultados.html?area=produtos&type=products');
    await page.waitForSelector('.results-products .store-card');
    await page.evaluate(() => document.querySelector('.doke-document-preloader')?.remove());
    const cards = () => page.locator('.results-products .store-card').count();
    const before = await cards();
    const apply = page.locator('[data-results-filters] button[type="submit"], .results-filters button[type="submit"]').first();
    const open = async () => { await page.locator('[data-shell-filter]:visible, [data-results-filter-toggle]:visible').first().click(); await apply.waitFor({ state: 'visible' }); };

    await open();
    assert.equal(await apply.isDisabled(), true, 'sem mudança não há o que aplicar');
    const chip = page.locator('[data-results-product-categories] label').last();
    const name = (await chip.innerText()).trim();
    await chip.click();
    assert.equal(await apply.isDisabled(), false, 'escolher a categoria liga o Aplicar');
    assert.equal(await page.locator('[data-results-filters-reset]').isDisabled(), false, 'e o Limpar');
    await apply.click();
    await page.waitForTimeout(1500);
    assert.equal(await page.locator('[data-results-product-chip] button').innerText().then((text) => text.includes(name)), true, 'a categoria aplicada aparece em cima');
    assert.ok(await cards() < before, 'a lista mudou');

    await open();
    await page.locator('[data-results-filters-reset]').click();
    assert.equal(await page.locator('[data-results-product-categories] input:checked').count(), 0, 'Limpar desmarca');
    await apply.click();
    await page.waitForTimeout(1500);
    assert.equal(await cards(), before, 'tudo de volta');
    console.log('PASS filtro de Produtos nos Resultados');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error.message || error); process.exit(1); });
