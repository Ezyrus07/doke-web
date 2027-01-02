'use strict';
// A busca de Resultados abre as mesmas categorias com desenho da busca do Início.
// No celular, Resultados tem só o campo pequeno do topo, sem lista: fica para a fase do celular.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.webp': 'image/webp' };
const links = (file) => [...fs.readFileSync(path.join(root, file), 'utf8').matchAll(/class="search-categories__item" href="([^"]+)"/g)].map((match) => match[1]);

(async () => {
  assert.deepEqual(links('resultados.html'), links('inicio.html'), 'as mesmas categorias nas duas buscas');
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]).slice(1));
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    for (const [width, arrive] of [[900, 'direto'], [1366, 'direto'], [1366, 'por dentro']]) {
      const context = await browser.newContext({ viewport: { width, height: 800 } });
      await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      if (arrive === 'direto') await page.goto(base + '/resultados.html');
      else {
        await page.goto(base + '/inicio.html');
        await page.waitForFunction(() => window.DokeNavigate);
        await page.evaluate(() => window.DokeNavigate('resultados.html'));
        await page.waitForURL(/resultados\.html/);
      }
      await page.waitForTimeout(2500);
      await page.evaluate(() => document.querySelector('.doke-document-preloader')?.remove());
      const input = page.locator('#results-page-search');
      const dropdown = page.locator('[data-results-search-dropdown]');
      const items = dropdown.locator('.search-categories__item');
      await input.click();
      await items.first().waitFor({ timeout: 8000 });
      assert.equal(await items.count(), 9);
      await page.waitForFunction(() => [...document.querySelectorAll('.search-categories__item img')].filter((image) => image.getClientRects().length).every((image) => image.complete && image.naturalWidth > 0));
      const sizes = await items.evaluateAll((nodes) => nodes.map((node) => Math.round(node.querySelector('img').getBoundingClientRect().width)));
      assert.ok(sizes.every((size) => size > 30 && size <= 90), 'desenhos no tamanho da lista: ' + sizes[0]);
      assert.equal(await dropdown.getByText('Sugestões', { exact: true }).count(), 0);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
      if (process.argv[2]) await page.screenshot({ path: process.argv[2] + '/res-' + width + '.png' });
      // Digitando, as categorias dão lugar às respostas.
      await input.fill('pin');
      await items.first().waitFor({ state: 'hidden' });
      await input.fill('');
      await items.first().waitFor();
      await items.filter({ hasText: 'Pintura' }).click();
      await page.waitForURL(/category=Pintura/);
      assert.deepEqual(errors, []);
      await context.close();
    }
    console.log('PASS categorias na busca de Resultados');
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections();
  }
})().catch((error) => { console.error(error); process.exit(1); });
