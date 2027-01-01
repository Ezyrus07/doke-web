'use strict';
// Busca aberta (recentes, pedir de novo, sugestões), no celular e no computador.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const ME = '11111111-1111-4111-8111-111111111111';
const PEER = '22222222-2222-4222-8222-222222222222';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
const PANEL = '[data-search-panel]';
const FIELD = '#doke-shell-search-input';

const open = async (browser, origin, { width = 390, user = null, tables = {}, broken = [], services = [], searchFails = false, ai = null } = {}) => {
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  await page.route('**/*', (route) => (route.request().url().startsWith(origin) ? route.continue() : route.abort()));
  await page.addInitScript(() => localStorage.setItem('doke.search.history', JSON.stringify(['Encanador', 'Pintura de sala'])));
  await page.goto(`${origin}/inicio.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.KontratSearchPanel && window.DokeSearchData);
  await page.evaluate(({ user, tables, broken, services, searchFails, ai }) => {
    window.__told = [];
    document.querySelectorAll('[data-doke-document-preloader]').forEach((node) => node.remove());
    window.DokeSupabase = { getClient: () => ({
      functions: { invoke: async (name, { body }) => {
        window.__told.push({ name, ...body });
        const reply = ai?.[window.__told.length - 1];
        if (reply === 'limit') return { data: null, error: { context: { status: 429 } } };
        return reply ? { data: reply, error: null } : { data: null, error: new Error('IA fora do ar') };
      } },
      auth: { getSession: async () => ({ data: { session: user ? { user: { id: user } } : null } }) },
      from: (table) => {
        const tests = [];
        const query = {
          select: () => query, order: () => query, limit: () => query,
          eq: (column, value) => { tests.push((row) => row[column] === value); return query; },
          in: (column, values) => { tests.push((row) => values.includes(row[column])); return query; },
          then: (resolve) => resolve(broken.includes(table) ? { data: null, error: new Error('sem rede') }
            : { data: (tables[table] || []).filter((row) => tests.every((test) => test(row))), error: null }),
        };
        return query;
      },
    }) };
    window.Doke = window.Doke || {};
    window.Doke.repositories = { ...window.Doke.repositories, search: {} };
    window.__asked = [];
    let failures = searchFails === 'once' ? 1 : 0;
    window.Doke.services = { ...window.Doke.services, search: { queryPage: async (request) => {
      window.__asked.push(request);
      if (searchFails === true || failures-- > 0) throw new Error('sem rede');
      const size = request.pageSize || services.length;
      const start = Number(request.cursor || 0);
      const items = services.filter((item) => (!request.availableToday || item.today) && (!request.minRating || item.rating >= request.minRating) && (!request.city || item.city === request.city)).slice(start, start + size);
      return { items };
    } } };
  }, { user, tables, broken, services, searchFails, ai });
  return page;
};

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    return fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    // Celular, visitante: tocar na busca abre; voltar fecha.
    let page = await open(browser, origin);
    assert.ok(!(await page.isVisible(PANEL)), 'fechada antes de tocar');
    await page.click(FIELD);
    await page.waitForSelector(PANEL, { state: 'visible' });
    assert.ok((await page.textContent(PANEL)).includes('Pintura de sala'), 'mostra o que foi procurado');
    assert.ok((await page.textContent(PANEL)).includes('Serviços'));
    // Categorias com desenho, três por linha, cada uma levando ao filtro que os anúncios usam.
    const grid = (selector) => page.$$eval(selector + ' .search-categories__item', async (links) => Promise.all(links.map(async (link) => {
      const image = link.querySelector('img');
      image.loading = 'eager';
      await image.decode();
      const box = link.getBoundingClientRect();
      return { name: link.textContent.trim(), href: link.getAttribute('href'), drawn: image.naturalWidth > 0, x: Math.round(box.x), y: Math.round(box.y), tall: box.height >= 64 };
    })));
    const phone = await grid(PANEL);
    assert.strictEqual(phone.length, 9);
    assert.ok(phone.every((item) => item.drawn && item.tall), JSON.stringify(phone));
    assert.strictEqual(new Set(phone.map((item) => item.x)).size, 3, 'três por linha');
    const form = fs.readFileSync(path.join(root, 'anunciar-servico.html'), 'utf8');
    const rail = fs.readFileSync(path.join(root, 'inicio.html'), 'utf8').match(/class="home-catégory" href="[^"]+"/g).map((found) => found.split('href="')[1].slice(0, -1));
    phone.forEach((item) => assert.ok(form.includes('<option value="' + item.href.split('category=')[1] + '">'), 'categoria de anúncio: ' + item.href));
    assert.deepStrictEqual(rail.slice().sort(), phone.map((item) => item.href).sort(), 'a fileira do Início leva aos mesmos filtros');
    // A fileira do Início usa os mesmos desenhos.
    const drawings = await page.$$eval('.home-catégory', async (links) => Promise.all(links.map(async (link) => {
      const image = link.querySelector('.home-catégory__icon img');
      if (!image) return '';
      image.loading = 'eager';
      await image.decode();
      return link.getAttribute('href') + ' ' + image.getAttribute('src').split('?')[0];
    })));
    const listed = await page.$$eval(PANEL + ' .search-categories__item', (links) => links.map((link) => link.getAttribute('href') + ' ' + link.querySelector('img').getAttribute('src').split('?')[0]));
    assert.deepStrictEqual(drawings.slice().sort(), listed.sort());
    assert.ok(!(await page.isVisible(`${PANEL} [data-search-again]`)), 'visitante não tem pedir de novo');
    assert.ok(await page.isVisible('[data-search-guide-open]'), 'o símbolo do guia aparece com a busca aberta');
    assert.ok(!(await page.isVisible('[data-shell-filter]')), 'o filtro dá lugar ao guia');
    assert.strictEqual(await page.$eval('form[data-shell-search] [data-search-guide-open] path', (path) => getComputedStyle(path).stroke), 'none', 'sem contorno azul por cima do roxo');
    await page.click('[data-search-panel-close]');
    assert.ok(!(await page.isVisible(PANEL)), 'voltar fecha');
    assert.ok(await page.isVisible('[data-search-guide-open]'), 'fechada, a busca continua com o guia');
    await page.click(FIELD);
    await page.click(`${PANEL} [data-search-clear-history]`);
    assert.ok(!(await page.textContent(PANEL)).includes('Pintura de sala'), 'limpar apaga os recentes');
    await page.click(`${PANEL} a[href$="category=Elétrica"]`);
    await page.waitForURL(/resultados\.html\?category=El/);
    assert.deepStrictEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('doke.search.history'))), ['Eletricista'], 'tocar num desenho de serviço também fica nos recentes');
    await page.close();

    // Celular, Resultados: o mesmo campo e a mesma tela, direto e vindo do Início. A página atrás fica parada.
    for (const way of ['direto', 'navegando']) {
      page = await browser.newPage({ viewport: { width: 390, height: 800 } });
      await page.route('**/*', (route) => (route.request().url().startsWith(origin) ? route.continue() : route.abort()));
      await page.addInitScript(() => localStorage.setItem('doke.search.history', JSON.stringify(['Encanador'])));
      await page.goto(origin + (way === 'direto' ? '/resultados.html?q=pintor' : '/inicio.html'), { waitUntil: 'load' });
      if (way === 'navegando') {
        await page.waitForFunction(() => window.DokeNavigate);
        await page.evaluate(() => window.DokeNavigate('resultados.html?q=pintor'));
        await page.waitForURL(/resultados\.html/);
      }
      await page.waitForSelector(FIELD, { state: 'visible' });
      await page.waitForFunction(() => window.KontratSearchPanel);
      await page.evaluate(() => document.querySelectorAll('[data-doke-document-preloader]').forEach((node) => node.remove()));
      assert.strictEqual(await page.locator('[data-shell-search-trigger]:visible').count(), 0, way + ': uma busca só no topo');
      await page.click(FIELD);
      await page.waitForSelector(PANEL, { state: 'visible' });
      assert.ok((await page.textContent(PANEL)).includes('Encanador'), way + ': recentes');
      assert.strictEqual(await page.locator(PANEL + ' .search-categories__item').count(), 9, way + ': categorias');
      assert.strictEqual(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY), 'hidden', way + ': a página atrás não rola');
      const row = page.locator(PANEL + ' [data-search-guide-open]');
      assert.strictEqual((await row.textContent()).trim(), 'Não sabe o nome? Conte o problema', way + ': o guia escrito por extenso');
      await row.click();
      assert.strictEqual(await page.getAttribute('form[data-shell-search] [data-search-guide-open]', 'aria-pressed'), 'true', way + ': a linha liga a IA no campo');
      await page.fill('#doke-shell-search-input', 'meu chuveiro quebrou');
      await page.press('#doke-shell-search-input', 'Enter');
      await page.waitForURL(/ia\.html/);
      await page.waitForSelector('[data-ai-input]');
      assert.strictEqual(await page.locator('[data-search-panel]:visible').count(), 0, way + ': a busca aberta ficou para trás');
      await page.close();
    }

    // Celular: o filtro do Início abre a janela na própria tela; Aplicar leva a Resultados já filtrado.
    for (const way of ['direto', 'navegando']) {
      page = await browser.newPage({ viewport: { width: 390, height: 800 } });
      await page.route('**/*', (route) => (route.request().url().startsWith(origin) ? route.continue() : route.abort()));
      await page.goto(origin + (way === 'direto' ? '/inicio.html' : '/resultados.html'), { waitUntil: 'load' });
      await page.waitForFunction(() => window.DokeNavigate);
      if (way === 'navegando') await page.evaluate(() => window.DokeNavigate('inicio.html'));
      await page.waitForURL(/inicio\.html/);
      await page.waitForFunction(() => window.KontratHomeFilterWindow);
      await page.evaluate(() => document.querySelectorAll('[data-doke-document-preloader]').forEach((node) => node.remove()));
      await page.click('[data-shell-filter]:visible');
      const sheet = page.locator('dialog[data-filter-sheet]');
      await sheet.waitFor({ state: 'visible' });
      assert.match(page.url(), /inicio\.html/, way + ': a janela abre sem trocar de página');
      assert.strictEqual(await sheet.locator('.filter-sheet__chip').count(), await page.evaluate(() => (window.DokeSearchData.categories || window.DokeSearchData['catégories']).length));
      assert.strictEqual(await sheet.locator('.ui-select__trigger').first().evaluate((node) => getComputedStyle(node).borderTopWidth), '0px', 'a lista tem o mesmo desenho da Loja');
      await sheet.getByRole('button', { name: 'Pintura' }).click();
      await sheet.getByRole('button', { name: 'Limpar' }).click();
      assert.strictEqual(await sheet.isVisible(), true, 'limpar no Início não sai da tela');
      assert.strictEqual(await sheet.locator('[aria-pressed="true"]').count(), 0);
      assert.strictEqual(await sheet.locator('.ui-select__trigger').first().evaluate((node) => getComputedStyle(node).borderTopWidth), '0px', 'a lista tem o mesmo desenho da Loja');
      await sheet.getByRole('button', { name: 'Pintura' }).click();
      await sheet.getByRole('button', { name: 'Frete' }).click();
      await sheet.getByText('Com garantia').click();
      await sheet.getByRole('button', { name: 'Aplicar' }).click();
      await page.waitForURL(/resultados\.html/);
      const params = new URL(page.url()).searchParams;
      assert.deepStrictEqual([params.getAll('categories'), params.get('guaranteed')], [['Pintura', 'Frete'], '1'], way);
      await page.waitForFunction(() => document.querySelectorAll('[data-results-category-list] input:checked').length === 2);
      await page.close();
    }

    // Pedir de novo: só o que a própria pessoa contratou e foi concluído.
    const tables = { orders: [
      { id: 'a', title: 'Troca de tomadas', status: 'completed', client_id: ME, professional_id: PEER, service_id: 'srv-1' },
      { id: 'b', title: 'Pedido de outra pessoa', status: 'completed', client_id: PEER, professional_id: ME, service_id: 'srv-2' },
      { id: 'c', title: 'Ainda em andamento', status: 'in_progress', client_id: ME, professional_id: PEER, service_id: 'srv-3' },
    ], product_orders: [
      { id: 'p1', buyer_id: ME, received_at: '2026-12-01', refunded_at: null },
      { id: 'p2', buyer_id: ME, received_at: null, refunded_at: null },
      { id: 'p3', buyer_id: PEER, received_at: '2026-12-01', refunded_at: null },
    ], product_order_items: [
      { order_id: 'p1', product_id: 'prod-1', name: 'Bolo de pote' },
      { order_id: 'p2', product_id: 'prod-2', name: 'Ainda não recebido' },
      { order_id: 'p3', product_id: 'prod-3', name: 'Compra de outra pessoa' },
    ] };
    page = await open(browser, origin, { user: ME, tables });
    await page.click(FIELD);
    await page.waitForSelector(`${PANEL} [data-search-again] a`);
    const again = await page.$$eval(`${PANEL} [data-search-again] a`, (links) => links.map((link) => [link.textContent.trim(), link.getAttribute('href')]));
    assert.deepStrictEqual(again, [['Troca de tomadas', 'detalhe-anuncio.html?id=srv-1&orcamento=1'], ['Bolo de pote', 'produto.html?id=prod-1']]);
    await page.close();

    // Falha ao ler os pedidos não derruba a busca.
    page = await open(browser, origin, { user: ME, tables, broken: ['orders', 'product_orders'] });
    await page.click(FIELD);
    await page.waitForTimeout(300);
    assert.ok(await page.isVisible(PANEL));
    assert.ok(!(await page.isVisible(`${PANEL} [data-search-again]`)));

    // Chegando ao início por navegação interna, a busca abre do mesmo jeito.
    page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    await page.route('**/*', (route) => (route.request().url().startsWith(origin) ? route.continue() : route.abort()));
    await page.goto(`${origin}/ajuda.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.DokeNavigate);
    await page.evaluate(() => window.DokeNavigate('inicio.html'));
    await page.waitForFunction(() => window.KontratSearchPanel);
    await page.click(FIELD);
    await page.waitForSelector(PANEL, { state: 'visible' });
    assert.ok(await page.isVisible('[data-search-guide-open]'), 'navegação interna traz o guia');
    await page.close();

    // Computador: o símbolo fica no campo antes mesmo de tocar, em roxo e azul.
    page = await open(browser, origin, { width: 1280 });
    assert.ok(await page.isVisible('[data-search-guide-open]'), 'visível antes de tocar no campo');
    assert.deepStrictEqual(await page.$$eval('[data-searchbox] .search-guide-open stop', (stops) => stops.map((stop) => stop.getAttribute('stop-color'))), ['#2563eb', '#7c3aed']);
    await page.click('#main-site-search');
    await page.waitForSelector('#main-search-dropdown', { state: 'visible' });
    assert.ok(await page.isVisible('[data-search-guide-open]'));
    assert.ok(!(await page.isVisible(PANEL)), 'no computador não há tela cheia');
    const wide = await page.$$eval('#main-search-dropdown .search-categories__item', (links) => links.map((link) => Math.round(link.getBoundingClientRect().y)));
    assert.deepStrictEqual([wide.length, new Set(wide).size], [9, 1], 'no computador, uma fileira só');
    await page.fill('#main-site-search', 'pin');
    assert.ok(!(await page.isVisible('#main-search-dropdown [data-search-categories]')), 'digitando, saem da frente');
    // Quem nunca buscou também vê as categorias.
    await page.fill('#main-site-search', '');
    await page.evaluate(() => { window.DokeSearchData.saveSearchHistory([]); document.querySelector('#main-site-search').blur(); document.body.click(); });
    await page.click('#main-site-search');
    await page.waitForSelector('#main-search-dropdown [data-search-categories]', { state: 'visible' });
    await page.click('#main-search-dropdown [data-search-guide-open]');
    await page.fill('#main-site-search', 'meu chuveiro quebrou');
    await page.press('#main-site-search', 'Enter');
    await page.waitForURL(/ia\.html/);
    await page.close();

    // Enquanto os usuários carregam: título da aba certa e o desenho dos cartões no lugar.
    page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.route('**/*', (route) => (route.request().url().startsWith(origin) ? route.continue() : route.abort()));
    await page.addInitScript(() => Object.defineProperty(window, 'DokeFollowsRepository', { get: () => ({ searchProfessionals: () => new Promise(() => {}) }), set: () => {} }));
    await page.goto(`${origin}/resultados.html?q=limpeza`, { waitUntil: 'load' });
    await page.click('label:has(input[name="searchType"][value="users"])', { timeout: 20000 });
    // Sem banco no teste, os anúncios terminam em erro; a área fica aberta como quando eles carregam.
    await page.evaluate(() => { document.querySelector('[data-results-layout]').hidden = false; });
    await page.waitForSelector('[data-results-grid] .professional-showcase-card[aria-hidden="true"]', { timeout: 10000 });
    assert.strictEqual((await page.textContent('[data-results-title]')).trim(), 'Usuários para "limpeza"');
    await page.close();

    // Quadrados das categorias grandes o bastante para tocar com folga.
    for (const [width, size] of [[390, 64], [1280, 82]]) {
      page = await open(browser, origin, { width });
      assert.strictEqual(await page.$eval('.home-catégory__icon', (node) => Math.round(node.getBoundingClientRect().width)), size, 'categoria em ' + width);
      await page.close();
    }

    // A etiqueta da categoria escolhida leva o desenho dela.
    page = await open(browser, origin, { width: 1280 });
    await page.goto(`${origin}/resultados.html?category=${encodeURIComponent('Elétrica')}`, { waitUntil: 'load' });
    await page.waitForSelector('.results-active-chip[data-filter-key="categories"] img', { state: 'attached', timeout: 20000 });
    assert.ok((await page.getAttribute('.results-active-chip[data-filter-key="categories"] img', 'src')).includes('categorias/eletrica.webp'));
    await page.close();

    // A lista do computador só tem o que serve: sem etiqueta em cada linha nem botões soltos.
    page = await open(browser, origin, { width: 1280 });
    await page.click('#main-site-search');
    await page.fill('#main-site-search', 'pin');
    await page.waitForSelector('#main-search-dropdown [data-search-results-list] .search-suggestion');
    assert.strictEqual(await page.locator('#main-search-dropdown :is(.search-refine-chip, .search-suggestion__badge)').count(), 0);
    await page.close();

    // Fora da IA, o microfone do computador faz a busca comum.
    page = await open(browser, origin, { width: 1280 });
    await page.evaluate(() => {
      window.SpeechRecognition = class {
        start() { window.__ouvindo = this; }
        stop() { this.onend(); }
        abort() { this.onend(); }
      };
    });
    await page.click('#main-site-search');
    const mic = page.locator('[data-searchbox] .search-voice');
    await mic.click();
    await page.evaluate(() => window.__ouvindo.onresult({ results: [[{ transcript: 'pintor' }]] }));
    await mic.click();
    await page.waitForURL(/resultados\.html\?q=pintor/);
    await page.close();

    // Navegador sem reconhecimento de fala: o microfone nem aparece.
    page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.addInitScript(() => { window.SpeechRecognition = undefined; window.webkitSpeechRecognition = undefined; });
    await page.route('**/*', (route) => (route.request().url().startsWith(origin) ? route.continue() : route.abort()));
    await page.goto(origin + '/inicio.html', { waitUntil: 'load' });
    await page.waitForSelector('[data-searchbox] .search-guide-open');
    assert.strictEqual(await page.locator('.search-voice').count(), 0);
    await page.close();
    // Escrevendo no celular, as sugestões completam a palavra; tocar numa delas procura.
    page = await open(browser, origin, { width: 390 });
    await page.click('#doke-shell-search-input');
    // A estrela da linha do guia aparece: o degradê dela é só dela.
    const ids = await page.evaluate(() => [...document.querySelectorAll('.search-panel__guide linearGradient')].map((item) => item.id));
    assert.strictEqual(new Set(ids).size, ids.length, 'degradês repetidos: ' + ids);
    await page.fill('#doke-shell-search-input', 'enca');
    const row = page.locator('[data-search-panel] [data-search-complete] button');
    assert.deepStrictEqual((await row.allTextContents()).map((text) => text.trim()), ['Encanador']);
    assert.strictEqual(await page.locator('[data-search-panel] .search-categories').isVisible(), false, 'as categorias saem da frente das sugestões');
    await page.fill('#doke-shell-search-input', '');
    assert.strictEqual(await page.locator('[data-search-panel] .search-categories').isVisible(), true);
    await page.fill('#doke-shell-search-input', 'enca');
    await row.click();
    await page.waitForURL(/resultados\.html\?q=encanador/i);
    await page.close();

    console.log('search panel: ok');
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections();
  }
})().catch((error) => { console.error(error.message || error); process.exit(1); });
