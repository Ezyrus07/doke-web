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
  && html.includes('href="produtos.html?ver=pedidos"'), 'Produtos não leva aos pedidos, ou Pedidos não mostra os de produto.');
const PAGE = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
  + html.match(/<link[^>]*stylesheet[^>]*>/g).join('') + '<body data-page="produtos"><main><section class="store" data-store><div id="box"></div></section></main>';

// Banco de mentira. As regras de verdade estão em supabase/tests/119.
function fake({ viewer, fail = false, empty = false }) {
  const order = (id, extra) => ({ id, buyer_id: 'ana', seller_id: 'bia', method: 'delivery', status: 'awaiting_shipping',
    items_cents: 1800, shipping_cents: null, district: 'Pituba', city: 'Salvador', state: 'BA', postal_code: '41810000', ...extra });
  const db = { product_orders: empty ? [] : [order('o1'), order('o2', { status: 'cancelled' })],
    product_order_items: [{ order_id: 'o1', line: 1, name: 'Bolo', variant_label: 'Único', quantity: 2 }, { order_id: 'o2', line: 1, name: 'Torta', variant_label: 'Grande', quantity: 1 }],
    user_profiles: [{ user_id: 'ana', username: 'ana' }, { user_id: 'bia', username: 'bia' }],
    product_reviews: [],
    products: [],
    rental_hidden: [],
    rental_requests: empty ? [] : [{ id: 'r1', product_id: 'p1', item_name: 'Furadeira', renter_id: 'ana', owner_id: 'bia',
      starts_on: '2099-01-05', ends_on: '2099-01-07', rent_cents: 7000, deposit_cents: 15000, status: 'requested' }],
    product_order_addresses: [{ order_id: 'o1', recipient: 'Ana Souza', street: 'Rua das Flores', number: '10', complement: null, postal_code: '41810000' }] };
  if (window.stage) Object.assign(db.product_orders[0], { status: window.stage, shipping_cents: 700 });
  if (window.declined) Object.assign(db.product_orders[0], { refund_declined_at: '2026-12-27T11:00:00Z', refund_declined_reason: 'Saiu inteiro' });
  if (window.asked) Object.assign(db.product_orders[0], { refund_requested_at: '2026-12-27T10:00:00Z', refund_reason: 'Comprei por engano' });
  window.log = [];
  window.photoWrites = [];
  window.reviewReads = [];
  window.DokeDialog = { confirm: async () => true };
  window.DokeDeclineReasonDialog = { SKIP: 'Prefiro não explicar', request: async (o) => { window.confirmed = o.message; window.kind = o.kind; return window.reason ?? 'Imprevisto'; } };
  const query = (table) => {
    const tests = [];
    const q = { select: () => q, order: () => q, limit: () => q,
      eq: (k, v) => { tests.push((r) => r[k] === v); return q; },
      in: (k, v) => { tests.push((r) => v.includes(r[k])); return q; },
      then: (resolve) => resolve({ data: db[table].filter((r) => tests.every((t) => t(r))
        && (table !== 'product_orders' || [r.buyer_id, r.seller_id].includes(viewer))), error: null }) };
    return q;
  };
  // Como o Supabase de verdade: a chamada só tem then, não tem catch.
  const thenable = (promise) => ({ then: (ok, fail) => promise.then(ok, fail) });
  window.api = { auth: { getSession: async () => ({ data: { session: viewer ? { user: { id: viewer } } : null } }) }, from: query,
    storage: { from: (bucket) => ({
      remove: async (paths) => { window.photoWrites.push(['remove', bucket, paths]); return { error: null }; },
      upload: async (pathname, _file, options) => { window.photoWrites.push(['upload', bucket, pathname, options.contentType]); return { error: null }; }
    }) },
    rpc: (name, args) => thenable((async () => {
      if (name === 'list_my_product_order_reviews') {
        window.reviewReads.push(args.p_order_ids);
        const owned = db.product_orders.filter((row) => row.buyer_id === viewer && args.p_order_ids.includes(row.id));
        return { data: db.product_reviews.filter((review) => owned.some((order) => order.id === review.order_id)), error: null };
      }
      // A atualização dos aluguéis vencidos não é um comando da pessoa.
      if (name === 'sync_rentals' || name === 'sync_product_refunds') return { error: null };
      if (name === 'list_rental_renter_ratings') return { data: [], error: null };
      window.log.push([name, args]);
      if (fail) return { error: { message: 'fora do ar' } };
      const found = db.product_orders.find((r) => r.id === args.p_order_id);
      if (name === 'cancel_product_order') found.status = 'cancelled';
      else if (name === 'pay_product_order_test') found.status = 'paid';
      else if (name === 'request_product_refund') found.refund_requested_at = '2026-12-27T10:00:00Z';
      else if (name === 'answer_product_refund') found.status = args.p_accept ? 'refunded' : found.status;
      else if (name === 'confirm_product_received') found.received_at = '2026-12-27T12:00:00Z';
      else if (name === 'rate_product') db.product_reviews.push({ order_id: args.p_order_id, product_id: args.p_product_id, rating: args.p_rating });
      else Object.assign(found, { shipping_cents: args.p_cents, status: 'awaiting_payment' });
      return { error: null };
    })()) };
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
    // bia vende e ana compra.
    await tab.evaluate((sales) => { window.side = sales; }, data.viewer === 'bia');
    for (const script of ['core/order-turn.js', 'components/profile-products.js', 'components/product-orders.js']) await tab.addScriptTag({ url: origin + '/assets/js/' + script });
    await tab.evaluate(() => window.KontratProductOrders.render(document.querySelector('#box'), window.api, { sales: window.side }));
    return tab;
  };
  const shots = process.env.SHOTS;
  try {
    for (const width of [1280, 820, 390]) {
      let tab = await open({ viewer: 'bia' }, width);
      // Venda e compra na mesma lista, cada uma dizendo o que é.
      assert.match(await tab.locator('#box').textContent(), /Informe o frete.*@ana.*Bolo2 unidades.*18,00.*Pituba, Salvador\/BA/s);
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
      assert.match(await tab.locator('#box').textContent(), /Aguardando o frete.*@bia.*Frete a informar/s);
      assert.strictEqual(await tab.getByLabel('Valor do frete').count(), 0);
      // Cancelado não tem mais o que fazer.
      assert.strictEqual(await tab.getByRole('button', { name: 'Cancelar pedido' }).count(), 1);
      await tab.getByRole('button', { name: 'Cancelar pedido' }).click();
      await tab.waitForFunction(() => !document.querySelector('.orders-product__card button'));
      assert.deepStrictEqual(await tab.evaluate(() => window.log), [['cancel_product_order', { p_order_id: 'o1', p_reason: 'Imprevisto' }]]);
      await tab.close();
    }
    // Endereço: rua e CEP vêm da linha protegida; sem ela, quem vende fica só com o bairro e a cidade.
    {
      const tab = await open({ viewer: 'ana' }, 390);
      for (const hidden of [false, true]) {
        await tab.evaluate(() => { window.stage = 'paid'; });
        await tab.evaluate(fake, { viewer: 'bia' });
        await tab.evaluate((gone) => {
          const from = window.api.from;
          window.api.from = (table) => gone && table === 'product_order_addresses'
            ? { select: () => ({ in: async () => ({ data: [], error: null }) }) } : from(table);
        }, hidden);
        await tab.evaluate(() => window.KontratProductOrders.render(document.querySelector('#box'), window.api, { sales: true }));
        const text = await tab.locator('#box').textContent();
        if (hidden) assert.doesNotMatch(text, /Rua das Flores|CEP/);
        else assert.match(text, /Rua das Flores, 10.*CEP 41810-000/s);
        await tab.evaluate(() => { window.stage = undefined; });
      }
      await tab.close();
    }
    // Pagamento de teste: a janela mostra o total do pedido, e pago não dá mais para cancelar.
    {
      const tab = await open({ viewer: 'ana' }, 390);
      await tab.addScriptTag({ url: origin + '/assets/js/components/payment/test-payment-dialog.js' });
      await tab.evaluate(async () => { window.stage = 'awaiting_payment'; });
      await tab.evaluate(fake, { viewer: 'ana' });
      await tab.evaluate(() => window.KontratProductOrders.render(document.querySelector('#box'), window.api));
      await tab.getByRole('button', { name: 'Pagar', exact: true }).click();
      const dialog = tab.locator('[data-test-payment-dialog]');
      assert.match(await dialog.textContent(), /25,00.*nada é cobrado/s);
      assert.doesNotMatch(await dialog.textContent(), /pontos/);
      await tab.getByRole('button', { name: 'Confirmar pagamento' }).click();
      await tab.getByRole('button', { name: 'Voltar ao pedido' }).click();
      assert.deepStrictEqual(await tab.evaluate(() => window.log), [['pay_product_order_test', { p_order_id: 'o1', p_expected_cents: 2500, p_method: 'pix' }]]);
      assert.match(await tab.locator('.orders-product__card').first().textContent(), /Pago.*Entrega.*25,00/s);
      assert.deepStrictEqual(await tab.locator('.orders-product__card').first().locator('button').allTextContents(), ['Recebi o produto', 'Tive um problema']);
      await tab.evaluate(() => { window.stage = 'paid'; });
      await tab.evaluate(fake, { viewer: 'bia' });
      await tab.evaluate(() => window.KontratProductOrders.render(document.querySelector('#box'), window.api, { sales: true }));
      assert.match(await tab.locator('#box').textContent(), /Pago · separe o pedido.*Ana Souza · Rua das Flores, 10/s);
      await tab.close();
    }
    // Recebeu e avaliou: a nota é obrigatória, a foto vai para a pasta de quem avalia e não se avalia duas vezes.
    {
      const tab = await open({ viewer: 'ana' }, 390);
      for (const file of ['chat-dialog', 'review-dialog']) await tab.addScriptTag({ url: origin + '/assets/js/components/' + file + '.js' });
      await tab.evaluate(() => { window.stage = 'paid'; });
      await tab.evaluate(fake, { viewer: 'ana' });
      await tab.evaluate(() => {
        window.sent = [];
        window.DokeSupabase = { getClient: () => window.api };
        window.DokePortfolioComposer = { shrink: async (file) => file };
        window.api.storage = { from: () => ({ upload: async (path) => { window.sent.push(path); return { error: null }; }, remove: async () => ({}) }) };
      });
      await tab.evaluate(async () => {
        const base = window.api.from;
        window.api.from = (table) => { const q = base(table); if (table === 'product_order_items') { const then = q.then; q.then = (resolve) => then((result) => resolve({ ...result, data: result.data.map((row) => ({ ...row, product_id: 'p-' + row.order_id })) })); } return q; };
        await window.KontratProductOrders.render(document.querySelector('#box'), window.api);
      });
      const first = tab.locator('.orders-product__card', { hasText: 'Bolo' });
      assert.strictEqual(await first.getByRole('button', { name: 'Avaliar' }).count(), 0);
      await first.getByRole('button', { name: 'Recebi o produto' }).click();
      // A janela abre sozinha depois de confirmar o recebimento.
      const send = tab.getByRole('button', { name: 'Enviar avaliação' });
      assert.strictEqual(await send.isDisabled(), true);
      await tab.locator('label[for="doke-review-rating-4"]').click();
      await tab.locator('[data-review-photos]').setInputFiles({ name: 'chegou.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('foto') });
      await send.click();
      await tab.getByText('Sua avaliação: ★★★★☆').waitFor();
      const log = await tab.evaluate(() => window.log);
      assert.deepStrictEqual(log.map((entry) => entry[0]), ['confirm_product_received', 'rate_product']);
      assert.deepStrictEqual(await tab.evaluate(() => window.reviewReads), [['o1'], ['o1']]);
      assert.strictEqual(log[1][1].p_rating, 4);
      assert.strictEqual(log[1][1].p_photos.length, 1);
      assert.match((await tab.evaluate(() => window.sent))[0], /^ana\//);
      assert.match(await first.textContent(), /^Recebido/);
      assert.deepStrictEqual(await first.locator('button').allTextContents(), ['Tive um problema']);
      // Recebido desce para o histórico e dá para comprar de novo.
      assert.strictEqual(await tab.locator('#box h2 + ul .orders-product__card').count(), 1);
      const done = tab.locator('#box h2 + ul .orders-product__card');
      assert.strictEqual(await done.getByRole('link', { name: 'Comprar de novo' }).getAttribute('href'), 'produto.html?id=p-o1');
      await tab.close();
    }
    // Enquanto os pedidos não chegam, o esqueleto ocupa o lugar deles.
    {
      const tab = await open({ viewer: 'ana' }, 390);
      await tab.evaluate(() => {
        window.api.auth.getSession = () => new Promise(() => {});
        window.KontratProductOrders.render(document.querySelector('#box'), window.api);
      });
      assert.strictEqual(await tab.locator('#box .orders-skeleton .orders-product__card').count(), 2);
      await tab.close();
    }
    // Reembolso: quem comprou escreve o motivo; quem vende vê, recusa com motivo ou reembolsa.
    {
      const tab = await open({ viewer: 'ana' }, 390);
      for (const script of ['chat-dialog', 'submit-dialog', 'review-dialog']) await tab.addScriptTag({ url: origin + '/assets/js/components/' + script + '.js' });
      const show = (viewer) => tab.evaluate(fake, { viewer }).then(() => tab.evaluate((sales) => window.KontratProductOrders.render(document.querySelector('#box'), window.api, { sales }), viewer === 'bia'));
      await tab.evaluate(() => { window.stage = 'paid'; });
      await show('ana');
      await tab.getByRole('button', { name: 'Tive um problema' }).click();
      await tab.getByRole('button', { name: 'Chegou quebrado ou estragado' }).click();
      await tab.getByLabel('Motivo').fill('curto');
      await tab.locator('[data-dialog-confirm]').click();
      await tab.getByText('Escreva pelo menos 10 letras.').waitFor();
      assert.deepStrictEqual(await tab.evaluate(() => window.log), []);
      await tab.getByLabel('Motivo').fill('Comprei por engano');
      await tab.locator('[data-dialog-confirm]').click();
      await tab.waitForFunction(() => window.log.length === 1);
      assert.deepStrictEqual(await tab.evaluate(() => window.log[0]), ['request_product_refund', { p_order_id: 'o1', p_reason: 'Chegou quebrado ou estragado. Comprei por engano', p_photo: null }]);
      await tab.getByRole('heading', { name: 'Problema enviado' }).waitFor();
      assert.strictEqual(await tab.locator('dialog .doke-success-check').count(), 1);
      await tab.getByRole('link', { name: 'Entendi' }).click();
      await show('ana');
      await tab.evaluate(() => { window.DokePortfolioComposer = { shrink: async (file) => file }; });
      await tab.getByRole('button', { name: 'Tive um problema' }).click();
      await tab.getByRole('button', { name: 'Chegou quebrado ou estragado' }).click();
      await tab.getByLabel('Motivo').fill('Chegou com avaria');
      await tab.locator('[data-doke-chat-dialog] input[type="file"]').setInputFiles({
        name: 'foto.png', mimeType: 'image/png', buffer: Buffer.from('foto sintética')
      });
      await tab.locator('[data-dialog-confirm]').click();
      await tab.getByRole('heading', { name: 'Problema enviado' }).waitFor();
      assert.deepStrictEqual(await tab.evaluate(() => window.photoWrites), [
        ['remove', 'product-problem-media', ['ana/o1']],
        ['upload', 'product-problem-media', 'ana/o1', 'image/png']
      ]);
      assert.deepStrictEqual(await tab.evaluate(() => window.log[0]), ['request_product_refund',
        { p_order_id: 'o1', p_reason: 'Chegou quebrado ou estragado. Chegou com avaria', p_photo: 'o1' }]);
      await tab.getByRole('link', { name: 'Entendi' }).click();
      await tab.evaluate(() => { window.asked = true; });
      // Conversar leva para Mensagens; quem não pode recebe o aviso.
      await show('ana');
      await tab.route('**/mensagens.html?**', (route) => route.fulfill({ status: 204 }));
      await tab.evaluate(() => {
        const base = window.api.rpc;
        window.api.rpc = async (name, args) => name === 'open_product_order_conversation'
          ? (window.blocked ? { data: null, error: new Error('42501') } : (window.opened = 'c1', { data: null, error: new Error('42501') })) : base(name, args);
        window.blocked = true;
      });
      await tab.getByRole('button', { name: 'Conversar' }).click();
      await tab.getByText('Não foi possível abrir a conversa.').waitFor();
      await tab.evaluate(() => { window.api.rpc = ((base) => async (name, args) => name === 'open_product_order_conversation' ? { data: 'c1', error: null } : base(name, args))(window.api.rpc); });
      const leaving = tab.waitForRequest((request) => request.url().includes('mensagens.html?conversation=c1'));
      await tab.getByRole('button', { name: 'Conversar' }).click();
      await leaving;
      await show('bia');
      assert.match(await tab.locator('#box').textContent(), /Informou um problema: Comprei por engano/);
      // Recusar envia o motivo e a janela de envio termina.
      await tab.getByRole('button', { name: 'Não aceitar' }).click();
      await tab.getByLabel('Motivo').fill('Saiu daqui inteiro');
      await tab.locator('[data-dialog-confirm]').click();
      await tab.getByRole('heading', { name: 'Resposta enviada' }).waitFor({ timeout: 10000 });
      assert.deepStrictEqual(await tab.evaluate(() => window.log), [['answer_product_refund', { p_order_id: 'o1', p_accept: false, p_reason: 'Saiu daqui inteiro' }]]);
      await tab.getByRole('link', { name: 'Entendi' }).click();
      await tab.evaluate(() => { window.log = []; });
      await tab.getByRole('button', { name: 'Aceitar', exact: true }).click();
      await tab.locator('#box h2 + ul').getByText('Reembolsado').waitFor();
      assert.deepStrictEqual(await tab.evaluate(() => window.log), [['answer_product_refund', { p_order_id: 'o1', p_accept: true, p_reason: '' }]]);
      await tab.close();
    }
    // Sem acordo: a equipe entra sozinha.
    {
      const tab = await open({ viewer: 'ana' }, 390);
      for (const script of ['chat-dialog', 'submit-dialog']) await tab.addScriptTag({ url: origin + '/assets/js/components/' + script + '.js' });
      await tab.evaluate(() => { window.stage = 'paid'; window.asked = true; });
      const show = () => tab.evaluate(fake, { viewer: 'ana' }).then(() => tab.evaluate(() => {
        window.DokeDialog = { confirm: async () => true };
  window.DokeDeclineReasonDialog = { SKIP: 'Prefiro não explicar', request: async (o) => { window.confirmed = o.message; window.kind = o.kind; return window.reason ?? 'Imprevisto'; } };
        return window.KontratProductOrders.render(document.querySelector('#box'), window.api);
      }));
      // Sem resposta: diz até quando e que a equipe entra sozinha. Não há botão para chamar.
      await show();
      assert.match(await tab.locator('#box').textContent(), /Sem resposta até .+, a equipe decide\./);
      await tab.evaluate(() => { window.declined = true; });
      await show();
      assert.match(await tab.locator('#box').textContent(), /A equipe vai decidir\./);
      assert.strictEqual(await tab.getByRole('button', { name: 'Pedir ajuda da equipe' }).count(), 0);
      await tab.close();
    }
    // Fila da equipe: decidir, contatar cada lado e não mostrar nada a quem não é administrador.
    for (const allowed of [true, false]) {
      const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
      await page.goto(origin + '/');
      await page.evaluate((isAdmin) => {
        document.body.innerHTML = '<strong data-admin-stat="disputes">2</strong><div data-admin-kind hidden><button data-admin-kind-tab="services">Serviços<strong data-admin-stat="dispute-services">2</strong></button><button data-admin-kind-tab="products">Produtos<strong data-admin-stat="product-cases" hidden></strong></button><button data-admin-kind-tab="sellers">Vendedores<strong data-admin-stat="sellers" hidden></strong></button></div><div data-admin-disputes>serviço</div><div data-admin-product-cases hidden></div><div data-admin-sellers hidden></div>';
        window.log = [];
        window.rentalPhotoReads = [];
        window.photoRequests = [];
        window.photoAlerts = [];
        let open = true;
        window.DokeDialog = { confirm: async () => true, alert: (message) => window.photoAlerts.push(message) };
        window.KontratSupportTickets = { open: async (id) => window.log.push(['ticket', id]) };
        const storage = { from: (bucket) => ({
          download: async (path, _options, request) => {
            if (bucket === 'rental-photos') {
              window.rentalPhotoReads.push([bucket, path, request?.cache]);
              if (window.rentalCaseClosed) return { error: { statusCode: 403 } };
            } else {
              window.photoRequests.push(['download', bucket, path, request?.cache]);
              if (!isAdmin || window.disputeClosed) return { data: null, error: { statusCode: 403 } };
            }
            return { data: await new Promise((resolve) => document.createElement('canvas').toBlob(resolve)), error: null };
          },
          createSignedUrl: () => {
            window.photoRequests.push(['signed', bucket]);
            throw new Error('O painel não deve assinar a foto da disputa');
          }
        }) };
        window.DokeSupabase = { getClient: () => ({ storage, rpc: async (name, args) => {
          if (name === 'sync_product_refunds') return { error: null };
          if (name === 'list_product_refund_cases') return !isAdmin ? { data: null, error: { code: '42501' } } : { data: open ? [{ order_id: 'o1', buyer_username: 'ana', seller_username: 'bia', items: '1 × Bolo', total_cents: 1600, reason: 'Chegou quebrado', declined_reason: 'Saiu inteiro', received: false, photo_path: 'ana/foto-o1' }] : [], error: null };
          if (name === 'decide_product_refund_case' && !args.p_accept && !args.p_reason) return { data: null, error: new Error('DOKE_REASON_REQUIRED') };
          if (name === 'list_rental_cases') return !isAdmin ? { data: null, error: { code: '42501' } } : { data: window.judged ? [] : [{ rental_id: 'r1', item_name: 'Furadeira', renter_username: 'ana', owner_username: 'bia', rent_cents: 3500, deposit_cents: 15000, opened_by_owner: true, asked_cents: 5000, reason: 'Voltou quebrada', answer: 'Já veio assim', received: true, returned: true, photo_paths: [null, 'ana/devolucao', 'bia/problema'] }], error: null };
          if (name === 'decide_rental_case') window.judged = true;
          if (name === 'list_seller_penalties') return !isAdmin ? { data: null, error: { code: '42501' } } : { data: [
            { user_id: 'u1', username: 'bia', warnings: 3, suspended_at: window.lifted ? null : '2026-12-27T12:00:00Z' }, { user_id: 'u2', username: 'caio', warnings: 1, suspended_at: null }], error: null };
          if (name === 'lift_seller_suspension') window.lifted = true;
          window.log.push([name, args]);
          if (name === 'decide_product_refund_case') open = false;
          return { data: 't1', error: null };
        } }) };
      }, allowed);
      for (const script of ['components/chat-dialog.js', 'pages/admin-publication-reports.js']) await page.addScriptTag({ url: origin + '/assets/js/' + script });
      const box = page.locator('[data-admin-product-cases]');
      if (!allowed) {
        await page.waitForTimeout(300);
        assert.strictEqual(await box.innerHTML(), '');
        assert.strictEqual(await page.locator('[data-admin-sellers]').innerHTML(), '');
        assert.strictEqual(await page.locator('[data-admin-kind]').isHidden(), true);
        assert.deepStrictEqual(await page.evaluate(() => window.photoRequests), []);
      } else {
        // Um tipo por vez, cada um com o seu número; a aba soma os dois.
        await page.locator('[data-admin-kind-tab="products"]').click();
        assert.strictEqual(await page.locator('[data-admin-disputes]').isHidden(), true);
        assert.strictEqual(await page.locator('[data-admin-stat="product-cases"]').textContent(), '2');
        assert.strictEqual(await page.locator('[data-admin-stat="disputes"]').textContent(), '4');
        const photoButton = box.getByRole('button', { name: 'Ver foto', exact: true });
        const photoDialog = page.getByRole('dialog', { name: 'Foto da disputa' });
        await photoButton.click();
        const photo = photoDialog.getByRole('img', { name: 'Foto enviada na disputa' });
        const photoUrl = await photo.evaluate(async (image) => {
          await image.decode();
          return image.src;
        });
        assert.match(photoUrl, /^blob:/);
        await photoDialog.locator('.doke-close-button').click();
        await photoDialog.waitFor({ state: 'hidden' });
        assert.strictEqual(await page.evaluate((url) => fetch(url).then(() => true, () => false), photoUrl), false);

        // A fila ainda tem o cartão, mas o banco já encerrou a análise.
        await page.evaluate(() => { window.disputeClosed = true; });
        await photoButton.click();
        await page.waitForFunction(() => window.photoAlerts.length === 1);
        assert.strictEqual(await photoDialog.count(), 0);
        assert.deepStrictEqual(await page.evaluate(() => window.photoRequests), [
          ['download', 'product-problem-media', 'ana/foto-o1', 'no-store'],
          ['download', 'product-problem-media', 'ana/foto-o1', 'no-store']
        ]);
        await page.getByRole('button', { name: 'Contatar vendedor' }).click();
        await page.waitForFunction(() => window.log.length === 2);
        await page.getByRole('button', { name: 'Manter recusa' }).click();
        await page.locator('[data-dialog-confirm]').click();
        await page.getByText('Escreva o motivo.').waitFor();
        await page.getByLabel('Motivo').fill('Foto mostra inteiro');
        await page.locator('[data-dialog-confirm]').click();
        await page.waitForFunction(() => document.querySelectorAll('[data-admin-product-cases] article').length === 1);
        assert.deepStrictEqual(await page.evaluate(() => window.log.filter((entry) => entry[0] !== 'decide_product_refund_case' || entry[1].p_reason)), [
          ['open_product_support_ticket', { p_order_id: 'o1', p_party: 'seller' }], ['ticket', 't1'],
          ['decide_product_refund_case', { p_order_id: 'o1', p_accept: false, p_reason: 'Foto mostra inteiro' }]]);
        // Problema de aluguel na mesma fila: a equipe escolhe os valores e diz por quê.
        const rental = box.locator('article');
        assert.match(await rental.textContent(), /Furadeira.*@ana.*@bia.*O dono informou: Voltou quebrada.*R\$\s50,00.*Resposta: Já veio assim/s);
        const rentalPhotoButton = rental.getByRole('button', { name: 'Ver foto 2', exact: true });
        const preview = page.getByRole('dialog', { name: 'Foto do aluguel' });
        await rentalPhotoButton.click();
        const localUrl = await preview.getByRole('img').evaluate(async (image) => {
          await image.decode();
          return image.src;
        });
        assert.match(localUrl, /^blob:/);
        await preview.locator('.doke-close-button').click();
        await preview.waitFor({ state: 'hidden' });
        assert.equal(await page.evaluate((url) => fetch(url).then(() => true, () => false), localUrl), false);
        await page.evaluate(() => { window.rentalCaseClosed = true; window.photoAlerts = []; });
        await rentalPhotoButton.click();
        await page.waitForFunction(() => window.photoAlerts.length === 1);
        assert.equal(await preview.count(), 0);
        assert.deepEqual(await page.evaluate(() => window.rentalPhotoReads), [
          ['rental-photos', 'bia/problema', 'no-store'],
          ['rental-photos', 'bia/problema', 'no-store']
        ]);
        await rental.getByRole('button', { name: 'Decidir' }).click();
        await page.getByLabel('Caução para o dono').fill('30,00');
        await page.getByLabel('Diárias devolvidas').fill('0');
        await page.getByLabel('Motivo').fill('A foto mostra o estrago');
        await page.locator('[data-dialog-confirm]').click();
        await page.waitForFunction(() => !document.querySelector('[data-admin-product-cases] article'));
        assert.deepStrictEqual(await page.evaluate(() => window.log.filter((entry) => entry[0] === 'decide_rental_case')),
          [['decide_rental_case', { p_id: 'r1', p_owner_cents: 3000, p_refund_cents: 0, p_reason: 'A foto mostra o estrago' }]]);
        // Vendedores: aviso sem botão; pausado pode ser liberado.
        await page.locator('[data-admin-kind-tab="sellers"]').click();
        const sellers = page.locator('[data-admin-sellers]');
        assert.match(await sellers.textContent(), /@bia.*Pausado em.*@caio.*Aviso 1 de 3/);
        assert.strictEqual(await sellers.getByRole('button', { name: 'Liberar' }).count(), 1);
        await sellers.getByRole('button', { name: 'Liberar' }).click();
        await page.waitForFunction(() => !document.querySelector('[data-admin-sellers] button'));
        assert.deepStrictEqual(await page.evaluate(() => window.log.filter((entry) => entry[0] === 'lift_seller_suspension')), [['lift_seller_suspension', { p_user_id: 'u1' }]]);
      }
      await page.close();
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
      for (const script of ['core/order-turn.js', 'components/profile-products.js', 'components/product-orders.js']) await tab.addScriptTag({ url: origin + '/assets/js/' + script });
      await tab.evaluate(() => { document.querySelector('#box').append(window.KontratProductOrders.skeleton()); });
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
    await tab.locator('.orders-product__list').waitFor({ state: 'attached' });
    assert.strictEqual(await tab.locator('.orders-product__card').count(), 0);
    await tab.close();
    // A página de verdade: um lugar só, com Me pediram e Eu pedi para quem vende; carteira só em Me pediram.
    const real = orders.replace(/data-auth-guard="pending"/g, '').replace(/<script\b[\s\S]*?<\/script>/g, '')
      + '<style>body { visibility: visible !important; } .orders-startup-status, .doke-document-preloader { display: none !important; }</style>';
    for (const width of [1280, 820, 390]) {
      for (const [viewer, query, empty] of [['ana', '', false], ['ana', '', true], ['bia', '?aba=vendas', false], ['bia', '?aba=vendas', true]]) {
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        await page.route(origin + '/pedidos.html*', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: real }));
        await page.goto(origin + '/pedidos.html' + query);
        await page.evaluate(fake, { viewer, empty });
        await page.evaluate((id) => {
          window.DokeSupabase = { getClient: () => window.api };
          window.Doke = { session: { getCurrentUser: () => ({ id, role: id === 'bia' ? 'professional' : 'client' }) } };
        }, viewer);
        for (const script of ['core/navigation-registry', 'core/order-turn', 'components/profile-products', 'components/product-orders', 'components/rental-box', 'components/orders-products']) await page.addScriptTag({ url: origin + '/assets/js/' + script + '.js' });
        const tabs = page.locator('[data-orders-kind]');
        const products = page.locator('[data-orders-products]');
        // Produto nunca aparece misturado com serviço: tem aba própria nos dois lados.
        assert.strictEqual(await products.isHidden(), true);
        assert.strictEqual(await tabs.isVisible(), true);
        assert.strictEqual(await page.locator('[data-orders-wallet]').isVisible(), Boolean(query));
        assert.strictEqual(await page.locator('[data-orders-title]').textContent(), 'Pedidos');
        const sides = page.locator('[data-orders-side]');
        assert.strictEqual(await sides.isVisible(), viewer === 'bia', 'só quem vende escolhe o lado');
        if (viewer === 'bia') {
          assert.strictEqual(await sides.locator('[aria-current="page"]').textContent(), 'Me pediram');
          // O lado escolhido tem letra clara sobre o azul.
          const [text, back] = await sides.locator('[aria-current="page"]').evaluate((element) => [getComputedStyle(element).color, getComputedStyle(element).backgroundColor]);
          assert.notStrictEqual(text, back);
          assert.match(text, /rgb\(255, 255, 255\)/);
          // Com o mouse em cima, continua azul.
          await sides.locator('[aria-current="page"]').hover();
          await page.waitForTimeout(300);
          assert.strictEqual(await sides.locator('[aria-current="page"]').evaluate((element) => getComputedStyle(element).backgroundColor), back);
          await page.mouse.move(0, 0);
          // A barra não pode subir no lado sem Carteira.
          const top = () => sides.evaluate((element) => element.getBoundingClientRect().top);
          const withWallet = await top();
          await page.locator('[data-orders-wallet]').evaluate((element) => { element.hidden = true; });
          assert.strictEqual(await top(), withWallet, 'a barra mudou de altura em ' + width);
          await page.locator('[data-orders-wallet]').evaluate((element) => { element.hidden = false; });
          assert.strictEqual(await sides.getByRole('link', { name: 'Eu pedi' }).getAttribute('href'), 'pedidos.html');
        }
        // Produto e aluguel dividem uma aba, como em Compras e aluguéis da página de Produtos.
        assert.deepStrictEqual((await tabs.locator('button').allTextContents()).map((text) => text.replace(/\d+/g, '').trim()),
          ['Serviços', query ? 'Vendas e aluguéis' : 'Compras e aluguéis']);
        await tabs.getByRole('button', { name: /e aluguéis/ }).click();
        const rentals = page.locator('[data-orders-rentals]');
        // Em nenhuma largura os serviços aparecem junto de outra aba.
        assert.strictEqual(await page.evaluate(() => getComputedStyle(document.querySelector('.orders-list')).display), 'none', 'serviços escondidos em ' + width);
        if (empty) {
          await page.getByText(query ? 'Você ainda não vendeu nem alugou nada.' : 'Você ainda não comprou nem alugou nada.').waitFor();
          assert.strictEqual(await page.locator('.orders-products .doke-empty-state:visible').count(), 1, 'um aviso de vazio só');
        } else {
          await products.locator('.orders-product__card').first().waitFor();
          if (query) await page.getByText('Informe o frete').waitFor();
          const card = rentals.locator('.orders-product__card');
          assert.match(await card.textContent(), /Esperando resposta.*Furadeira.*05\/01 a 07\/01.*70,00/s);
          assert.deepStrictEqual(await card.locator('button').allTextContents(), query ? ['Aceitar', 'Recusar'] : ['Mudar data', 'Cancelar pedido']);
          assert.strictEqual(await card.evaluate((element) => element.classList.contains('orders-product__card--action')), Boolean(query));
          // O número da aba soma o que espera a pessoa nos dois.
          const waiting = await page.locator('.orders-products .orders-product__card--action').count();
          const badge = tabs.locator('[data-orders-kind-waiting]');
          assert.strictEqual(await badge.isVisible(), waiting > 0);
          if (waiting) assert.strictEqual(await badge.textContent(), String(waiting));
          // Trocar de lado mantém a aba em que a pessoa está.
          if (viewer === 'bia') assert.strictEqual(await sides.getByRole('link', { name: 'Eu pedi' }).getAttribute('href'), 'pedidos.html?tipo=itens');
          if (process.env.SHOTS) await page.waitForTimeout(500);
          if (process.env.SHOTS && query) await page.screenshot({ path: process.env.SHOTS + '/pedidos-' + width + '.png' });
        }
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sem sobra lateral em ' + width);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'aluguel sem sobra lateral em ' + width);
        await page.close();
      }
    }
    console.log('Product orders: PASS');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });

// A conversa do pedido de produto não tem pedido de serviço: em Mensagens ela abre direta, sem trava de aceite.
{
  const vm = require('vm');
  const source = require('fs').readFileSync(require('path').join(__dirname, '../assets/js/repositories/messages-repository.js'), 'utf8')
    .replace('var PROVIDER_ATTRIBUTE', 'root.__map = mapRemoteConversation;\n  var PROVIDER_ATTRIBUTE');
  const sandbox = { Doke: { repositories: {} }, localStorage: { getItem: () => JSON.stringify({ user: { id: 'B', role: 'client' } }), setItem() {} },
    document: { documentElement: { setAttribute() {} } }, addEventListener() {}, dispatchEvent() {}, console };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  const chat = sandbox.__map({ id: 'c1', client_id: 'B', professional_id: 'S', metadata: { lastSeen: 'Pedido: 1 × Bolo' } }, [], new Map([['S', '@gabriel']]));
  assert.deepStrictEqual([chat.id, chat.group, chat.orderId, chat.peerName, chat.lastSeen], ['c1', 'contacts', '', '@gabriel', 'Pedido: 1 × Bolo']);
}
