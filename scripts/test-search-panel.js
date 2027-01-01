'use strict';
// Busca aberta (recentes, pedir de novo, sugestões) e o guia de perguntas, no celular e no computador.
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
const GUIDE = '[data-search-guide]';
// O campo é o mesmo da busca: com a IA ligada, é nele que se escreve.
const ASK = 'form.is-ai input';
const BACK = '[data-search-panel-close]';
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
    assert.ok(!(await page.isVisible('[data-search-guide-open]')));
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
      if (await page.evaluate(() => Boolean(window.KontratAI))) {
        assert.strictEqual((await row.textContent()).trim(), 'Não sabe o nome? Conte o problema', way + ': o guia escrito por extenso');
        await row.click();
      } else await page.click('[data-search-guide-open]:visible');
      await page.waitForSelector(GUIDE, { state: 'visible' });
      assert.strictEqual(await page.locator('dialog[open]').count(), 0, way + ': sem janela por cima');
      assert.strictEqual(await page.locator(PANEL + ' .search-categories').isVisible(), false, way + ': a conversa toma o lugar dos recentes e serviços');
      assert.strictEqual(await page.locator(ASK).count(), 1, way + ': escreve no mesmo campo');
      await page.click(BACK);
      assert.ok(await page.locator(PANEL + ' .search-categories').isVisible(), way + ': a seta volta para a busca');
      assert.strictEqual(await page.locator(GUIDE).count(), 0);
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

    // Guia: a pessoa descreve e recebe a sugestão.
    await page.click('[data-search-guide-open]');
    await page.waitForSelector(GUIDE, { state: 'visible' });
    const suggest = () => page.press(ASK, 'Enter');
    await suggest();
    assert.ok((await page.textContent(GUIDE)).includes('Escreva o que você precisa'), 'vazio pede o texto');
    await page.fill(ASK, 'xyz qwerty');
    await suggest();
    assert.ok((await page.textContent(GUIDE)).includes('Ainda não entendi'), 'não inventa sugestão');
    await page.fill(ASK, 'Meu chuveiro parou de esquentar');
    await suggest();
    assert.ok((await page.textContent(GUIDE)).includes('O que acontece?'), 'pergunta antes de sugerir');
    await page.click(`${GUIDE} >> text=Parou de funcionar`);
    assert.ok((await page.textContent(GUIDE)).includes('Para quando?'));
    await page.click(`${GUIDE} >> text=Esta semana`);
    assert.ok((await page.textContent(GUIDE)).includes('Você precisa de um eletricista'));
    // É uma conversa: o que foi dito continua na tela e um pedido novo recomeça.
    assert.ok((await page.textContent(`${GUIDE} [data-guide-thread]`)).includes('Meu chuveiro parou de esquentar'));
    assert.ok((await page.textContent(`${GUIDE} [data-guide-thread]`)).includes('Esta semana'));
    await page.fill(ASK, 'minha torneira está pingando');
    await page.press(ASK, 'Enter');
    await page.waitForSelector(`${GUIDE} >> text=Está vazando`);
    assert.ok(!(await page.textContent(GUIDE)).includes('Esta semana'), 'recomeça limpo');
    assert.strictEqual(await page.inputValue(ASK), '', 'o campo fica livre para o próximo pedido');
    await page.click(BACK);
    await page.click(FIELD);

    // Quem não quer escrever escolhe em opções: duas perguntas e a resposta, com um profissional de verdade quando há.
    await page.click('[data-search-guide-open]');
    await page.waitForSelector(GUIDE, { state: 'visible' });
    await page.click(`${GUIDE} >> text=Prefiro escolher em opções`);
    await page.click(`${GUIDE} >> text=Algo quebrou`);
    await page.click(`${GUIDE} >> text=Chuveiro, luz ou tomada`);
    await page.click(`${GUIDE} >> text=Sem pressa`);
    assert.ok((await page.textContent(GUIDE)).includes('Você precisa de um eletricista'));
    await page.waitForSelector(`${GUIDE} >> text=Ainda não há anúncios desse serviço`);
    await page.click(BACK);
    await page.click(FIELD);
    assert.ok(!(await page.isVisible(GUIDE)));
    await page.close();

    // Computador: o guia desce do próprio campo de busca, pela linha escrita ou pela estrela.
    page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
    await page.route('**/*', (route) => (route.request().url().startsWith(origin) ? route.continue() : route.abort()));
    await page.goto(origin + '/inicio.html', { waitUntil: 'load' });
    await page.waitForFunction(() => window.KontratSearchPanel && window.KontratAI);
    await page.evaluate(() => document.querySelectorAll('[data-doke-document-preloader]').forEach((node) => node.remove()));
    await page.click('#main-site-search');
    await page.click('[data-search-dropdown] [data-search-guide-open]');
    await page.waitForSelector(GUIDE, { state: 'visible' });
    const field = await page.locator('[data-searchbox]').boundingBox();
    const box = await page.locator(GUIDE).boundingBox();
    assert.ok(Math.abs(box.x - field.x) <= 2 && box.y >= field.y + field.height && Math.abs(box.width - field.width) <= 2, 'a conversa abre embaixo do campo: ' + JSON.stringify([field, box]));
    assert.ok(box.height < 300, 'no começo é curta, sem cobrir a tela');
    assert.strictEqual(await page.getAttribute('#main-site-search', 'placeholder'), 'Meu chuveiro quebrou...');
    assert.ok(!(await page.isVisible('#main-search-dropdown')), 'a lista comum dá lugar à conversa');
    assert.ok(!(await page.isVisible('[data-searchbox] .search-guide-open')));
    await page.fill('#main-site-search', 'Meu chuveiro parou');
    await page.press('#main-site-search', 'Enter');
    await page.waitForSelector(GUIDE + ' >> text=O que acontece?');
    assert.match(page.url(), /inicio\.html/, 'Enter conversa, não troca de página');
    await page.click('[data-guide-close]');
    assert.strictEqual(await page.locator(GUIDE).count(), 0);
    assert.strictEqual(await page.getAttribute('#main-site-search', 'placeholder'), 'Ex: Pintor, Encanador...', 'o campo volta ao normal');
    await page.click('[data-searchbox] .search-guide-open');
    await page.keyboard.press('Escape');
    assert.strictEqual(await page.locator(GUIDE).count(), 0, 'Esc fecha');
    await page.click('[data-searchbox] .search-guide-open');
    await page.mouse.click(1200, 700);
    assert.strictEqual(await page.locator(GUIDE).count(), 0, 'clicar fora fecha');
    await page.close();

    // Os anúncios aparecem na própria conversa, cada um com o seu orçamento.
    const ads = [1, 2, 3, 4, 5].map((n) => ({ serviceId: `srv-${n}`, remoteId: `srv-${n}`, title: `Eletricista ${n}`, providerName: 'Carlos', rating: n === 5 ? 4.8 : 3, city: n === 2 ? 'Salvador' : 'Feira de Santana' }));
    const chuveiro = async (current, when) => {
      await current.click(FIELD);
      await current.click('[data-search-guide-open]');
      await current.click(`${GUIDE} >> text=Prefiro escolher em opções`);
      await current.click(`${GUIDE} >> text=Algo quebrou`);
      await current.click(`${GUIDE} >> text=Chuveiro, luz ou tomada`);
      await current.click(`${GUIDE} >> text=${when}`);
    };
    page = await open(browser, origin, { services: ads });
    await chuveiro(page, 'Sem pressa');
    await page.waitForSelector(`${GUIDE} .doke-ad-card`);
    const cards = (count) => page.waitForFunction((n) => document.querySelectorAll('[data-search-guide] .doke-ad-card').length === n, count);
    await cards(3); // só os primeiros da busca, não a lista inteira
    assert.strictEqual(await page.locator(`${GUIDE} a[href^="resultados.html"]`).count(), 0, 'nada manda para a busca');
    assert.strictEqual(await page.evaluate(() => window.__asked[0].query), 'Eletricista');
    assert.ok((await page.textContent(GUIDE)).includes('Quer filtrar?'));
    assert.ok((await page.locator(ASK).boundingBox()).y >= 0, 'o campo continua na tela');
    const chip = (name) => page.locator(`${GUIDE} [data-guide-filter="${name}"]`);
    assert.ok(!(await chip('near').count()), 'sem endereço salvo não há "perto de mim"');
    await chip('rating').click();
    await cards(1);
    assert.strictEqual(await chip('rating').getAttribute('aria-pressed'), 'true');
    await chip('rating').click();
    await cards(3);
    const third = page.locator(`${GUIDE} [data-guide-quote]`).nth(2);
    assert.strictEqual(await third.getAttribute('href'), 'detalhe-anuncio.html?id=srv-3&orcamento=1');
    // As respostas vão junto para o orçamento do anúncio escolhido.
    await page.evaluate(() => document.addEventListener('click', (event) => event.preventDefault(), true));
    await third.click();
    assert.deepStrictEqual(await page.evaluate(() => JSON.parse(sessionStorage.getItem('kontrat.guide.request'))),
      { service: 'srv-3', text: 'Chuveiro, luz ou tomada. Para quando: sem pressa.' });
    await page.close();

    page = await open(browser, origin, { services: ads.slice(0, 2) });
    await chuveiro(page, 'Hoje');
    await page.waitForSelector(`${GUIDE} >> text=Ninguém marcou que atende hoje`);
    assert.strictEqual(await page.locator(`${GUIDE} .doke-ad-card`).count(), 2);
    assert.strictEqual(await page.getAttribute(`${GUIDE} [data-guide-filter="today"]`, 'aria-pressed'), 'false');
    await page.close();

    // Com endereço salvo, dá para ficar só com os da cidade; sem nenhum, a tela explica.
    page = await open(browser, origin, { services: ads.slice(0, 1) });
    await page.evaluate(() => localStorage.setItem('doke.defaultServiceLocation', JSON.stringify({ uf: 'BA', cidade: 'Salvador' })));
    await chuveiro(page, 'Sem pressa');
    await page.click(`${GUIDE} [data-guide-filter="near"]`);
    await page.waitForSelector(`${GUIDE} >> text=Nenhum anúncio com esses filtros`);
    await page.close();

    page = await open(browser, origin, { services: ads.slice(0, 1), searchFails: 'once' });
    await chuveiro(page, 'Sem pressa');
    await page.click(`${GUIDE} >> text=Tentar de novo`);
    await page.waitForSelector(`${GUIDE} .doke-ad-card`);
    assert.ok(!(await page.textContent(GUIDE)).includes('Não consegui'));
    await page.close();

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
    await page.click('[data-search-guide-open]');
    await page.waitForSelector(GUIDE, { state: 'visible' });
    await page.close();

    // IA: quem entrou recebe as perguntas dela; visitante e IA fora do ar ficam nas palavras conhecidas.
    page = await open(browser, origin);
    await page.click(FIELD);
    await page.click('[data-search-guide-open]');
    await page.waitForSelector(`${GUIDE} >> text=Entre na conta para usar a inteligência artificial`);
    assert.ok((await page.textContent(GUIDE)).includes('Kontrat IA'), 'a pessoa sabe que é IA');
    await page.close();

    // O campo ganha a borda roxa, no celular, no tablet e no computador.
    for (const width of [390, 820, 1280]) {
      page = await open(browser, origin, { width });
      if (width < 641) await page.click(FIELD);
      await page.click(width < 641 ? '[data-search-guide-open]' : '[data-searchbox] [data-search-guide-open]');
      await page.waitForTimeout(500); // a cor troca com uma transição curta
      const look = await page.$eval(ASK, (input) => {
        const form = input.closest('form');
        const painted = form.matches('[data-shell-search]') ? form : input.closest('.home-search-hero__field');
        return [getComputedStyle(painted).backgroundColor, getComputedStyle(painted).boxShadow];
      });
      assert.deepStrictEqual(look, ['rgb(220, 233, 248)', 'rgb(124, 58, 237) 0px 0px 0px 2px inset'], 'a cor do campo não muda; só a borda fica roxa: ' + width);
      assert.strictEqual(await page.$eval(GUIDE, (node) => getComputedStyle(node).boxShadow), 'none', 'a conversa não tem sombra');
      const chat = await page.locator(GUIDE).boundingBox();
      assert.ok(chat.x >= 0 && chat.x + chat.width <= width + 1, 'a conversa cabe na tela: ' + width);
      await page.close();
    }

    // Falar em vez de digitar: o texto aparece no campo e vai quando a pessoa termina.
    page = await open(browser, origin, { width: 1280 });
    await page.evaluate(() => {
      window.SpeechRecognition = class {
        start() { window.__ouvindo = this; }
        stop() { this.onend(); }
        abort() { window.__abortado = true; this.onerror({ error: 'aborted' }); this.onend(); }
      };
    });
    await page.click('[data-searchbox] [data-search-guide-open]');
    const mic = page.locator('[data-searchbox] .search-voice');
    await mic.click();
    assert.strictEqual(await mic.getAttribute('aria-pressed'), 'true');
    const say = (text) => page.evaluate((heard) => window.__ouvindo.onresult({ results: [[{ transcript: heard }]] }), text);
    await say('meu chuveiro');
    assert.strictEqual(await page.inputValue(ASK), 'meu chuveiro');
    await say('meu chuveiro parou.');
    assert.ok(!(await page.textContent(`${GUIDE} [data-guide-thread]`)), 'enquanto fala, nada vai');
    await mic.click();
    await page.waitForSelector(GUIDE + ' >> text=O que acontece?');
    assert.strictEqual(await mic.getAttribute('aria-pressed'), 'false');
    await mic.click();
    await say('outra coisa');
    await page.click('[data-guide-close]');
    assert.strictEqual(await page.evaluate(() => window.__abortado), true, 'fechar desliga o microfone');
    assert.match(page.url(), /inicio\.html/, 'e não busca a frase pela metade');
    // Fora da IA, o mesmo microfone faz a busca comum.
    await mic.click();
    await say('pintor');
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

    const suggestIn = (current) => current.press(ASK, 'Enter');
    const tell = async (current, text) => {
      await current.click(FIELD);
      await current.click('[data-search-guide-open]');
      await current.fill(ASK, text);
      await current.click('form.is-ai .doke-mobile-shell__search-button'); // a lupa envia
    };
    const shows = (current, text) => current.waitForSelector(`${GUIDE} >> text=${text}`);
    page = await open(browser, origin, { user: ME, ai: [
      { kind: 'question', question: 'O aparelho é elétrico ou a gás?', options: ['Elétrico', 'A gás'] },
      { kind: 'service', service: 'Encanador' }
    ] });
    await tell(page, 'a água do banho sai gelada');
    await shows(page, 'O aparelho é elétrico ou a gás?');
    await page.click(`${GUIDE} >> text="A gás"`);
    await shows(page, 'Para quando?');
    await page.click(`${GUIDE} >> text=Hoje`);
    await shows(page, 'Você precisa de um encanador');
    assert.deepStrictEqual(await page.evaluate(() => window.__told), [
      { name: 'search-guide-ai', text: 'a água do banho sai gelada', answers: [] },
      { name: 'search-guide-ai', text: 'a água do banho sai gelada', answers: [{ question: 'O aparelho é elétrico ou a gás?', answer: 'A gás' }] }
    ]);
    await page.close();

    page = await open(browser, origin, { user: ME, ai: ['limit'] });
    await tell(page, 'Meu chuveiro parou');
    await shows(page, 'limite de uso da IA');
    await shows(page, 'O que acontece?');
    await page.close();

    page = await open(browser, origin, { user: ME, ai: [{ kind: 'unknown' }] });
    await tell(page, 'quero abrir um processo');
    await shows(page, 'Ainda não entendi');
    await page.close();

    page = await open(browser, origin, { user: ME });
    await tell(page, 'Meu chuveiro parou');
    await shows(page, 'O que acontece?');
    await page.close();

    // Pedir uma página do site: um botão que abre, sem gastar IA. Só quando a frase inteira é isso.
    page = await open(browser, origin, { user: ME });
    await page.click(FIELD);
    await page.click('[data-search-guide-open]');
    const link = page.locator(`${GUIDE} [data-guide-page]`);
    for (const [text, label, href] of [
      ['Abrir meus pedidos', 'Abrir Pedidos', 'pedidos.html'], ['quero ver as mensagens, por favor', 'Abrir Mensagens', 'mensagens.html'],
      ['Onde está minha carteira?', 'Abrir Carteira', 'carteira.html'], ['favoritos', 'Abrir Favoritos', 'meu-perfil.html#profile-favorites'],
      ['meus aluguéis', 'Abrir Aluguéis', 'pedidos.html?tipo=alugueis'], ['aumentar a letra', 'Abrir Letras maiores', 'configuracoes.html?tab=display']
    ]) {
      await page.fill(ASK, text);
      await suggestIn(page);
      assert.deepStrictEqual([await link.textContent(), await link.getAttribute('href')], [label, href], text);
      assert.strictEqual(await link.evaluate((node) => node === document.activeElement), true, 'Enter já abre');
    }
    assert.strictEqual(await page.evaluate(() => window.__told.length), 0);
    for (const text of ['minha carteira de couro rasgou', 'quero abrir uma conta', 'ajuda com meu chuveiro']) {
      await page.fill(ASK, text);
      await suggestIn(page);
      assert.strictEqual(await link.count(), 0, text);
    }
    await page.close();

    page = await open(browser, origin);
    await tell(page, 'quero cortar o cabelo');
    await shows(page, 'O que quer fazer?');
    assert.strictEqual(await page.evaluate(() => window.__told.length), 0, 'visitante não gasta IA');
    await page.click(`${GUIDE} .search-guide__option >> text=Cabelo`); // o pedido na tela também diz "cabelo"
    await page.click(`${GUIDE} >> text=Sem pressa`);
    await shows(page, 'Você precisa de um profissional de beleza');
    await page.close();
    console.log('search panel: ok');
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections();
  }
})().catch((error) => { console.error(error.message || error); console.error(String(error.stack).split("\n").filter((line) => line.includes("test-search-panel.js:")).join("\n")); process.exit(1); });
