'use strict';
// Aviso de pendências na página inicial: só o que é a vez da pessoa, com fechar e sem contar os outros.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const ME = '11111111-1111-4111-8111-111111111111';
const PEER = '22222222-2222-4222-8222-222222222222';
const ORDER = '33333333-3333-4333-8333-333333333333';
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const order = (extra) => ({ id: ORDER, title: 'Pintura da sala', status: 'quoted', client_id: ME, professional_id: PEER, ...extra });
const budget = { order_id: ORDER, amount_cents: 48000, status: 'sent', declined_at: null };

const open = async (browser, origin, { width = 390, user = ME, tables = {}, broken = [] } = {}, page) => {
  if (!page) {
    page = await browser.newPage({ viewport: { width, height: 800 } });
    await page.route('**/*', (route) => (route.request().url().startsWith(origin) && /\.(html|css)(\?|$)/.test(route.request().url()) ? route.continue() : route.abort()));
  }
  await page.goto(`${origin}/inicio.html`, { waitUntil: 'load' });
  await page.evaluate(({ user, tables, broken }) => {
    document.querySelectorAll('[data-doke-document-preloader]').forEach((node) => node.remove());
    document.documentElement.removeAttribute('data-auth-guard');
    document.documentElement.classList.remove('doke-mobile-shell-pending');
    const same = (row, filter) => {
      const [column, operator, value] = filter.split('.');
      return operator === 'eq' && String(row[column]) === value;
    };
    window.DokeSupabase = { getClient: () => ({
      auth: { getSession: async () => ({ data: { session: user ? { user: { id: user } } : null } }) },
      from: (table) => {
        const tests = [];
        const query = {
          select: () => query, order: () => query, limit: () => query,
          eq: (column, value) => { tests.push((row) => row[column] === value); return query; },
          in: (column, values) => { tests.push((row) => values.includes(row[column])); return query; },
          or: (text) => { tests.push((row) => text.split(',').some((filter) => same(row, filter))); return query; },
          then: (resolve) => resolve(broken.includes(table) ? { data: null, error: new Error('sem rede') }
            : { data: (tables[table] || []).filter((row) => tests.every((test) => test(row))), error: null }),
        };
        return query;
      },
    }) };
  }, { user, tables, broken });
  await page.addScriptTag({ url: `${origin}/__js/core/order-turn.js` }).catch(() => null);
  await page.addScriptTag({ url: `${origin}/__js/pages/home/pending-notice.js` });
  await page.waitForTimeout(250);
  return page;
};

(async () => {
  const sandbox = {};
  require('vm').runInNewContext(fs.readFileSync(path.join(root, 'assets/js/core/order-turn.js'), 'utf8'), { window: sandbox });
  const product = { status: 'awaiting_payment' };
  assert.strictEqual(sandbox.KontratProductTurn(product, true), true);
  assert.strictEqual(sandbox.KontratProductTurn(product, false), false);
  assert.strictEqual(sandbox.KontratProductTurn({ status: 'awaiting_shipping' }, false), true);
  assert.strictEqual(sandbox.KontratProductTurn({ status: 'paid', refund_requested_at: 'x' }, false), true);
  assert.strictEqual(sandbox.KontratProductTurn({ status: 'paid' }, true), false);
  const rental = { status: 'requested', owner_id: 'o', starts_on: day(2), ends_on: day(3) };
  assert.strictEqual(sandbox.KontratRentalTurn(rental, true, day(0)), true);
  assert.strictEqual(sandbox.KontratRentalTurn(rental, false, day(0)), false);
  assert.strictEqual(sandbox.KontratRentalTurn({ ...rental, status: 'accepted', pay_by: new Date(Date.now() + 3600000).toISOString() }, false, day(0)), true);
  assert.strictEqual(sandbox.KontratRentalTurn({ ...rental, status: 'accepted', pay_by: new Date(Date.now() - 3600000).toISOString() }, false, day(0)), false);

  // Os scripts da página são servidos por um caminho próprio, para só estes dois rodarem.
  const server = http.createServer((request, response) => {
    const url = decodeURIComponent(request.url.split('?')[0]).replace('/__js/', '/assets/js/');
    const file = path.join(root, url);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript' }[path.extname(file)] || 'application/octet-stream' });
    return fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const allow = async (options, page) => {
    if (!page) {
      page = await browser.newPage({ viewport: { width: options.width || 390, height: 800 } });
      await page.route('**/*', (route) => {
        const url = route.request().url();
        return url.startsWith(origin) && (/\.(html|css)(\?|$)/.test(url) || url.includes('/__js/')) ? route.continue() : route.abort();
      });
    }
    return open(browser, origin, options, page);
  };
  const notice = (page) => page.locator('[data-home-pending]');
  try {
    for (const [label, options] of [
      ['sem entrar na conta', { user: null, tables: { orders: [order()] } }],
      ['nada pendente', { tables: { orders: [order({ status: 'completed' })] } }],
      ['vez do outro', { tables: { orders: [order({ status: 'requested' })] } }],
      ['pedido de outras pessoas', { tables: { orders: [order({ client_id: PEER, professional_id: 'x' })] } }],
      ['falha na busca', { broken: ['orders', 'product_orders', 'rental_requests'] }],
    ]) {
      const page = await allow(options);
      assert.strictEqual(await notice(page).isHidden(), true, label);
      await page.close();
    }

    for (const width of [390, 820, 1280]) {
      const one = { width, tables: { orders: [order()], budgets: [budget] } };
      const page = await allow(one);
      await notice(page).getByText('Pintura da sala').waitFor();
      await notice(page).getByText('Falta pagar R$ 480,00').waitFor();
      assert.strictEqual(await notice(page).getByRole('link', { name: 'Pagar' }).getAttribute('href'), `pedidos.html?order=${ORDER}`);
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `pendencia-${width}.png`) });
      const box = await notice(page).boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width, 'cabe na tela');
      if (width < 761) assert.ok(box.x >= 16 && box.x + box.width <= width - 16, 'no celular, alinhado à busca: ' + box.x + ' ' + box.width);
      await notice(page).getByRole('button', { name: 'Fechar aviso' }).click();
      assert.strictEqual(await notice(page).isHidden(), true);
      await allow(one, page);
      assert.strictEqual(await notice(page).isHidden(), true, 'fechado continua fechado');
      await allow({ width, tables: { orders: [order(), order({ id: 'novo', title: 'Outro', status: 'quoted' })], budgets: [budget] } }, page);
      await notice(page).getByText('2 esperam você').waitFor();
      await page.close();
    }

    let page = await allow({ tables: { orders: [order({ status: 'requested', client_id: PEER, professional_id: ME })] } });
    await notice(page).getByText('Falta você responder').waitFor();
    assert.strictEqual(await notice(page).getByRole('link').getAttribute('href'), `pedidos.html?order=${ORDER}&aba=vendas`);
    await page.close();

    // Várias na mesma aba: leva a ela, já filtrada. Espalhadas: abre a lista ali mesmo.
    page = await allow({ tables: { orders: [order(), order({ id: 'b' })] } });
    assert.strictEqual(await notice(page).getByRole('link', { name: 'Ver' }).getAttribute('href'), 'pedidos.html?filtro=action');
    await page.close();
    page = await allow({ tables: {
      orders: [order()],
      product_orders: [{ id: 'p1', buyer_id: PEER, seller_id: ME, status: 'awaiting_shipping', items_cents: 900 }],
      product_order_items: [{ order_id: 'p1', name: 'Bolo' }],
      rental_requests: [{ id: 'r1', renter_id: ME, owner_id: PEER, item_name: 'Furadeira', status: 'accepted', starts_on: day(2), ends_on: day(3), rent_cents: 5000, deposit_cents: 10000, pay_by: new Date(Date.now() + 3600000).toISOString() }],
    } });
    await notice(page).getByText('3 esperam você').waitFor();
    // Fechado é uma linha só: o número e o botão. A lista só abre quando a pessoa pede.
    assert.strictEqual(await notice(page).locator('li').first().isVisible(), false, 'a lista começa fechada');
    assert.ok((await notice(page).boundingBox()).height <= 72, 'o aviso fechado é uma linha só');
    await notice(page).getByRole('button', { name: 'Ver' }).click();
    const rows = notice(page).locator('li');
    assert.strictEqual(await rows.count(), 3);
    const text = await notice(page).innerText();
    assert.ok(text.includes('Bolo') && text.includes('Falta informar o frete') && text.includes('Furadeira') && text.includes('Falta pagar R$ 150,00'));
    assert.strictEqual(await rows.filter({ hasText: 'Bolo' }).getByRole('link').getAttribute('href'), 'pedidos.html?tipo=itens&aba=vendas');
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'pendencia-lista.png') });
    await page.close();
    // O "Ver" abre Pedidos já em "Aguardando você", nas abas de serviços e de produtos.
    for (const [query, expected] of [['?filtro=action&tipo=itens', 'action'], ['?tipo=itens', 'all']]) {
      const orders = await allow({});
      await orders.goto(`${origin}/pedidos.html${query}`);
      await orders.evaluate(() => {
        document.documentElement.removeAttribute('data-auth-guard');
        document.querySelector('.orders-page').dataset.kind = 'items';
        document.querySelector('[data-orders-products]').hidden = false;
        document.querySelector('[data-orders-products-list]').innerHTML = '<li class="orders-product__card orders-product__card--action">minha vez</li><li class="orders-product__card">vez do outro</li>';
      });
      await orders.addScriptTag({ url: `${origin}/__js/pages/pedidos.js` });
      assert.strictEqual(await orders.locator('.orders-page').getAttribute('data-active-filter'), expected, query);
      assert.strictEqual(await orders.locator('[data-orders-filter-select]').inputValue(), expected, query);
      const shown = await orders.locator('[data-orders-products-list] .orders-product__card').evaluateAll((cards) => cards.filter((card) => getComputedStyle(card).display !== 'none').length);
      assert.strictEqual(shown, expected === 'action' ? 1 : 2, query);
      await orders.close();
    }
    console.log('home pending notice: ok');
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections();
  }
})().catch((error) => { console.error(error); process.exit(1); });
