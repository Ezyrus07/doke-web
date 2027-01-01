// Loja: a lista mostra só o que está à venda, a página do produto troca o preço por opção, e o admin aprova.
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png' };
// As páginas de verdade, sem os scripts do site: entram só os da tela, com um banco de mentira.
const page = (file) => fs.readFileSync(path.join(root, file), 'utf8')
  .replace(/<script[\s\S]*?<\/script>/g, '')
  .replace(/<section class="doke-document-preloader"[\s\S]*?<\/section>/, '');
const ADMIN = `<!doctype html><meta charset="utf-8">
<link rel="stylesheet" href="/assets/css/pages/admin-foundation.css">
<body><button data-admin-tab="products" hidden>Produtos<strong data-admin-stat="products" hidden>0</strong></button><div class="admin-list" data-admin-products></div>`;

function fake({ viewer, admin = false, more = false, queue = 0, rentals = [] }) {
  const row = (id, review_status, paused, extra) => ({ id, seller_id: 'dono', mode: 'sale', category_id: 'comidas', name: id,
    description: 'Feito em casa.', city: 'Salvador', state: 'BA', district: null, offers_pickup: true,
    offers_delivery: true, delivery_fee_cents: 500, updated_at: 'v1', review_status, paused, product_media: [],
    product_variants: [{ id: 'a', label: 'Pequeno', price_cents: 1000, stock: 0, sort_order: 0 },
      { id: 'b', label: 'Grande', price_cents: 1800, stock: 3, sort_order: 1 }], ...extra });
  const db = {
    products: [row('Bolo', 'approved', false, { discount_percent: 10 }), row('Em analise', 'pending', false), row('Parado', 'approved', true)],
    product_categories: [{ id: 'comidas', name: 'Comidas e doces' }],
    user_profiles: [{ user_id: 'dono', username: 'maria' }]
  };
  db.products.push(row('Furadeira', 'approved', false, { category_id: 'ferramentas', mode: 'rent', rental_day_cents: 3500, rental_deposit_cents: 15000, product_variants: [] }));
  db.rental_requests = rentals;
  db.product_orders = [];
  db.product_order_items = [];
  db.rental_hidden = [];
  if (more) db.products.push(row('Torta', 'approved', false));
  for (let index = 0; index < queue; index += 1) db.products.push(row('Fila ' + index, 'pending', false));
  window.log = [];
  const query = (table) => {
    const tests = [];
    let limit = Infinity;
    const q = { select: () => q, order: () => q, limit: (value) => { limit = value; return q; },
      eq: (k, v) => { tests.push((r) => r[k] === v); return q; },
      in: (k, v) => { tests.push((r) => v.includes(r[k])); return q; },
      ilike: (k, v) => { window.log.push(['busca', v]); const text = v.slice(1, -1).toLowerCase(); tests.push((r) => r[k].toLowerCase().includes(text)); return q; },
      update: (patch) => { q.patch = patch; return q; },
      then: (resolve) => {
        if (window.down) return resolve({ data: null, error: { message: 'fora do ar' } });
        if (q.patch) window.log.push(['update', table, q.patch]);
        const source = table === 'product_variants' ? db.products.flatMap((p) => p.product_variants) : db[table];
        const data = source.filter((r) => tests.every((t) => t(r)));
        if (q.patch) data.forEach((r) => Object.assign(r, q.patch, table === 'products' ? { updated_at: 'v2' } : {}));
        resolve({ data: JSON.parse(JSON.stringify(data.slice(0, limit))), count: data.length, error: null });
      } };
    return q;
  };
  window.DokeSupabase = { getClient: () => ({
    auth: { getSession: async () => ({ data: { session: viewer ? { user: { id: viewer } } : null } }) },
    from: query,
    rpc: async (name, args) => {
      if (name === 'can_review_products') return { data: admin };
      if (name === 'sync_rentals' || name === 'sync_product_refunds') return { error: null };
      if (name === 'list_rental_renter_ratings') return { data: [], error: null };
      window.log.push([name, args]);
      if (name === 'hide_rental') { db.rental_hidden.push({ rental_id: args.p_id, state: 'declined' }); return { error: null }; }
      const found = db.products.find((r) => r.id === args.p_id);
      // Como o banco: não aprova versão diferente da que foi aberta.
      if (args.p_decision === 'approved' && args.p_seen !== found.updated_at) return { error: { message: 'DOKE_PRODUCT_CHANGED' } };
      found.review_status = args.p_decision;
      found.review_reason = args.p_reason;
      return { error: null };
    },
    storage: { from: () => ({ createSignedUrls: async () => ({ data: [] }) }) }
  }) };
}

// O menu troca para as páginas de produto sem recarregar o site.
const routerSource = fs.readFileSync(path.join(__dirname, '..', 'assets/js/core/stable-shell-router.js'), 'utf8');
for (const [page, init] of [['produtos', 'DokeInitStore'], ['produto', 'DokeInitProduct']]) {
  assert.ok(routerSource.includes("    '/" + page + ".html',"), page + '.html fora do roteador');
  assert.ok(routerSource.includes("'/" + page + ".html': ['" + init + "']"), page + '.html sem inicialização');
  assert.ok(fs.readFileSync(path.join(__dirname, '..', 'assets/js/pages/' + page + '.js'), 'utf8').includes('root.' + init + ' = ' + init + ';'), init + ' não exposto');
}

// Sem o trocador na própria página, sair dela recarrega o site.
for (const page of ['produtos', 'produto', 'vender-produto']) {
  assert.ok(fs.readFileSync(path.join(__dirname, '..', page + '.html'), 'utf8').includes('assets/js/core/stable-shell-router.js'), page + '.html sem o roteador');
}

(async () => {
  const server = http.createServer((request, response) => {
    const url = request.url.split('?')[0];
    const html = url === '/produtos.html' || url === '/produto.html' ? page(url.slice(1)) : url === '/admin.html' ? ADMIN : null;
    if (html) { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return response.end(html); }
    const file = path.join(root, decodeURIComponent(url));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const shots = process.env.SHOTS;
  const open = async (url, options, scripts, width = 1280) => {
    const tab = await browser.newPage({ viewport: { width, height: 900 } });
    await tab.route((u) => !u.href.startsWith(origin), (route) => route.abort());
    await tab.goto(origin + url);
    await tab.evaluate((down) => { window.down = down; }, options.down || false);
    await tab.evaluate(fake, options);
    for (const script of scripts) await tab.addScriptTag({ url: origin + '/assets/js/' + script });
    return tab;
  };
  try {
    // Visitante: só o que está aprovado e sem pausa.
    let tab = await open('/produtos.html', { viewer: null }, ['components/profile-products.js', 'components/store-card.js', 'pages/produtos.js']);
    await tab.locator('.store-card').first().waitFor();
    assert.deepStrictEqual(await tab.locator('.store-card strong').allTextContents(), ['Bolo']);
    assert.strictEqual(await tab.locator('.store-card a').getAttribute('href'), 'produto.html?id=Bolo');
    // Cartão curto: retira e entrega é o comum, então embaixo vai só a cidade.
    assert.match(await tab.locator('.store-card').textContent(), /9,00.*10,00-10%.*Bolo.*Salvador/s);
    assert.doesNotMatch(await tab.locator('.store-card').textContent(), /Retirada/);
    // No celular estreito: preço e preço antigo na mesma linha, desconto sobre a foto, cidade numa linha.
    const phone = await open('/produtos.html', { viewer: null }, ['components/profile-products.js', 'components/store-card.js', 'pages/produtos.js'], 360);
    await phone.locator('.store-card').first().waitFor();
    const card = await phone.locator('.store-card').first().evaluate((node) => {
      const box = (selector) => node.querySelector(selector).getBoundingClientRect();
      const price = node.querySelector('.profile-products__link > span:not(.store-card__media)');
      // Com um preço só: o "A partir de" de quem tem vários pode usar a segunda linha.
      if (price.firstChild.textContent.startsWith('A partir')) price.firstChild.textContent = price.firstChild.textContent.replace('A partir de ', '');
      return { lines: price.getBoundingClientRect().height / parseFloat(getComputedStyle(price).lineHeight),
        off: box('.product-price__off').bottom <= box('.store-card__media').bottom && box('.product-price__off').top >= box('.store-card__media').top,
        white: node.getBoundingClientRect().bottom - box('.store-card__media').bottom };
    });
    assert.ok(card.lines < 1.5, 'preço numa linha: ' + card.lines);
    assert.ok(card.off, 'desconto sobre a foto');
    assert.ok(card.white < 110, 'parte branca curta: ' + card.white);
    await phone.close();
    if (shots) await tab.screenshot({ path: shots + '/loja.png' });
    // Aluguel tem aba própria: a loja não mistura, e lá só aparece o que se aluga.
    assert.strictEqual(await tab.getByRole('link', { name: 'Aluguel', exact: true }).getAttribute('href'), 'produtos.html?ver=aluguel');
    const rent = await open('/produtos.html?ver=aluguel', { viewer: null }, ['components/profile-products.js', 'components/store-card.js', 'pages/produtos.js'], 390);
    await rent.locator('.store-card').first().waitFor();
    assert.deepStrictEqual(await rent.locator('.store-card strong').allTextContents(), ['Furadeira']);
    // A etiqueta de aluguel salta: calendário e fundo verde, diferente das outras.
    const tag = rent.locator('.store-card__tag').first();
    assert.strictEqual(await tag.locator('svg').count(), 1);
    assert.strictEqual(await tag.evaluate((node) => getComputedStyle(node).backgroundColor), 'rgb(15, 111, 100)');
    assert.strictEqual(await rent.locator('[data-store-title]').textContent(), 'Para alugar');
    assert.strictEqual(await rent.locator('.store-tabs [aria-current="page"]').textContent(), 'Aluguel');
    assert.strictEqual(await rent.locator('.store__sell').getAttribute('href'), 'vender-produto.html?tipo=aluguel');
    assert.strictEqual(await rent.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    // Aluguel não tem carrinho.
    assert.strictEqual(await rent.locator('.store__cart').isVisible(), false);
    // No celular a busca é o campo do Início (azul claro, 56px) e o botão de anunciar fica na mesma linha.
    const boxes = await rent.evaluate(() => ['.store__search', '.store__sell'].map((q) => { const e = document.querySelector(q); const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.height), getComputedStyle(e).backgroundColor]; }));
    assert.deepStrictEqual([boxes[0][0], boxes[0][1], boxes[0][2], boxes[1][1]], [boxes[1][0], 56, 'rgb(220, 233, 248)', 56]);
    await rent.waitForTimeout(400);
    if (shots) await rent.screenshot({ path: shots + '/aba-aluguel.png' });
    await rent.close();

    // Pedido recusado mostra o motivo e pode sair da lista de quem olha.
    const refused = await open('/produtos.html?ver=pedidos', { viewer: 'outro', rentals: [{ id: 'r9', product_id: 'Furadeira', item_name: 'Furadeira', renter_id: 'outro', owner_id: 'dono',
      starts_on: '2099-01-05', ends_on: '2099-01-07', rent_cents: 7000, deposit_cents: 15000, status: 'declined', close_reason: 'Item com defeito' }] },
      ['core/order-turn.js', 'components/profile-products.js', 'components/store-card.js', 'components/product-orders.js', 'components/rental-box.js', 'pages/produtos.js'], 390);
    await refused.getByText('Motivo: Item com defeito').waitFor();
    await refused.getByRole('button', { name: 'Tirar da lista' }).click();
    await refused.getByText('Motivo: Item com defeito').waitFor({ state: 'detached' });
    assert.deepStrictEqual(await refused.evaluate(() => window.log.filter((entry) => entry[0] === 'hide_rental').map((entry) => entry[1])), [{ p_id: 'r9' }]);
    await refused.close();

    // Quem pediu e quem é dono acham o pedido em "Compras e aluguéis".
    const request = { id: 'r1', product_id: 'Furadeira', item_name: 'Furadeira', renter_id: 'outro', owner_id: 'dono', starts_on: '2099-01-05',
      ends_on: '2099-01-07', rent_cents: 7000, deposit_cents: 15000, status: 'requested' };
    for (const [viewer, heading, button] of [['outro', 'Aluguéis que pedi', 'Cancelar pedido'], ['dono', 'Pedidos para os meus itens', 'Aceitar']]) {
      const mine = await open('/produtos.html?ver=pedidos', { viewer, rentals: [request] },
        ['core/order-turn.js', 'components/profile-products.js', 'components/store-card.js', 'components/product-orders.js', 'components/rental-box.js', 'pages/produtos.js'], 390);
      await mine.getByRole('heading', { name: heading }).waitFor();
      // O mesmo cartão dos pedidos de produto: situação, foto, nome, datas e total.
      const card = mine.locator('.rental-list .orders-product__card');
      assert.match(await card.textContent(), /Esperando resposta.*Furadeira.*05\/01 a 07\/01.*Caução de R\$\s*150,00.*70,00/s);
      assert.strictEqual(await card.locator('.orders-product__photo').count(), 1);
      assert.strictEqual(await card.locator('.orders-product__chip--requested').count(), 1);
      assert.strictEqual(await card.getByRole('link', { name: 'Furadeira' }).getAttribute('href'), 'produto.html?id=Furadeira');
      await card.getByRole('button', { name: button }).waitFor();
      assert.strictEqual(await mine.locator('.rental-list').count(), 1);
      if (shots && viewer === 'outro') await mine.screenshot({ path: shots + '/meus-alugueis.png' });
      await mine.close();
    }

    // Tocar na categoria abre os resultados dela, como no Início.
    const [asked] = await Promise.all([tab.waitForRequest((r) => r.isNavigationRequest()), tab.getByRole('button', { name: 'Comidas e doces' }).click()]);
    assert.ok(asked.url().endsWith('/resultados.html?area=produtos&modo=sale&categoria=comidas'), asked.url());
    await tab.close();

    // Página do produto: começa na opção com estoque; dá para pôr no carrinho.
    for (const width of [1280, 390]) {
      tab = await open('/produto.html?id=Bolo', { viewer: 'outro', more: true }, ['components/profile-products.js', 'components/store-card.js', 'components/product-view.js', 'pages/produto.js'], width);
      await tab.locator('.product-view').waitFor();
      await tab.getByRole('button', { name: 'Compartilhar', exact: true }).waitFor();
      // Relacionados: só o que está à venda, sem repetir o próprio produto.
      await tab.locator('.product-view__related .store-card').first().waitFor();
      const links = await tab.locator('.product-view__related a').evaluateAll((list) => list.map((a) => a.getAttribute('href')));
      assert.ok(links.length && !links.includes('produto.html?id=Bolo') && new Set(links).size === links.length, links.join());
      assert.match(await tab.locator('.product-view__price').textContent(), /16,20.*18,00-10%/);
      await tab.getByRole('button', { name: 'Pequeno' }).click();
      assert.match(await tab.locator('.product-view__info').textContent(), /9,00.*Esgotado.*@maria/s);
      assert.strictEqual(await tab.getByRole('button', { name: 'Adicionar ao carrinho' }).isDisabled(), false);
      // O frete depende do destino: a loja não mostra valor de entrega.
      assert.match(await tab.locator('.product-view__info').textContent(), /Entrega na cidadeR\$\s*5,00/);
      if (shots) await tab.screenshot({ path: shots + '/produto-ver-' + width + '.png', fullPage: true });
      await tab.close();
    }
    // Sem outro produto à venda, a área de relacionados não aparece.
    tab = await open('/produto.html?id=Bolo', { viewer: 'outro' }, ['components/profile-products.js', 'components/store-card.js', 'components/product-view.js', 'pages/produto.js']);
    await tab.locator('.product-view').waitFor();
    await tab.waitForTimeout(200);
    assert.strictEqual(await tab.locator('.product-view__related').count(), 0);
    await tab.close();
    tab = await open('/produto.html?id=nao-existe', { viewer: null }, ['components/profile-products.js', 'components/product-view.js', 'pages/produto.js']);
    await tab.getByText('não está disponível').waitFor();
    await tab.close();
    // Sem internet não é produto que não existe; na loja, o botão traz a lista de volta.
    tab = await open('/produto.html?id=Bolo', { viewer: null, down: true }, ['components/load-failed.js', 'components/profile-products.js', 'components/product-view.js', 'pages/produto.js'], 390);
    await tab.getByText('Não foi possível carregar o produto.').waitFor();
    assert.strictEqual(await tab.getByText('não está disponível').count(), 0);
    if (shots) await tab.screenshot({ path: shots + '/falha-produto.png' });
    await tab.close();
    tab = await open('/produtos.html', { viewer: null, down: true }, ['components/load-failed.js', 'components/profile-products.js', 'components/store-card.js', 'pages/produtos.js']);
    if (shots) { await tab.locator('.doke-error-state').waitFor(); await tab.screenshot({ path: shots + '/falha-loja.png' }); }
    await tab.evaluate(() => { window.down = false; });
    await tab.getByRole('button', { name: 'Tentar novamente' }).click();
    await tab.locator('.store-card').first().waitFor();
    assert.strictEqual(await tab.locator('.doke-error-state').count(), 0);
    await tab.close();

    // Quem não é admin não vê a aba; o admin aprova.
    tab = await open('/admin.html', { viewer: 'outro' }, ['components/profile-products.js', 'components/product-view.js', 'ui/system-dialog.js', 'pages/admin-products.js']);
    await tab.getByText('Só o admin').waitFor();
    assert.strictEqual(await tab.locator('[data-admin-tab]').isVisible(), false);
    await tab.close();
    // Quem vende muda preço e desconto na própria página, sem passar pela análise.
    tab = await open('/produto.html?id=Bolo', { viewer: 'dono' }, ['components/profile-products.js', 'components/product-view.js', 'pages/produto.js'], 390);
    await tab.getByRole('button', { name: 'Preço e desconto' }).click();
    await tab.getByLabel('Preço de Grande (R$)').fill('0,50');
    await tab.getByRole('button', { name: 'Salvar' }).click();
    await tab.getByText('O preço vai de').waitFor();
    assert.deepStrictEqual(await tab.evaluate(() => window.log), []);
    await tab.getByLabel('Preço de Grande (R$)').fill('20,00');
    await tab.getByLabel('Desconto em %').fill('25');
    if (shots) await tab.screenshot({ path: shots + '/preco-celular.png' });
    await tab.getByRole('button', { name: 'Salvar' }).click();
    await tab.getByRole('button', { name: 'Preço e desconto' }).waitFor();
    assert.match(await tab.locator('.product-view__price').textContent(), /15,00.*20,00-25%/);
    assert.deepStrictEqual(await tab.evaluate(() => window.log), [['update', 'product_variants', { price_cents: 2000 }], ['update', 'products', { discount_percent: 25 }]]);
    await tab.close();
    // Outra pessoa não vê o botão.
    tab = await open('/produto.html?id=Bolo', { viewer: 'outro' }, ['components/profile-products.js', 'components/product-view.js', 'pages/produto.js']);
    await tab.locator('.product-view').waitFor();
    assert.strictEqual(await tab.getByRole('button', { name: 'Preço e desconto' }).count(), 0);
    await tab.close();

    // O admin não sai do painel: o proteção de rota o devolveria, então o anúncio abre na própria fila.
    const panel = ['ui/system-dialog.js', 'components/profile-products.js', 'components/product-view.js', 'pages/admin-products.js'];
    for (const width of [1280, 390]) {
      tab = await open('/admin.html', { viewer: 'admin', admin: true }, panel, width);
      await tab.getByRole('button', { name: 'Analisar' }).click();
      await tab.locator('.product-view').waitFor();
      assert.strictEqual(new URL(tab.url()).pathname, '/admin.html');
      assert.match(await tab.locator('[data-admin-products]').textContent(), /Análise do anúncio.*Em analise.*@maria.*Descrição/s);
      assert.strictEqual(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      if (shots) await tab.screenshot({ path: shots + '/admin-analise-' + width + '.png', fullPage: true });
      await tab.getByRole('button', { name: 'Voltar à fila' }).click();
      await tab.getByRole('button', { name: 'Analisar' }).waitFor();
      await tab.close();
    }
    // A aba avisa quantos esperam, sem precisar abrir.
    tab = await open('/admin.html', { viewer: 'admin', admin: true }, panel);
    await tab.getByRole('button', { name: 'Analisar' }).waitFor();
    assert.strictEqual(await tab.locator('[data-admin-stat="products"]').textContent(), '1');
    // Pedir ajustes exige um motivo de verdade.
    await tab.getByRole('button', { name: 'Analisar' }).click();
    await tab.getByRole('button', { name: 'Pedir ajustes' }).click();
    await tab.locator('[data-doke-dialog-input]').fill('curto');
    const reasonDialog = tab.getByRole('dialog');
    await reasonDialog.getByRole('button', { name: 'Pedir ajustes', exact: true }).click();
    await reasonDialog.getByText('Escreva pelo menos 10 caracteres.').waitFor();
    assert.deepStrictEqual(await tab.evaluate(() => window.log), []);
    assert.strictEqual(await reasonDialog.getByRole('textbox', { name: 'Motivo' }).inputValue(), 'curto');
    await tab.locator('[data-doke-dialog-input]').fill('Troque a primeira foto.');
    if (shots) await tab.screenshot({ path: shots + '/analise-motivo.png' });
    await reasonDialog.getByRole('button', { name: 'Pedir ajustes', exact: true }).click();
    await tab.getByText('Nenhum produto esperando.').waitFor();
    assert.deepStrictEqual(await tab.evaluate(() => window.log), [['review_product', { p_id: 'Em analise', p_decision: 'changes_requested', p_reason: 'Troque a primeira foto.', p_seen: 'v1' }]]);
    assert.strictEqual(await tab.locator('[data-admin-stat="products"]').isVisible(), false);
    await tab.close();
    // Aprovar manda para a lista "Na loja", de onde também se retira.
    tab = await open('/admin.html', { viewer: 'admin', admin: true }, panel);
    await tab.getByRole('button', { name: 'Analisar' }).click();
    await tab.getByRole('button', { name: 'Aprovar' }).click();
    await tab.getByRole('button', { name: 'Ver anúncio' }).last().waitFor();
    assert.match(await tab.locator('[data-admin-products]').textContent(), /Nenhum produto esperando.*Na loja.*Em analise/s);
    await tab.close();
    // Mudou durante a análise: não aprova o que não foi visto.
    tab = await open('/admin.html', { viewer: 'admin', admin: true }, panel);
    await tab.getByRole('button', { name: 'Analisar' }).click();
    await tab.locator('.product-view').waitFor();
    await tab.evaluate(async () => { await window.DokeSupabase.getClient().from('products').update({ description: 'Outro texto.' }).eq('id', 'Em analise'); window.log.length = 0; });
    await tab.getByRole('button', { name: 'Aprovar' }).click();
    await tab.getByText('mudou enquanto').waitFor();
    assert.deepStrictEqual(await tab.evaluate(() => window.log), [['review_product', { p_id: 'Em analise', p_decision: 'approved', p_reason: null, p_seen: 'v1' }]]);
    await tab.getByRole('button', { name: 'Entendi' }).click();
    await tab.getByRole('button', { name: 'Analisar' }).waitFor();
    await tab.close();
    // Mais de 50 esperando: o contador diz o total e o resto aparece em "Mostrar mais".
    tab = await open('/admin.html', { viewer: 'admin', admin: true, queue: 60 }, panel);
    await tab.getByRole('button', { name: 'Mostrar mais' }).waitFor();
    assert.strictEqual(await tab.locator('[data-admin-stat="products"]').textContent(), '61');
    assert.strictEqual(await tab.getByRole('button', { name: 'Analisar' }).count(), 50);
    await tab.getByRole('button', { name: 'Mostrar mais' }).click();
    await tab.waitForFunction(() => document.querySelectorAll('[data-admin-products] article').length > 60);
    assert.strictEqual(await tab.getByRole('button', { name: 'Analisar' }).count(), 61);
    await tab.close();
    console.log('Products store: PASS');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
