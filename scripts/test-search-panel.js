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
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const PANEL = '[data-search-panel]';
const GUIDE = 'dialog[data-search-guide]';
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
    window.Doke.services = { ...window.Doke.services, search: { queryPage: async (request) => {
      window.__asked.push(request);
      if (searchFails) throw new Error('sem rede');
      return { items: services };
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
    assert.ok((await page.textContent(PANEL)).includes('Sugestões'));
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
    await page.click(`${PANEL} [data-search-term="Eletricista"]`);
    await page.waitForURL(/resultados\.html\?q=Eletricista/);
    await page.close();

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
    const suggest = () => page.click(`${GUIDE} [data-guide-suggest]`);
    await suggest();
    assert.ok((await page.textContent(GUIDE)).includes('Escreva o que você precisa'), 'vazio pede o texto');
    await page.fill(`${GUIDE} textarea`, 'xyz qwerty');
    await suggest();
    assert.ok((await page.textContent(GUIDE)).includes('Ainda não entendi'), 'não inventa sugestão');
    await page.fill(`${GUIDE} textarea`, 'Meu chuveiro parou de esquentar');
    await suggest();
    assert.ok((await page.textContent(GUIDE)).includes('O que acontece?'), 'pergunta antes de sugerir');
    await page.click(`${GUIDE} >> text=Parou de funcionar`);
    assert.ok((await page.textContent(GUIDE)).includes('Para quando?'));
    await page.click(`${GUIDE} >> text=Esta semana`);
    assert.ok((await page.textContent(GUIDE)).includes('Você precisa de um eletricista'));
    await page.click(`${GUIDE} >> text=Voltar`);
    await page.click(`${GUIDE} >> text=Voltar`);
    await page.click(`${GUIDE} >> text=Voltar`);
    assert.strictEqual(await page.inputValue(`${GUIDE} textarea`), 'Meu chuveiro parou de esquentar', 'voltar não apaga o texto');
    await page.click(`${GUIDE} [data-guide-close]`);

    // Quem não quer escrever escolhe em opções: duas perguntas e a resposta, com um profissional de verdade quando há.
    await page.click('[data-search-guide-open]');
    await page.waitForSelector(GUIDE, { state: 'visible' });
    await page.click(`${GUIDE} >> text=Prefiro escolher em opções`);
    await page.click(`${GUIDE} >> text=Algo quebrou`);
    await page.click(`${GUIDE} >> text=Chuveiro, luz ou tomada`);
    await page.click(`${GUIDE} >> text=Sem pressa`);
    assert.ok((await page.textContent(GUIDE)).includes('Você precisa de um eletricista'));
    assert.strictEqual(await page.getAttribute(`${GUIDE} [data-guide-all]`, 'href'), 'resultados.html?q=Eletricista');
    await page.click(`${GUIDE} [data-guide-close]`);
    assert.ok(!(await page.isVisible(GUIDE)));
    await page.close();

    page = await open(browser, origin, { services: [{ serviceId: 'srv-9', remoteId: 'srv-9', title: 'Eletricista residencial', providerName: 'Carlos' }] });
    await page.click(FIELD);
    await page.click('[data-search-guide-open]');
    await page.click(`${GUIDE} >> text=Prefiro escolher em opções`);
    await page.click(`${GUIDE} >> text=Algo quebrou`);
    await page.click(`${GUIDE} >> text=Chuveiro, luz ou tomada`);
    await page.click(`${GUIDE} >> text=Sem pressa`);
    await page.waitForSelector(`${GUIDE} .doke-ad-card`);
    assert.strictEqual(await page.getAttribute(`${GUIDE} [data-guide-quote]`, 'href'), 'detalhe-anuncio.html?id=srv-9&orcamento=1');
    assert.strictEqual(await page.evaluate(() => window.__asked[0].query), 'Eletricista');
    // As respostas vão junto para o pedido de orçamento desse anúncio.
    assert.deepStrictEqual(await page.evaluate(() => JSON.parse(sessionStorage.getItem('kontrat.guide.request'))),
      { service: 'srv-9', text: 'Chuveiro, luz ou tomada. Para quando: sem pressa.' });
    await page.close();

    page = await open(browser, origin, { searchFails: true });
    await page.click(FIELD);
    await page.click('[data-search-guide-open]');
    await page.click(`${GUIDE} >> text=Prefiro escolher em opções`);
    await page.click(`${GUIDE} >> text=Preciso de uma limpeza`);
    await page.click(`${GUIDE} >> text=A casa toda`);
    await page.click(`${GUIDE} >> text=Hoje`);
    await page.waitForTimeout(300);
    assert.ok(await page.isVisible(`${GUIDE} [data-guide-all]`), 'sem a busca, o caminho para a lista continua');
    assert.ok(!(await page.isVisible(`${GUIDE} .doke-ad-card`)));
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
    assert.deepStrictEqual(await page.$$eval('[data-searchbox] [data-search-guide-open] stop', (stops) => stops.map((stop) => stop.getAttribute('stop-color'))), ['#2563eb', '#7c3aed']);
    await page.click('#main-site-search');
    await page.waitForSelector('#main-search-dropdown', { state: 'visible' });
    assert.ok(await page.isVisible('[data-search-guide-open]'));
    assert.ok(!(await page.isVisible(PANEL)), 'no computador não há tela cheia');
    await page.click('[data-search-guide-open]');
    await page.waitForSelector(GUIDE, { state: 'visible' });
    await page.close();

    // IA: quem entrou recebe as perguntas dela; visitante e IA fora do ar ficam nas palavras conhecidas.
    const tell = async (current, text) => {
      await current.click(FIELD);
      await current.click('[data-search-guide-open]');
      await current.fill(`${GUIDE} textarea`, text);
      await current.click(`${GUIDE} [data-guide-suggest]`);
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

    page = await open(browser, origin, { user: ME, ai: [{ kind: 'unknown' }] });
    await tell(page, 'quero abrir um processo');
    await shows(page, 'Ainda não entendi');
    await page.close();

    page = await open(browser, origin, { user: ME });
    await tell(page, 'Meu chuveiro parou');
    await shows(page, 'O que acontece?');
    await page.close();

    page = await open(browser, origin);
    await tell(page, 'quero cortar o cabelo');
    await shows(page, 'O que quer fazer?');
    assert.strictEqual(await page.evaluate(() => window.__told.length), 0, 'visitante não gasta IA');
    await page.click(`${GUIDE} >> text=Cabelo`);
    await page.click(`${GUIDE} >> text=Sem pressa`);
    await shows(page, 'Você precisa de um profissional de beleza');
    await page.close();
    console.log('search panel: ok');
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections();
  }
})().catch((error) => { console.error(error.message || error); process.exit(1); });
