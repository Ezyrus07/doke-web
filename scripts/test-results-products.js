'use strict';
// Busca de Produtos usa a mesma tela de resultados do Início, com filtros próprios.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.webp': 'image/webp' };
const settings = fs.readFileSync(path.join(ROOT, 'scripts/test-settings-address.js'), 'utf8').replace(/\r\n/g, '\n');
const fake = new Function('return (' + settings.slice(settings.indexOf('const fake = ') + 13, settings.indexOf('\nconst saved = ')).trim().replace(/;$/, '') + ')')();
const ME = '11111111-1111-4111-8111-111111111111';
const store = new Function('return (' + String(fake).replace('user_profiles:',
  "product_categories: ['comidas', 'beleza'].map((id) => ({ id, name: id })), products: ['Bolo caro:900:true:sale:comidas', 'Bolo barato:100:false:sale:beleza', 'Bolo forma:0:false:rent:comidas'].map((line) => { const [name, price, ships, mode, category] = line.split(':'); return { id: name, seller_id: me, category_id: category, name, state: 'BA', city: 'Salvador', mode, rental_day_cents: mode === 'rent' ? 500 : null, review_status: 'approved', paused: false, offers_pickup: true, offers_delivery: ships === 'true', discount_percent: 0, product_variants: [{ id: name, price_cents: Number(price), stock: 5, sort_order: 0 }], product_media: [] }; }), user_profiles:") + ')')();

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
    for (const [width, arrive] of [[390, 'direto'], [1366, 'por dentro']]) {
      const context = await browser.newContext({ viewport: { width, height: 800 } });
      await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
      await context.addInitScript(store, { me: ME, logged: true });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      const names = () => page.locator('.results-grid .store-card strong').allTextContents().then((list) => list.sort());
      const shows = (expected) => page.waitForFunction((text) => [...document.querySelectorAll('.results-grid .store-card strong')].map((n) => n.textContent).sort().join() === text, expected.join(), { timeout: 15000 });
      if (arrive === 'direto') await page.goto(base + '/resultados.html?area=produtos&q=bolo');
      else {
        await page.goto(base + '/produtos.html');
        await page.waitForFunction(() => document.querySelectorAll('.store__category').length === 3);
        await page.evaluate(() => document.querySelector('.doke-document-preloader')?.remove());
        await page.locator('[data-store-search]').fill('bolo');
        await page.locator('[data-store-search]').press('Enter');
        await page.waitForURL(/resultados\.html\?.*area=produtos/);
      }
      // Vindo da Loja ou direto, a busca olha venda e aluguel juntos.
      await shows(['Bolo barato', 'Bolo caro', 'Bolo forma']);
      await page.evaluate(() => document.querySelector('.doke-document-preloader')?.remove());
      // O menu marca Produtos, não Início.
      const current = width === 390 ? '.doke-mobile-bottom-nav [aria-current="page"]' : '.sidebar .nav-link[aria-current="page"]';
      await page.waitForFunction((selector) => document.querySelector(selector), current, { timeout: 8000 });
      assert.deepEqual(await page.locator(current).evaluateAll((list) => [...new Set(list.map((n) => n.getAttribute('href').replace(/^.*\//, '')))]), ['produtos.html'], String(width));
      // Os cartões aparecem de verdade, sem o aviso das publicações.
      const first = page.locator('.results-grid .store-card').first();
      await first.waitFor({ state: 'visible', timeout: 8000 }).catch(async () => { throw new Error('cartão escondido: ' + await first.evaluate((node) => { const chain = []; for (let e = node; e; e = e.parentElement) { const c = getComputedStyle(e); if (c.display === 'none' || c.visibility === 'hidden' || c.opacity === '0' || e.hidden || !e.getBoundingClientRect().height) chain.push([e.tagName, String(e.className).slice(0, 70), c.display, c.visibility, c.opacity, e.hidden, Math.round(e.getBoundingClientRect().height)].join()); } return chain.join(' | '); })); });
      assert.equal(await page.getByText('Amostra das publicações').isVisible(), false);
      assert.match(await page.locator('[data-results-title]').textContent(), /bolo/);
      assert.equal((await page.locator('[data-results-count]').textContent()).trim(), '3');
      assert.deepEqual((await page.locator('.search-scope__option .doke-tab-pill').allTextContents()).map((t) => t.trim()), ['Produtos', 'Workers', 'Publicações', 'Usuários']);

      // Filtros próprios de produtos; os de serviço somem.
      if (width < 961) await page.locator('[data-results-filters-open]:visible, [data-shell-filter]:visible').first().click();
      const filters = page.locator('[data-results-product-filters]');
      await filters.waitFor();
      assert.equal(await page.locator('[name="guaranteed"]').isVisible(), false);
      const apply = async (name, value) => {
        await page.evaluate(([field, next]) => {
          const all = [...document.querySelectorAll('[data-results-filters-form] [name="' + field + '"]')];
          const control = field === 'productCategory' ? all.find((item) => item.value === next) || all.find((item) => item.checked) : all[0];
          if (field === 'productCategory') control.click();
          else if (control.type === 'checkbox') control.checked = next; else control.value = next;
          control.dispatchEvent(new Event('change', { bubbles: true }));
          control.form.requestSubmit();
        }, [name, value]);
      };
      await apply('productMode', 'rent');
      await shows(['Bolo forma']);
      await apply('productMode', '');
      // Categoria em botões, como no Início; uma por vez.
      assert.equal(await page.locator('[data-results-product-filters] .results-category-chip').count(), 2);
      await apply('productCategory', 'beleza');
      await shows(['Bolo barato']);
      // A escolhida aparece acima com o desenho e o ×, como no Início.
      const chosen = page.locator('[data-results-product-chip] .results-active-chip--removable');
      await chosen.waitFor({ state: 'attached' });
      assert.match(await chosen.textContent(), /beleza.*×/);
      assert.match(await chosen.locator('img').getAttribute('src'), /categorias\/produtos\/beleza\.webp/);
      await apply('productCategory', '');
      assert.equal(await page.locator('[data-results-product-chip] a').count(), 0);
      await apply('productDelivery', true);
      await shows(['Bolo caro']);
      await apply('productDelivery', false);
      await apply('productOrder', 'low');
      await page.waitForFunction(() => document.querySelector('.results-grid .store-card strong')?.textContent === 'Bolo barato');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      assert.equal((await names()).length, 3);
      // O tamanho é o da loja: dois por linha no celular.
      assert.ok((await page.locator('.results-grid .store-card').first().boundingBox()).width < (width === 390 ? 200 : 320));
      assert.deepEqual(errors, []);
      await context.close();
    }
    // Nas abas Workers e Publicações da busca de Produtos vêm só as publicações de produto.
    {
      const tabs = await browser.newContext({ viewport: { width: 1366, height: 800 } });
      await tabs.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
      await tabs.addInitScript(() => {
        window.__asked = [];
        Object.defineProperty(window, 'KontratPublications', { configurable: true, set(api) {
          Object.defineProperty(window, 'KontratPublications', { configurable: true, value: { ...api, load: async (limit, id, filter) => { window.__asked.push(filter); return []; } } });
        } });
      });
      for (const [address, products] of [['resultados.html?area=produtos&q=bolo', true], ['resultados.html?q=pintura', false]]) {
        const tab = await tabs.newPage();
        await tab.goto(base + '/' + address);
        for (const name of ['Workers', 'Publicações']) {
          const before = await tab.evaluate(() => window.__asked.length);
          await tab.locator('.search-scope__option .doke-tab-pill:visible', { hasText: name }).first().click();
          await tab.waitForFunction((count) => window.__asked.length > count, before, { timeout: 12000 });
          assert.strictEqual(Boolean(await tab.evaluate(() => window.__asked.at(-1).products)), products, address + ' ' + name);
        }
        await tab.close();
      }
      await tabs.close();
    }

    // Sem nada e sem filtro, o texto não fala em filtros; com filtro, oferece limpar.
    {
      const empty = await browser.newContext({ viewport: { width: 390, height: 800 } });
      await empty.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
      await empty.addInitScript(store, { me: ME, logged: false });
      const tab = await empty.newPage();
      const title = () => tab.locator('[data-results-empty-title]').textContent().then((text) => text.trim());
      await tab.goto(base + '/resultados.html?area=produtos&categoria=limpeza&q=bolo');
      await tab.locator('[data-results-inline-empty], [data-results-empty-title]').first().waitFor({ state: 'attached' });
      await tab.goto(base + '/resultados.html?area=produtos&retirada=1&entrega=1&modo=rent');
      await tab.waitForFunction(() => document.querySelector('[data-results-count]')?.textContent.trim() === '0', null, { timeout: 12000 });
      assert.equal(await title(), 'Nenhum resultado com estes filtros.');
      assert.equal(await tab.locator('[data-results-empty-reset]').evaluate((node) => node.hidden), false);
      await tab.goto(base + '/resultados.html?area=produtos&q=bolo');
      await tab.evaluate(() => { window.KontratStoreCard.onSale = () => { const q = { eq: () => q, ilike: () => q, order: () => q, limit: async () => ({ data: [], error: null }) }; return q; }; document.querySelector('[data-results-filters-form]').requestSubmit(); });
      await tab.waitForFunction(() => document.querySelector('[data-results-empty-title]')?.textContent.trim() === 'Nenhum item com essas palavras.', null, { timeout: 12000 });
      assert.equal(await tab.locator('[data-results-empty-reset]').evaluate((node) => node.hidden), true);
      // Categoria sem nenhum item: diz qual, sem falar em filtros.
      await tab.goto(base + '/resultados.html?area=produtos&categoria=beleza&semnada=1');
      await tab.waitForFunction(() => document.querySelector('[data-results-count]')?.textContent.trim() !== '', null, { timeout: 12000 });
      await tab.evaluate(() => { window.KontratStoreCard.onSale = () => { const q = { eq: () => q, ilike: () => q, order: () => q, limit: async () => ({ data: [], error: null }) }; return q; }; document.querySelector('[data-results-filters-form]').requestSubmit(); });
      await tab.waitForFunction(() => document.querySelector('[data-results-empty-title]')?.textContent.trim() === 'Ainda não há itens de beleza.', null, { timeout: 12000 });
      assert.equal((await tab.locator('[data-results-description]').textContent()).trim(), '');
      assert.equal(await tab.locator('[data-results-empty-reset]').evaluate((node) => node.hidden), true);
      await empty.close();
    }

    // Enquanto carrega, a busca de Produtos desenha cartão de produto, na abertura e numa nova busca.
    for (const [address, products] of [['resultados.html?area=produtos&q=bolo', true], ['resultados.html?area=produtos&q=bolo&type=products', true], ['resultados.html?q=pintura', false]]) {
      const early = await browser.newContext({ viewport: { width: 390, height: 800 } });
      // Sem os scripts adiados, fica só o que aparece na abertura.
      await early.route('**/*', (route) => route.request().url().startsWith(base) && !/search-results\.js|page-hydration\.js/.test(route.request().url()) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
      const tab = await early.newPage();
      await tab.goto(base + '/' + address);
      const drawn = await tab.evaluate(() => {
        const shown = (card) => card.offsetParent !== null || card.getClientRects().length > 0;
        const all = (selector) => [...document.querySelectorAll('[data-results-hydration-skeleton] ' + selector)].filter(shown);
        const first = all('.store-skeleton__card')[0];
        return { products: all('.store-skeleton__card').length, ads: all('.results-hydration-skeleton__card').length, width: first?.getBoundingClientRect().width };
      });
      if (products) {
        assert.deepEqual([drawn.products > 0, drawn.ads], [true, 0], address + ' ' + JSON.stringify(drawn));
        assert.ok(drawn.width > 120 && drawn.width < 200, 'dois por linha: ' + drawn.width);
      } else assert.deepEqual([drawn.products, drawn.ads > 0], [0, true], address);
      await early.close();
    }

    // Os três botões da busca (lupa, microfone e IA) no Início e nos resultados.
    for (const [address, width] of [['inicio.html', 1366], ['resultados.html?q=pintura', 1366], ['inicio.html', 390], ['resultados.html?q=pintura', 390]]) {
      const shell = await browser.newContext({ viewport: { width, height: 800 } });
      await shell.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
      const tab = await shell.newPage();
      await tab.goto(base + '/' + address);
      const [star, mic, lens] = width === 390
        ? ['.doke-mobile-shell__search .search-guide-open', '.doke-mobile-shell__voice', '.doke-mobile-shell__search-button']
        : [':is([data-searchbox], [data-results-search-form]) .search-guide-open', ':is([data-searchbox], [data-results-search-form]) .search-voice', '.home-search-hero__button'];
      for (const selector of [star, mic, lens]) await tab.locator(selector).first().waitFor({ state: 'visible', timeout: 12000 }).catch(() => { throw new Error(address + ' ' + width + ' sem ' + selector); });
      const boxes = await Promise.all([star, mic, lens].map((selector) => tab.locator(selector).first().boundingBox()));
      assert.ok(boxes.every((box, i) => boxes.every((other, j) => i === j || box.x + box.width <= other.x + 1 || other.x + other.width <= box.x + 1)), 'um não cobre o outro: ' + JSON.stringify(boxes));
      await shell.close();
    }

    // O convite de quando nada é achado leva aos produtos.
    {
      const none = await browser.newContext({ viewport: { width: 390, height: 800 } });
      await none.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
      await none.addInitScript(store, { me: ME, logged: false });
      const tab = await none.newPage();
      await tab.goto(base + '/resultados.html?area=produtos&q=nadadisso');
      const explore = tab.locator('[data-results-explore]');
      await tab.waitForFunction(() => document.querySelector('[data-results-explore]')?.textContent.includes('produtos'), null, { timeout: 15000 });
      assert.deepEqual([(await explore.textContent()).trim(), await explore.getAttribute('href')], ['Explorar produtos', 'produtos.html']);
      await none.close();
    }

    // Escrevendo, a busca de Produtos sugere itens à venda e continua em Produtos.
    for (const width of [390, 1366]) {
      const typing = await browser.newContext({ viewport: { width, height: 800 } });
      await typing.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
      await typing.addInitScript(store, { me: ME, logged: false });
      const tab = await typing.newPage();
      await tab.goto(base + '/resultados.html?area=produtos&q=forma');
      await tab.waitForSelector('.results-grid .store-card', { timeout: 15000 });
      await tab.evaluate(() => document.querySelector('.doke-document-preloader')?.remove());
      const field = tab.locator(width === 390 ? '#doke-shell-search-input' : '[data-results-search-form] input:not([type="hidden"])').first();
      await field.click();
      await field.fill('');
      await field.pressSequentially('bolo ca');
      const rows = width === 390 ? '[data-search-panel] [data-search-complete] [data-search-term] span' : '[data-results-search-dropdown] .search-suggestion__label:visible';
      await tab.locator(rows, { hasText: 'Bolo caro' }).waitFor({ timeout: 8000 });
      assert.deepEqual(await tab.locator(rows).allTextContents(), ['Bolo caro'], String(width));
      assert.match(await field.getAttribute('placeholder'), /bolo/, String(width));
      // Com o campo vazio aparecem as categorias de produto, com o desenho da loja; serviço, nenhum.
      await field.fill('');
      await field.click();
      const drawings = tab.locator(width === 390 ? '[data-search-panel] .search-categories__item' : '[data-results-search-dropdown] .search-categories__item').filter({ visible: true });
      await drawings.first().waitFor({ timeout: 8000 });
      assert.deepEqual((await drawings.allTextContents()).map((text) => text.trim()), ['comidas', 'beleza'], String(width));
      assert.match(await drawings.first().locator('img').getAttribute('src'), /categorias\/produtos\/comidas\.webp/);
      await drawings.nth(1).click();
      await tab.waitForURL((url) => url.searchParams.get('categoria') === 'beleza' && url.searchParams.get('area') === 'produtos', { timeout: 8000 });
      await tab.waitForFunction(() => document.querySelector('[name="productCategory"]:checked')?.value === 'beleza', null, { timeout: 12000 });
      // Sem texto digitado, o título diz a categoria.
      await tab.waitForFunction(() => [...document.querySelectorAll('h1, h2')].some((node) => node.textContent === 'beleza'), null, { timeout: 12000 });
      await tab.goto(base + '/resultados.html?area=produtos&q=forma');
      await tab.waitForSelector('.results-grid .store-card', { timeout: 15000 });
      await tab.evaluate(() => document.querySelector('.doke-document-preloader')?.remove());
      await field.click();
      await field.fill('');
      await field.pressSequentially('bolo ca');
      await tab.locator(rows, { hasText: 'Bolo caro' }).waitFor({ timeout: 8000 });
      await tab.locator(rows).first().click();
      await tab.waitForURL((url) => url.searchParams.get('q') === 'Bolo caro', { timeout: 8000 });
      assert.equal(new URL(tab.url()).searchParams.get('area'), 'produtos', String(width));
      await typing.close();
    }

    // O % digitado é procurado como texto, não como curinga.
    const context = await browser.newContext();
    await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
    await context.addInitScript(store, { me: ME, logged: false });
    // Espia a consulta da loja quando ela é criada.
    await context.addInitScript(() => {
      window.__like = [];
      Object.defineProperty(window, 'KontratStoreCard', { configurable: true, set(card) {
        const onSale = (api) => { const query = card.onSale(api); const proxy = new Proxy(query, { get: (target, key) => key === 'ilike' ? (column, value) => { window.__like.push(value); target.ilike(column, value); return proxy; } : typeof target[key] === 'function' ? (...args) => { const out = target[key](...args); return out === target ? proxy : out; } : target[key] }); return proxy; };
        Object.defineProperty(window, 'KontratStoreCard', { configurable: true, writable: true, value: { ...card, onSale } });
      } });
    });
    const page = await context.newPage();
    await page.goto(base + '/resultados.html?area=produtos&q=50%25');
    await page.waitForFunction(() => window.__like.length, null, { timeout: 15000 });
    assert.equal(await page.evaluate(() => window.__like.at(-1)), '%50\\%%');
    await context.close();
    console.log('PASS resultados de produtos na mesma tela do Início');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
