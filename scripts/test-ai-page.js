'use strict';
// A página da Kontrat IA: a estrela da busca leva até ela; primeiro só a conversa, depois os resultados.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png' };
const CHAT = '[data-ai-page]';
const ASK = '[data-ai-input]';
const SEND = '[data-ai-send]';
const ADS = [1, 2, 3, 4].map((n) => ({ serviceId: `srv-${n}`, remoteId: `srv-${n}`, title: `Eletricista ${n}`, providerName: 'Carlos', rating: n === 4 ? 4.8 : 3, city: 'Salvador' }));

// Banco e IA de mentira, postos antes dos scripts da página e mantidos por cima deles.
const fake = ({ user, ai, products }) => {
  window.__told = [];
  const client = {
    functions: { invoke: async (name, { body }) => {
      window.__told.push({ name, ...body });
      const reply = ai?.[window.__told.length - 1];
      if (reply === 'limit') return { data: null, error: { context: { status: 429 } } };
      return reply ? { data: reply, error: null } : { data: null, error: new Error('IA fora do ar') };
    } },
    auth: { getSession: async () => ({ data: { session: user ? { user: { id: user } } : null } }), getUser: async () => ({ data: { user: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    storage: { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }), createSignedUrl: async () => ({ data: null, error: null }), getPublicUrl: () => ({ data: { publicUrl: '' } }) }) },
    rpc: async () => ({ data: [], error: null }),
    from: (table) => {
      const tests = [];
      const query = new Proxy({}, { get: (_, name) => {
        if (name === 'then') return (resolve) => resolve({ data: (table === 'products' ? products : []).filter((row) => tests.every((test) => test(row))), error: null });
        if (name === 'eq') return (column, value) => { tests.push((row) => row[column] === undefined || row[column] === value); return query; };
        if (name === 'ilike') return (column, pattern) => { tests.push((row) => String(row[column]).toLowerCase().includes(pattern.replaceAll('%', '').toLowerCase())); return query; };
        if (name === 'maybeSingle' || name === 'single') return async () => ({ data: null, error: null });
        return () => query;
      } });
      return query;
    }
  };
  Object.defineProperty(window, 'DokeSupabase', { configurable: true, get: () => ({ getClient: () => client, isConfigured: () => true }), set() {} });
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

  const open = async (address, { width = 390, user = null, ai = null, services = ADS, products = [], fails = false } = {}) => {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/*', (route) => (route.request().url().startsWith(origin) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' })));
    await page.addInitScript(fake, { user, ai, products });
    await page.goto(`${origin}/${address}`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.DokeNavigate);
    await page.evaluate(() => document.querySelectorAll('[data-doke-document-preloader]').forEach((node) => node.remove()));
    const serve = () => page.evaluate(({ services, fails }) => {
      window.__asked = [];
      let failures = fails ? 1 : 0;
      window.Doke = window.Doke || {};
      window.Doke.repositories = { ...window.Doke.repositories, search: window.Doke.repositories?.search || {} };
      window.Doke.services = { ...window.Doke.services, search: { queryPage: async (request) => {
        window.__asked.push(request);
        if (failures-- > 0) throw new Error('sem rede');
        return { items: services.filter((item) => !request.minRating || item.rating >= request.minRating).slice(0, request.pageSize) };
      } } };
    }, { services, fails });
    await serve();
    return { page, errors, serve };
  };
  const tell = async (page, text) => { await page.fill(ASK, text); await page.click(SEND); };
  const shows = (page, text) => page.waitForSelector(`${CHAT} >> text=${text}`);
  const cards = (page) => page.locator(`${CHAT} .doke-ad-card`).count();

  try {
    // Do Início, no celular e no computador: a estrela leva à página, vazia e sem anúncios.
    for (const width of [390, 1280]) {
      const { page, errors, serve } = await open('inicio.html', { width });
      if (width < 641) await page.click('#doke-shell-search-input');
      const form = width < 641 ? 'form[data-shell-search]' : '[data-searchbox]';
      const ask = width < 641 ? '#doke-shell-search-input' : '#main-site-search';
      const star = `${form} [data-search-guide-open]`;
      // A estrela só liga a IA no próprio campo: a pessoa continua onde está.
      await page.click(star);
      assert.match(page.url(), /inicio\.html$/, 'a estrela não troca de página');
      assert.equal(await page.getAttribute(star, 'aria-pressed'), 'true');
      assert.equal(await page.getAttribute(ask, 'placeholder'), width < 641 ? 'O que precisa?' : 'Meu chuveiro quebrou...');
      assert.equal(await page.locator('[data-search-dropdown]:visible, [data-search-panel] > *:visible').count(), 0, 'nada embaixo do campo');
      const ringed = width < 641 ? form : `${form} .home-search-hero__field`;
      assert.match(await page.$eval(ringed, (node) => getComputedStyle(node).boxShadow), /rgb\(124, 58, 237\)/, 'borda roxa');
      // Enviar vazio não faz nada; tocar de novo na estrela desliga.
      await page.press(ask, 'Enter');
      assert.match(page.url(), /inicio\.html$/);
      await page.click(star);
      assert.equal(await page.getAttribute(star, 'aria-pressed'), 'false');
      await page.click(star);
      await page.fill(ask, 'Meu chuveiro quebrou');
      assert.equal(await page.locator('[data-search-dropdown]:visible, [data-search-panel] > *:visible').count(), 0, 'sem sugestões enquanto conta');
      // A lupa de enviar está à vista, no celular também.
      await page.click(`${form} :is(.home-search-hero__button, .doke-mobile-shell__search-button)`);
      await page.waitForURL(/\/ia\.html$/);
      await page.waitForSelector(ASK);
      await serve();
      await shows(page, 'O que acontece?');
      assert.equal(await cards(page), 0, 'nenhum anúncio antes de a pessoa responder');
      assert.equal(await page.locator('body.kontrat-search-open, body.kontrat-ai-writing').count(), 0, 'a busca aberta ficou para trás');
      const look = await page.$eval('[data-ai-form]', (form) => [getComputedStyle(form).backgroundColor, getComputedStyle(form).boxShadow]);
      assert.deepEqual(look, ['rgb(220, 233, 248)', 'rgb(124, 58, 237) 0px 0px 0px 2px inset'], 'só a borda roxa: ' + width);
      assert.equal(await page.locator('[data-ai-form] [data-ai-back]').isVisible(), true, 'a seta fica dentro do campo');
      if (width < 641) assert.equal(await page.locator('.doke-mobile-shell:visible, .doke-mobile-bottom-nav:visible').count(), 0, 'no celular, só a conversa');

      if (width < 641) {
        const field = await page.locator('[data-ai-form]').boundingBox();
        // Na janela de teste a barra de rolagem ocupa uns pontos; no celular ela fica por cima.
        assert.deepEqual([field.x, field.y].map(Math.round), [16, 16], 'no celular o campo fica no alto');
        assert.ok(field.width > width - 56 && field.x + field.width <= width - 16, 'e dentro da tela: ' + field.width);
      }
      assert.equal(await page.inputValue(ASK), 'Meu chuveiro quebrou', 'o que foi escrito fica no campo');
      await page.click(`${CHAT} >> text=Parou de funcionar`);
      await shows(page, 'Você precisa de um eletricista');
      await page.waitForSelector(`${CHAT} .doke-ad-card`);
      assert.equal(await page.locator(`${CHAT} a >> text=Ver outros serviços`).isVisible(), false, 'com anúncios, o botão não aparece');
      assert.equal(await cards(page), 4);
      assert.equal(await page.locator(`${CHAT} >> text=Para quando?`).count(), 0, 'uma pergunta só');
      // No celular, dois anúncios por linha, dentro da tela; no computador, três.
      const boxes = await Promise.all([0, 1, 2].map((n) => page.locator('.ai-chat__ads .doke-ad-card').nth(n).boundingBox()));
      assert.equal(boxes.filter((box) => Math.abs(box.y - boxes[0].y) < 2).length, width < 641 ? 2 : 3, 'anúncios por linha');
      assert.ok(boxes.every((box) => box.x >= 0 && box.x + box.width <= width), 'anúncio saindo da tela');
      assert.equal(await page.locator(`${CHAT} [data-guide-quote]`).first().getAttribute('href'), 'detalhe-anuncio.html?id=srv-1&orcamento=1');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sem rolagem para o lado: ' + width);
      await page.click(`${CHAT} [data-guide-filter="rating"]`);
      await page.waitForFunction(() => document.querySelectorAll('[data-ai-page] .doke-ad-card').length === 1);

      // Quem abre um anúncio e volta encontra os resultados; a seta leva de volta ao Início.
      await page.evaluate(() => window.DokeNavigate('detalhe-anuncio.html?id=srv-1'));
      await page.waitForURL(/detalhe-anuncio\.html/);
      await page.waitForTimeout(600);
      await serve();
      await page.goBack();
      await page.waitForURL(/ia\.html/);
      await serve();
      await shows(page, 'Você precisa de um eletricista');
      assert.equal(await page.inputValue(ASK), 'Meu chuveiro quebrou');
      await page.click('[data-ai-back]');
      await page.waitForURL(/inicio\.html/);
      assert.deepEqual(errors, []);
      await page.close();
    }

    let tab = await open('inicio.html', { width: 1280 });
    // O que já estava escrito na busca continua no campo e vai junto.
    await tab.page.fill('#main-site-search', 'minha torneira está pingando');
    await tab.page.click('[data-searchbox] .search-guide-open');
    assert.equal(await tab.page.inputValue('#main-site-search'), 'minha torneira está pingando');
    await tab.page.press('#main-site-search', 'Enter');
    await tab.page.waitForURL(/ia\.html/);
    await shows(tab.page, 'Está vazando');
    assert.equal(await tab.page.inputValue(ASK), 'minha torneira está pingando');
    await tab.page.close();

    // Abrindo direto: escolher em opções, falha ao buscar e tentar de novo.
    tab = await open('ia.html', { fails: true });
    await shows(tab.page, 'O que você precisa?');
    assert.equal(await cards(tab.page), 0);
    await tab.page.click(`${CHAT} >> text=Prefiro escolher em opções`);
    await tab.page.click(`${CHAT} >> text=Algo quebrou`);
    await tab.page.click(`${CHAT} >> text=Chuveiro, luz ou tomada`);
    await tab.page.click(`${CHAT} >> text=Tentar de novo`);
    await tab.page.waitForSelector(`${CHAT} .doke-ad-card`);
    assert.deepEqual(tab.errors, []);
    await tab.page.close();

    // Sem anúncio desse serviço, a pessoa não fica sem saída.
    tab = await open('ia.html');
    await tab.page.evaluate(() => { window.Doke.services.search.queryPage = async () => ({ items: [] }); });
    await tell(tab.page, 'Meu chuveiro quebrou');
    await tab.page.click(`${CHAT} >> text=Parou de funcionar`);
    await shows(tab.page, 'Ainda não há anúncios desse serviço');
    assert.equal(await tab.page.locator(`${CHAT} a >> text=Ver outros serviços`).getAttribute('href'), 'resultados.html');
    await tab.page.close();

    // Quem entrou é atendido pela IA; o limite avisa e segue pelas palavras conhecidas.
    tab = await open('ia.html', { user: 'u1', ai: [{ kind: 'question', question: 'O aparelho é elétrico ou a gás?', options: ['Elétrico', 'A gás'] }, { kind: 'service', service: 'Encanador' }] });
    await tell(tab.page, 'a água do banho sai gelada');
    await tab.page.click(`${CHAT} >> text="A gás"`);
    await shows(tab.page, 'Você precisa de um encanador');
    assert.equal(await tab.page.evaluate(() => window.__told.length), 2);
    await tab.page.close();
    tab = await open('ia.html', { user: 'u1', ai: ['limit'] });
    await tell(tab.page, 'Meu chuveiro parou');
    await shows(tab.page, 'limite de uso da IA');
    await shows(tab.page, 'O que acontece?');
    await tab.page.close();

    // Visitante: sabe que a IA pede conta, e pedir uma página mostra o botão dela.
    tab = await open('ia.html');
    await shows(tab.page, 'Entre na conta para usar a inteligência artificial');
    await tell(tab.page, 'abrir meus pedidos');
    assert.equal(await tab.page.locator(`${CHAT} [data-guide-page]`).getAttribute('href'), 'pedidos.html');
    await tell(tab.page, 'xyz qwerty');
    await shows(tab.page, 'Ainda não entendi');
    await tab.page.click(SEND);
    assert.equal(await tab.page.evaluate(() => window.__told.length), 0, 'visitante não gasta IA');
    await tab.page.close();

    // Loja: a estrela leva à página e os itens aparecem nela.
    const product = { id: 'b1', mode: 'sale', category_id: 'comidas', name: 'Bolo de pote', product_variants: [{ price_cents: 900, stock: 3 }], product_media: [], discount_percent: 0, city: 'Salvador' };
    tab = await open('produtos.html', { width: 1280, products: [product] });
    await tab.page.click('[data-store-form] [data-search-guide-open]');
    assert.match(tab.page.url(), /produtos\.html$/);
    await tab.page.fill('[data-store-search]', 'quero um bolo');
    await tab.page.press('[data-store-search]', 'Enter');
    await tab.page.waitForURL(/ia\.html\?loja=1$/);
    await tab.page.waitForSelector(ASK);
    assert.equal(await tab.page.getAttribute(ASK, 'placeholder'), 'Preciso de uma furadeira...');
    await shows(tab.page, 'Bolo de pote');
    await tell(tab.page, 'preciso de uma furadeira');
    await shows(tab.page, 'Ainda não há nada disso à venda.');
    assert.deepEqual(tab.errors, []);
    await tab.page.close();
    console.log('ai page: ok');
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections();
  }
})().catch((error) => { console.error(error.message || error); console.error(String(error.stack).split('\n').filter((line) => line.includes('test-ai-page.js:')).join('\n')); process.exit(1); });
