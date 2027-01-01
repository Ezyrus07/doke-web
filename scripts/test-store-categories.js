'use strict';
// Categorias de Produtos no formato do Início: quadrado com desenho 3D e o nome embaixo.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const settings = fs.readFileSync(path.join(ROOT, 'scripts/test-settings-address.js'), 'utf8').replace(/\r\n/g, '\n');
const fake = new Function('return (' + settings.slice(settings.indexOf('const fake = ') + 13, settings.indexOf('\nconst saved = ')).trim().replace(/;$/, '') + ')')();
const store = new Function('return (' + String(fake).replace('user_profiles:',
  "product_categories: ['comidas', 'beleza', 'limpeza', 'casa', 'moda', 'artesanato', 'ferramentas', 'eletronicos', 'nova'].map((id) => ({ id, name: id })), products: [], user_profiles:") + ')')();

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(ROOT, decodeURIComponent(request.url.split('?')[0]).slice(1));
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.webp': 'image/webp' }[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    const open = async (address, width) => {
      const context = await browser.newContext({ viewport: { width, height: 800 } });
      await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
      await context.addInitScript(store, { me: '11111111-1111-4111-8111-111111111111', logged: true });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(base + '/' + address);
      return { context, page, errors };
    };
    // Medidas de um item da fileira, iguais nas duas páginas.
    const measure = (page, [item, icon, label]) => page.evaluate(([itemSelector, iconSelector, labelSelector]) => {
      document.querySelector('.doke-document-preloader')?.remove();
      const node = [...document.querySelectorAll(itemSelector)].find((entry) => entry.getClientRects().length);
      const tile = node.querySelector(iconSelector), image = tile.querySelector('img'), text = node.querySelector(labelSelector);
      const box = (entry) => [Math.round(entry.getBoundingClientRect().width), Math.round(entry.getBoundingClientRect().height)];
      return { tile: box(tile), image: box(image), radius: getComputedStyle(tile).borderRadius, font: getComputedStyle(text).fontSize,
        space: Math.round(text.getBoundingClientRect().top - tile.getBoundingClientRect().bottom), between: getComputedStyle(node.parentElement).columnGap };
    }, [item, icon, label]);
    const ready = (page) => page.waitForFunction(() => document.querySelectorAll('.store__category img').length === 10
      && [...document.querySelectorAll('.store__category img')].every((image) => image.complete && image.naturalWidth > 0));

    for (const [address, width] of [['produtos.html', 390], ['produtos.html?ver=aluguel', 1536]]) {
      const home = await open('inicio.html', width);
      await home.page.waitForTimeout(3000);
      const expected = await measure(home.page, ['.home-catégory', '.home-catégory__icon', '.home-catégory__label']);
      await home.context.close();
      const { context, page, errors } = await open(address, width);
      await ready(page);
      // A fileira mostra o quadrado e o nome inteiros, sem cortar.
      assert.equal(await page.evaluate(() => document.querySelector('.store__category-label').getBoundingClientRect().bottom <= document.querySelector('[data-store-categories]').getBoundingClientRect().bottom + 1), true, 'categoria cortada');
      assert.deepEqual(await measure(page, ['.store__category', '.store__category-icon', '.store__category-label']), expected, 'igual ao Início em ' + width);
      const files = await page.evaluate(() => [...document.querySelectorAll('.store__category img')].map((image) => image.getAttribute('src').split('/').pop().split('?')[0]));
      assert.deepEqual(files.slice(0, 3).concat(files.at(-1)), ['tudo.webp', 'comidas.webp', 'beleza.webp', 'outros.webp']);
      // Setas como no Início: só no computador.
      assert.equal(await page.locator('[data-store-arrow]:visible').count(), width > 760 ? 2 : 0);
      await page.evaluate(() => document.querySelectorAll('.store__category')[1].click());
      // Como no Início: tocar na categoria abre a tela de resultados dela.
      await page.waitForURL(/resultados\.html\?area=produtos&modo=(sale|rent)&categoria=comidas/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'a página não passa da largura');
      assert.deepEqual(errors, []);
      if (process.argv[2]) await page.screenshot({ path: process.argv[2] + '/loja-' + width + '.png' });
      await context.close();
    }
    // Como no Início, as categorias já vêm na página: aparecem sem esperar o banco nem o programa da loja.
    const still = await browser.newContext({ viewport: { width: 390, height: 800 }, javaScriptEnabled: false });
    const bare = await still.newPage();
    await bare.goto(base + '/produtos.html');
    assert.equal(await bare.locator('.store__category img').count(), 10);
    assert.equal(await bare.locator('.store-skeleton__chip').count(), 0);
    await still.close();
    // Quando não cabem todas, a seta leva até as outras.
    const { context, page } = await open('produtos.html', 900);
    await ready(page);
    await page.evaluate(() => document.querySelector('.doke-document-preloader')?.remove());
    const [previous, next] = [page.locator('[data-store-arrow="prev"]'), page.locator('[data-store-arrow="next"]')];
    await page.waitForFunction(() => !document.querySelector('[data-store-arrow="next"]').disabled);
    assert.equal(await previous.isDisabled(), true);
    await next.click();
    await page.waitForFunction(() => document.querySelector('[data-store-categories]').scrollLeft > 0 && !document.querySelector('[data-store-arrow="prev"]').disabled);
    await context.close();
    console.log('PASS categorias de Produtos no formato do Início');
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections();
  }
})().catch((error) => { console.error(error); process.exit(1); });
