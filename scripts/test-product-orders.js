// Meus pedidos: comprador e vendedor veem o que é seu; frete e cancelamento passam pelo banco; erro avisa.
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'produtos.html'), 'utf8');
const orders = fs.readFileSync(path.join(root, 'pedidos.html'), 'utf8');
assert.ok(orders.includes('components/product-orders.js') && orders.includes('components/orders-products.js')
  && html.includes('pedidos.html?tipo=produtos'), 'Produtos não leva aos pedidos, ou Pedidos não mostra os de produto.');
const PAGE = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
  + html.match(/<link[^>]*stylesheet[^>]*>/g).join('') + '<body data-page="produtos"><main><section class="store" data-store><div id="box"></div></section></main>';

// Banco de mentira. As regras de verdade estão em supabase/tests/119.
function fake({ viewer, fail = false, empty = false }) {
  const order = (id, extra) => ({ id, buyer_id: 'ana', seller_id: 'bia', method: 'delivery', status: 'awaiting_shipping',
    items_cents: 1800, shipping_cents: null, district: 'Pituba', city: 'Salvador', state: 'BA', postal_code: '41810000', ...extra });
  const db = { product_orders: empty ? [] : [order('o1'), order('o2', { status: 'cancelled' })],
    product_order_items: [{ order_id: 'o1', line: 1, name: 'Bolo', variant_label: 'Único', quantity: 2 }, { order_id: 'o2', line: 1, name: 'Torta', variant_label: 'Grande', quantity: 1 }],
    user_profiles: [{ user_id: 'ana', username: 'ana' }, { user_id: 'bia', username: 'bia' }] };
  window.log = [];
  window.DokeDialog = { confirm: async () => true };
  const query = (table) => {
    const tests = [];
    const q = { select: () => q, order: () => q, limit: () => q,
      eq: (k, v) => { tests.push((r) => r[k] === v); return q; },
      in: (k, v) => { tests.push((r) => v.includes(r[k])); return q; },
      then: (resolve) => resolve({ data: db[table].filter((r) => tests.every((t) => t(r))
        && (table !== 'product_orders' || [r.buyer_id, r.seller_id].includes(viewer))), error: null }) };
    return q;
  };
  window.api = { auth: { getSession: async () => ({ data: { session: viewer ? { user: { id: viewer } } : null } }) }, from: query,
    rpc: async (name, args) => {
      window.log.push([name, args]);
      if (fail) return { error: { message: 'fora do ar' } };
      const found = db.product_orders.find((r) => r.id === args.p_order_id);
      if (name === 'cancel_product_order') found.status = 'cancelled';
      else Object.assign(found, { shipping_cents: args.p_cents, status: 'awaiting_payment' });
      return { error: null };
    } };
}

(async () => {
  const server = http.createServer((request, response) => {
    const url = request.url.split('?')[0];
    if (url === '/') { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return response.end(PAGE); }
    const file = path.join(root, decodeURIComponent(url));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': file.endsWith('.css') ? 'text/css' : 'text/javascript' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const open = async (data, width = 1280) => {
    const tab = await browser.newPage({ viewport: { width, height: 900 } });
    await tab.goto(origin + '/');
    await tab.evaluate(fake, data);
    for (const script of ['components/profile-products.js', 'components/product-orders.js']) await tab.addScriptTag({ url: origin + '/assets/js/' + script });
    await tab.evaluate(() => window.KontratProductOrders.render(document.querySelector('#box'), window.api));
    return tab;
  };
  const shots = process.env.SHOTS;
  try {
    for (const width of [1280, 820, 390]) {
      let tab = await open({ viewer: 'bia' }, width);
      // Venda e compra na mesma lista, cada uma dizendo o que é.
      assert.match(await tab.locator('#box').textContent(), /Informe o frete.*Venda · @ana.*Bolo2 unidades.*18,00.*Pituba, Salvador\/BA/s);
      await tab.getByRole('button', { name: 'Informar frete' }).click();
      await tab.getByText('Escreva o frete').waitFor();
      await tab.getByLabel('Valor do frete').fill('12,50');
      if (shots) await tab.screenshot({ path: shots + '/pedidos-vendi-' + width + '.png', fullPage: true });
      await tab.getByRole('button', { name: 'Informar frete' }).click();
      await tab.getByText('Aguardando o comprador pagar').waitFor();
      assert.deepStrictEqual(await tab.evaluate(() => window.log), [['set_product_order_shipping', { p_order_id: 'o1', p_cents: 1250 }]]);
      assert.match(await tab.locator('.orders-product__total').first().textContent(), /30,50/);
      assert.strictEqual(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await tab.close();

      tab = await open({ viewer: 'ana' }, width);
      assert.match(await tab.locator('#box').textContent(), /Aguardando o frete.*Compra · @bia.*Frete a informar/s);
      assert.strictEqual(await tab.getByLabel('Valor do frete').count(), 0);
      // Cancelado não tem mais o que fazer.
      assert.strictEqual(await tab.getByRole('button', { name: 'Cancelar pedido' }).count(), 1);
      await tab.getByRole('button', { name: 'Cancelar pedido' }).click();
      await tab.waitForFunction(() => !document.querySelector('.orders-product__card button'));
      assert.deepStrictEqual(await tab.evaluate(() => window.log), [['cancel_product_order', { p_order_id: 'o1' }]]);
      await tab.close();
    }
    // Embaixo da busca: a compra mais recente ainda aberta; sem compra ou sem conta, nada.
    for (const [data, expected] of [[{ viewer: 'ana' }, true], [{ viewer: 'ana', empty: true }, false], [{ viewer: null }, false], [{ viewer: 'bia' }, false]]) {
      const tab = await open(data);
      const found = await tab.evaluate(async () => (await window.KontratProductOrders.latest(window.api))?.textContent || '');
      if (expected) assert.match(found, /Seu último pedido.*Bolo.*Aguardando o frete/s);
      else assert.strictEqual(found, '');
      await tab.close();
    }
    // Enquanto o banco não responde, o esqueleto ocupa o lugar, sem botão nem sobra lateral.
    for (const width of [1280, 390]) {
      const tab = await browser.newPage({ viewport: { width, height: 900 } });
      await tab.goto(origin + '/');
      await tab.evaluate(fake, { viewer: 'ana' });
      await tab.evaluate(() => { window.api.auth.getSession = () => new Promise(() => {}); });
      for (const script of ['components/profile-products.js', 'components/product-orders.js']) await tab.addScriptTag({ url: origin + '/assets/js/' + script });
      await tab.evaluate(() => { window.KontratProductOrders.render(document.querySelector('#box'), window.api); });
      await tab.locator('.orders-skeleton[aria-busy="true"] .orders-skeleton__photo').first().waitFor();
      assert.strictEqual(await tab.locator('#box button').count(), 0);
      assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sem sobra lateral em ' + width);
      if (shots) await tab.screenshot({ path: shots + '/pedidos-esqueleto-' + width + '.png' });
      await tab.close();
    }
    let tab = await open({ viewer: 'ana', fail: true });
    await tab.getByRole('button', { name: 'Cancelar pedido' }).click();
    await tab.getByText('Não foi possível.').waitFor();
    await tab.close();
    // Sem conta, a parte de produtos não desenha nada.
    tab = await open({ viewer: null });
    assert.strictEqual(await tab.locator('#box').innerHTML(), '');
    await tab.close();
    tab = await open({ viewer: 'ana', empty: true });
    await tab.getByText('Nenhum pedido de produto').waitFor();
    await tab.close();
    const real = orders.replace(/data-auth-guard="pending"/g, '').replace(/<script\b[\s\S]*?<\/script>/g, '') + '<style>body { visibility: visible !important; } .orders-startup-status, .doke-document-preloader { display: none !important; }</style>';
    for (const width of [1280, 390]) {
      for (const [data, asked] of [[{ viewer: 'bia' }, ''], [{ viewer: 'bia', empty: true }, ''], [{ viewer: 'bia', empty: true }, '?tipo=produtos']]) {
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        await page.route(origin + '/pedidos.html*', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: real }));
        await page.goto(origin + '/pedidos.html' + asked);
        await page.evaluate(fake, data);
        await page.evaluate(() => { window.DokeSupabase = { getClient: () => window.api }; });
        for (const script of ['profile-products', 'product-orders', 'orders-products']) await page.addScriptTag({ url: origin + '/assets/js/components/' + script + '.js' });
        const bar = page.locator('[data-orders-kind]');
        if (data.empty && !asked) {
          await page.waitForTimeout(300);
          assert.deepStrictEqual([await bar.isHidden(), await page.locator('[data-orders-products]').isHidden()], [true, true]);
        } else if (data.empty) {
          await page.getByText('Nenhum pedido de produto').waitFor();
        } else {
          await page.getByRole('button', { name: 'Produtos 1' }).waitFor({ timeout: 5000 }).catch(async (e) => { console.log(await page.evaluate(() => { const b = document.querySelector('[data-orders-kind]'); let p = b, chain = []; while (p) { const c = getComputedStyle(p); chain.push(p.tagName + '.' + p.className.slice(0, 30) + ' ' + c.display + ' ' + c.visibility + ' h=' + p.hidden); p = p.parentElement; } return { html: b.outerHTML.slice(0, 600), chain }; })); throw e; });
          // Em "Todos" o cancelado fica de fora; em "Produtos" aparece.
          assert.strictEqual(await page.locator('.orders-product__card:visible').count(), 1);
          if (shots) await page.screenshot({ path: shots + '/pedidos-junto-' + width + '.png' });
          await page.getByRole('button', { name: 'Serviços', exact: true }).click();
          assert.strictEqual(await page.locator('[data-orders-products]').isHidden(), true);
          await page.getByRole('button', { name: 'Produtos 1' }).click();
          assert.strictEqual(await page.locator('.orders-product__card:visible').count(), 2);
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sem sobra lateral em ' + width);
        }
        await page.close();
      }
    }
    console.log('Product orders: PASS');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
