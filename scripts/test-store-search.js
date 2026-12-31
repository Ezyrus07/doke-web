'use strict';
// A busca de Produtos no formato da do Início: lista no computador e tela inteira no celular.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const settings = fs.readFileSync(path.join(ROOT, 'scripts/test-settings-address.js'), 'utf8').replace(/\r\n/g, '\n');
const fake = new Function('return (' + settings.slice(settings.indexOf('const fake = ') + 13, settings.indexOf('\nconst saved = ')).trim().replace(/;$/, '') + ')')();
const ME = '11111111-1111-4111-8111-111111111111';
const store = new Function('return (' + String(fake).replace('user_profiles:',
  "product_categories: ['comidas', 'beleza'].map((id) => ({ id, name: id })), products: [], "
  + "product_orders: [{ id: 'p1', buyer_id: me, received_at: '2026-01-02', refunded_at: null }], product_order_items: [{ order_id: 'p1', product_id: 'b1', name: 'Bolo de pote' }], user_profiles:") + ')')();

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
  const shots = process.argv[2];
  try {
    const open = async (address, width, logged = true) => {
      const context = await browser.newContext({ viewport: { width, height: 800 } });
      await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
      await context.addInitScript(store, { me: ME, logged });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(base + '/' + address);
      return { context, page, errors };
    };
    const ready = async (page) => {
      await page.waitForFunction(() => document.querySelectorAll('.store__category').length === 3);
      await page.evaluate(() => document.querySelector('.doke-document-preloader')?.remove());
    };
    const field = (page) => page.locator('[data-store-search]');
    const list = (page) => page.locator('.store-find');
    const pressed = (page) => page.locator('.store__category[aria-pressed="true"]').getAttribute('aria-label');
    const term = async (page, text) => {
      await field(page).fill(text);
      await field(page).press('Enter');
    };

    // Computador, abrindo direto e chegando pelo menu.
    for (const arrive of ['direto', 'por dentro']) {
      const { context, page, errors } = await open(arrive === 'direto' ? 'produtos.html' : 'inicio.html', 1366);
      if (arrive !== 'direto') {
        await page.waitForFunction(() => window.DokeNavigate);
        await page.evaluate(() => window.DokeNavigate('produtos.html'));
        await page.waitForURL(/produtos\.html/);
      }
      await ready(page);
      await field(page).click();
      await list(page).waitFor();
      assert.equal(await list(page).locator('.search-categories__item').count(), 2);
      assert.equal(await list(page).getByText('Comprar de novo').count(), 0, 'no computador, como no Início, sem atalhos de compra');
      const [a, b] = [await page.locator('.store__search').boundingBox(), await list(page).boundingBox()];
      assert.ok(b.y >= a.y + a.height && Math.round(b.width) === Math.round(a.width), 'a lista fica embaixo do campo, da mesma largura');
      // Os desenhos ficam inteiros dentro da lista, redondos.
      const drawings = await list(page).locator('img').evaluateAll((images) => images.map((image) => image.getBoundingClientRect()).map((box) => [Math.round(box.width), Math.round(box.height), box.bottom]));
      assert.ok(drawings.every(([w, h, bottom]) => w === h && bottom <= b.y + b.height), JSON.stringify(drawings));
      if (shots && arrive === 'direto') await page.screenshot({ path: shots + '/busca-loja-1366.png' });
      await list(page).locator('.search-categories__item').nth(1).click();
      await list(page).waitFor({ state: 'detached' });
      assert.equal(await pressed(page), 'beleza');
      await field(page).click();
      await field(page).fill('bo');
      await list(page).waitFor({ state: 'detached' });
      await term(page, 'bolo');
      await page.locator('h1, body').first().click({ position: { x: 5, y: 5 } });
      await field(page).click();
      await list(page).getByText('bolo', { exact: true }).waitFor();
      await list(page).getByText('Limpar').click();
      assert.equal(await list(page).getByText('Recentes').count(), 0);
      await page.mouse.click(1300, 700);
      await list(page).waitFor({ state: 'detached' });
      assert.deepEqual(errors, []);
      await context.close();
    }

    // Celular: tela inteira, com o campo no alto e a seta de voltar.
    const { context, page, errors } = await open('produtos.html', 390);
    await ready(page);
    await field(page).click();
    await list(page).getByText('Bolo de pote').waitFor();
    const panel = await list(page).boundingBox();
    // Na janela de teste a barra de rolagem ocupa uns pontos; no celular ela fica por cima.
    assert.deepEqual([panel.x, panel.y, panel.height].map(Math.round), [0, 0, 800]);
    assert.ok(panel.width >= 370, 'tela inteira: ' + panel.width);
    const top = await page.locator('.store__search').boundingBox();
    assert.ok(top.y < 20 && top.width > 340, 'campo no alto: ' + JSON.stringify(top));
    assert.equal(await page.evaluate(() => document.elementFromPoint(195, 36).matches('[data-store-search]')), true, 'o campo fica por cima da tela');
    assert.equal(await list(page).locator('.search-panel__again').getAttribute('href'), 'produto.html?id=b1');
    await page.waitForFunction(() => [...document.querySelectorAll('.store-find img')].every((image) => image.complete && image.naturalWidth > 0));
    if (shots) await page.screenshot({ path: shots + '/busca-loja-390.png' });
    await page.locator('.store-find__back').click();
    await list(page).waitFor({ state: 'detached' });
    assert.equal(await page.locator('.store-find__back').isVisible(), false);
    await field(page).click();
    await list(page).locator('.search-categories__item').first().click();
    await list(page).waitFor({ state: 'detached' });
    assert.equal(await pressed(page), 'comidas');
    await field(page).click();
    await term(page, 'torta');
    await list(page).waitFor({ state: 'detached' });
    await field(page).click();
    await list(page).getByText('torta', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    await context.close();

    // Sem conta: recentes e categorias continuam, sem o que comprar de novo.
    const visitor = await open('produtos.html?ver=aluguel', 390, false);
    await ready(visitor.page);
    await field(visitor.page).click();
    await list(visitor.page).locator('.search-categories__item').first().waitFor();
    await visitor.page.waitForTimeout(300);
    assert.equal(await list(visitor.page).getByText('Comprar de novo').count(), 0);
    assert.deepEqual(visitor.errors, []);
    await visitor.context.close();
    console.log('PASS busca de Produtos como a do Início');
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections();
  }
})().catch((error) => { console.error(error); process.exit(1); });
