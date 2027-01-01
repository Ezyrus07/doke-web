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
  "product_categories: ['comidas', 'beleza'].map((id) => ({ id, name: id })), products: ['Bolo caro:900:true', 'Bolo barato:100:false'].map((line) => { const [name, price, ships] = line.split(':'); return { id: name, seller_id: me, category_id: 'comidas', name, city: 'Salvador', mode: 'sale', review_status: 'approved', paused: false, offers_pickup: true, offers_delivery: ships === 'true', discount_percent: 0, product_variants: [{ id: name, price_cents: Number(price), stock: 5, sort_order: 0 }], product_media: [] }; }), "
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
      // Escrevendo, as sugestões completam com o que há à venda; sem nada parecido, a lista sai da frente.
      const rows = list(page).locator('[data-search-complete] button');
      await field(page).fill('car');
      await rows.first().waitFor();
      assert.deepEqual((await rows.allInnerTexts()).map((text) => text.trim()), ['Bolo caro']);
      assert.equal(await list(page).locator('.search-categories').isVisible(), false);
      await field(page).fill('bel');
      await rows.filter({ hasText: 'beleza' }).click();
      await list(page).waitFor({ state: 'detached' });
      assert.equal(await pressed(page), 'beleza');
      await field(page).click();
      await field(page).fill('xyz');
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

    // Como no Início: escrever não mexe na loja; enviar abre a tela de resultados, e a seta volta.
    for (const width of [1366, 390]) {
      const found = await open('produtos.html', width);
      await ready(found.page);
      const title = found.page.locator('[data-store-title]');
      const back = found.page.locator('[data-store-back]');
      await field(found.page).fill('bolo');
      await found.page.waitForTimeout(700);
      assert.equal(await title.textContent(), 'Chegaram agora', 'escrever não filtra a loja');
      await field(found.page).press('Enter');
      await found.page.waitForURL(/produtos\.html\?q=bolo/);
      await back.waitFor();
      const [arrow, head] = [await back.boundingBox(), await title.boundingBox()];
      assert.ok(head.x > arrow.x + arrow.width && Math.abs((head.y + head.height / 2) - (arrow.y + arrow.height / 2)) < 12, 'seta na linha do título');
      await found.page.waitForFunction(() => document.querySelector('[data-store-title]').textContent === 'Resultados para “bolo”');
      assert.equal(await field(found.page).inputValue(), 'bolo');
      assert.match(await found.page.locator('[data-store-status]').textContent(), /^\d+ resultados?$/);
      assert.equal(await found.page.locator('.store-tabs').isVisible() || await found.page.locator('.store__categories').isVisible(), false, 'só os resultados');
      // As mesmas letras da tela de resultados do Início.
      const letters = (locator) => locator.evaluate((node) => { const c = getComputedStyle(node); return [c.fontSize, c.fontWeight]; });
      const [size] = await letters(title);
      assert.ok(Math.abs(parseFloat(size) - (width === 390 ? 16 : 27.32)) < 0.1, 'título ' + size);
      assert.deepEqual(await letters(found.page.locator('[data-store-status]')), width === 390 ? ['12.16px', '600'] : ['16px', '400']);
      assert.deepEqual((await letters(found.page.locator('[data-store-status] strong'))).slice(1), ['800']);
      await back.click();
      await found.page.waitForURL((url) => !url.search.includes('q='));
      await found.page.locator('.store-tabs').waitFor();
      assert.equal(await back.count(), 0);
      assert.deepEqual(found.errors, []);
      await found.context.close();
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
    await field(page).fill('bolo ba');
    await list(page).locator('[data-search-complete] button').filter({ hasText: 'Bolo barato' }).click();
    await list(page).waitFor({ state: 'detached' });
    assert.equal(await field(page).inputValue(), 'Bolo barato');
    await field(page).click();
    await term(page, 'torta');
    await list(page).waitFor({ state: 'detached' });
    await field(page).click();
    await list(page).getByText('torta', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    await context.close();

    // Celular: microfone e filtro no campo; falar já busca, com os resultados logo embaixo.
    const phone = await open('produtos.html', 390);
    await phone.context.addInitScript(() => { window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { this.onresult({ results: [[{ transcript: 'bolo.' }]] }); this.onend(); } stop() {} }; });
    await phone.page.reload();
    await ready(phone.page);
    const names = () => phone.page.locator('[data-store-list] .profile-products__link').allInnerTexts().then((texts) => texts.map((text) => text.match(/Bolo (caro|barato)/)?.[1]));
    const mic = phone.page.locator('.store__search-voice');
    const sliders = phone.page.locator('[data-store-filter]');
    assert.equal(await mic.isVisible() && await sliders.isVisible(), true, 'microfone e filtro no campo');
    assert.equal(await sliders.evaluate((node) => getComputedStyle(node).backgroundColor), 'rgb(220, 251, 241)', 'filtro verde, como o do Início');
    await mic.click();
    await phone.page.waitForFunction(() => document.querySelector('[data-store-title]').textContent === 'Resultados para “bolo”');
    assert.equal(await field(phone.page).inputValue(), 'bolo');
    assert.equal(await list(phone.page).count(), 0, 'com texto, a tela de categorias sai');
    assert.equal(await phone.page.locator('.store-tabs').isVisible() || await phone.page.locator('.store__categories').isVisible(), false, 'resultados logo embaixo do campo');
    await phone.page.locator('[data-store-back]').click();
    await phone.page.locator('.store-tabs').waitFor();
    if (await list(phone.page).count()) await phone.page.locator('.store-find__back').click();
    await sliders.click();
    const dialog = phone.page.locator('dialog[data-filter-sheet]');
    const order = dialog.locator('.ui-select').filter({ has: phone.page.locator('select[name="order"]') });
    await order.locator('.ui-select__trigger').click();
    await order.getByRole('button', { name: 'Menor preço' }).click();
    assert.equal(await dialog.locator('.ui-select__trigger').count(), 5, 'listas do mesmo tipo das de Resultados');
    assert.deepEqual(await dialog.locator('.filter-sheet__chip').allInnerTexts(), ['comidas', 'beleza']);
    assert.deepEqual(await dialog.locator('select[name="city"] option').allInnerTexts(), ['Qualquer cidade', 'Salvador']);
    await dialog.getByRole('button', { name: 'Aplicar' }).click();
    await phone.page.waitForFunction(() => document.querySelector('[data-store-filter]').getAttribute('aria-pressed') === 'true');
    await phone.page.waitForTimeout(300);
    assert.equal(await sliders.evaluate((node) => getComputedStyle(node).backgroundColor), 'rgb(8, 121, 109)', 'filtro ligado fica com o verde cheio');
    assert.deepEqual(await names(), ['barato', 'caro'], 'menor preço primeiro');
    await sliders.click();
    await dialog.locator('select[name="ways"]').selectOption('offers_delivery', { force: true });
    await dialog.getByRole('button', { name: 'Aplicar' }).click();
    await phone.page.waitForTimeout(300);
    assert.deepEqual(await names(), ['caro'], 'só quem entrega');
    await sliders.click();
    await dialog.getByRole('button', { name: 'Limpar' }).click();
    await phone.page.waitForTimeout(300);
    assert.equal((await names()).length, 2);
    await sliders.click();
    await dialog.locator('.filter-sheet__chip', { hasText: 'beleza' }).click();
    await dialog.getByRole('button', { name: 'Aplicar' }).click();
    await phone.page.waitForTimeout(300);
    assert.equal((await names()).length, 0, 'categoria escolhida no filtro');
    await sliders.click();
    await dialog.getByRole('button', { name: 'Limpar' }).click();
    await phone.page.waitForTimeout(300);
    assert.equal((await names()).length, 2);
    assert.equal(await sliders.getAttribute('aria-pressed'), 'false');
    assert.deepEqual(phone.errors, []);
    await phone.context.close();
    const wide = await open('produtos.html', 1366);
    await ready(wide.page);
    assert.equal(await wide.page.locator('[data-store-filter]').isVisible(), false, 'o filtro é só do celular');
    await wide.context.close();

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
