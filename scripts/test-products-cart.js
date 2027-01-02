// Carrinho: entrar no carrinho, mudar quantidade, tirar, endereço; sem conta não mexe em nada.
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const page = (file) => fs.readFileSync(path.join(root, file), 'utf8')
  .replace(/<script[\s\S]*?<\/script>/g, '')
  .replace(/<section class="doke-document-preloader"[\s\S]*?<\/section>/, '');

// Banco de mentira. As regras de verdade estão em supabase/tests/118.
function fake({ viewer, items = [], address = null, fail = false }) {
  const row = (id, extra) => ({ id, seller_id: 'dono', category_id: 'comidas', name: id, description: 'Feito em casa.',
    city: 'Salvador', state: 'BA', district: null, offers_pickup: true, offers_delivery: true, review_status: 'approved', paused: false,
    product_media: [], product_variants: [{ id: id + '-v', label: 'Único', price_cents: 1000, stock: 3, sort_order: 0 }], ...extra });
  const db = { products: [row('Bolo', { discount_percent: 10 }), row('Torta', { paused: true })], user_profiles: [{ user_id: 'dono', username: 'maria' }],
    cart_items: items.map(([variant_id, quantity]) => ({ variant_id, quantity, user_id: viewer })),
    delivery_addresses: address ? [{ user_id: viewer, ...address }] : [] };
  window.log = [];
  window.went = [];
  window.DokeNavigate = (address) => window.went.push(address);
  const query = (table) => {
    const tests = [];
    let write = null;
    const q = { select: () => q, order: () => q, limit: () => q,
      eq: (k, v) => { tests.push((r) => r[k] === v); return q; },
      in: (k, v) => { tests.push((r) => v.includes(r[k])); return q; },
      insert: (data) => { write = ['insert', data]; return q; },
      update: (data) => { write = ['update', data]; return q; },
      delete: () => { write = ['delete']; return q; },
      then: (resolve) => {
        const source = table === 'product_variants' ? db.products.flatMap((p) => p.product_variants.map((v) => Object.assign(v, { product_id: p.id }))) : db[table] || [];
        const data = source.filter((r) => tests.every((t) => t(r)));
        if (write) window.log.push([write[0], table, write[1] || null]);
        if (write && fail) return resolve({ data: null, error: { message: 'fora do ar' } });
        if (write?.[0] === 'insert') {
          if (table === 'cart_items' && source.some((r) => r.variant_id === write[1].variant_id)) return resolve({ error: { code: '23505' } });
          source.push({ quantity: 1, user_id: viewer, ...write[1] });
        }
        if (write?.[0] === 'update') data.forEach((r) => Object.assign(r, write[1]));
        if (write?.[0] === 'delete') data.forEach((r) => source.splice(source.indexOf(r), 1));
        resolve({ data, error: null });
      } };
    return q;
  };
  window.DokeSupabase = { getClient: () => ({
    rpc: async (name, args) => { window.log.push(['rpc', name, args]); return { error: fail ? { message: 'DOKE_CART_CHANGED' } : null }; },
    auth: { getSession: async () => ({ data: { session: viewer ? { user: { id: viewer } } : null } }) },
    from: query,
    storage: { from: () => ({ createSignedUrls: async () => ({ data: [] }) }) }
  }) };
  window.Doke = { services: { postalCode: { lookup: async () => ({ street: 'Rua das Flores', neighborhood: 'Pituba', city: 'Salvador', state: 'BA' }) } } };
}

(async () => {
  const server = http.createServer((request, response) => {
    const url = request.url.split('?')[0];
    if (url.endsWith('.html')) { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return response.end(page(url.slice(1))); }
    const file = path.join(root, decodeURIComponent(url));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const shots = process.env.SHOTS;
  const open = async (address, data, width = 1280, pageScript = 'pages/produtos.js') => {
    const tab = await browser.newPage({ viewport: { width, height: 900 } });
    await tab.goto(origin + address);
    await tab.evaluate(fake, data);
    for (const script of ['components/profile-products.js', 'components/store-card.js', 'components/product-view.js', 'components/submit-dialog.js', 'components/delivery-address.js', 'components/cart.js', pageScript]) {
      await tab.addScriptTag({ url: origin + '/assets/js/' + script });
    }
    return tab;
  };
  const product = (data) => open('/produto.html?id=Bolo', data, 1280, 'pages/produto.js');
  const cart = (data, width) => open('/produtos.html?ver=carrinho', data, width);
  try {
    let tab = await product({ viewer: 'outro' });
    await tab.getByRole('button', { name: 'Adicionar ao carrinho' }).click();
    await tab.getByText('Adicionado ao carrinho.').waitFor();
    assert.strictEqual(await tab.getByRole('link', { name: 'Ver carrinho' }).getAttribute('href'), 'produtos.html?ver=carrinho');
    assert.deepStrictEqual(await tab.evaluate(() => window.log), [['insert', 'cart_items', { variant_id: 'Bolo-v' }]]);
    await tab.getByRole('button', { name: 'Adicionar ao carrinho' }).click();
    await tab.getByText('já está no carrinho').waitFor();
    await tab.close();
    tab = await product({ viewer: 'outro', fail: true });
    await tab.getByRole('button', { name: 'Adicionar ao carrinho' }).click();
    await tab.getByText('Não foi possível adicionar').waitFor();
    await tab.close();

    // Sem conta: o carrinho pede para entrar e nada é gravado.
    tab = await cart({ viewer: null });
    await tab.getByText('Entre para ver o seu carrinho').waitFor();
    assert.deepStrictEqual(await tab.evaluate(() => window.log), []);
    await tab.close();
    tab = await cart({ viewer: 'outro' });
    await tab.getByText('Seu carrinho está vazio').waitFor();
    await tab.close();

    const address = { recipient: 'Ana Souza', postal_code: '41810000', street: 'Rua A', number: '5', complement: null, district: 'Pituba', city: 'Salvador', state: 'BA' };
    for (const width of [1280, 390]) {
      tab = await cart({ viewer: 'outro', address, items: [['Bolo-v', 1], ['Torta-v', 2]] }, width);
      await tab.locator('.cart__item').first().waitFor();
      // Pausado não entra no total; o preço já vem com o desconto.
      assert.match(await tab.locator('.cart__list').textContent(), /Bolo.*9,00.*Produto indisponível/s);
      assert.match(await tab.locator('.cart__total').textContent(), /9,00/);
      // Item fora da loja impede o pedido.
      assert.strictEqual(await tab.getByRole('button', { name: 'Fazer pedido' }).isDisabled(), true);
      // Só o item com problema fica marcado; o endereço vem antes do botão; com um vendedor, o nome não se repete.
      assert.match(await tab.locator('.cart__item--problem').textContent(), /indisponível/);
      assert.strictEqual(await tab.locator('.cart__item--problem').count(), 1);
      assert.ok(await tab.evaluate(() => document.querySelector('.cart__side > :first-child').textContent.startsWith('Endereço')));
      assert.strictEqual(await tab.locator('.cart__way legend').textContent(), 'Como receber');
      assert.strictEqual(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      if (shots) await tab.screenshot({ path: shots + '/carrinho-' + width + '.png', fullPage: true });
      await tab.getByRole('button', { name: 'Aumentar' }).click();
      await tab.waitForFunction(() => /18,00/.test(document.querySelector('.cart__total').textContent));
      await tab.getByRole('button', { name: 'Aumentar' }).click();
      await tab.waitForFunction(() => /27,00/.test(document.querySelector('.cart__total').textContent));
      // O estoque é o teto.
      assert.strictEqual(await tab.getByRole('button', { name: 'Aumentar' }).isDisabled(), true);
      await tab.getByRole('button', { name: 'Remover' }).last().click();
      await tab.waitForFunction(() => document.querySelectorAll('.cart__item').length === 1);
      await tab.getByRole('button', { name: 'Remover' }).click();
      await tab.getByText('Seu carrinho está vazio').waitFor();
      await tab.close();
    }

    // Primeiro endereço: campo errado avisa, o CEP completa, e grava uma vez.
    tab = await cart({ viewer: 'outro', items: [['Bolo-v', 1]] }, 390);
    await tab.getByRole('button', { name: 'Salvar endereço' }).click();
    await tab.getByText('Confira o campo "Quem recebe".').waitFor();
    await tab.getByLabel('Quem recebe').fill('Ana Souza');
    await tab.getByLabel('CEP').fill('41810-000');
    await tab.waitForFunction(() => document.querySelector('[name="street"]').value === 'Rua das Flores');
    await tab.getByLabel('Número').fill('10');
    if (shots) await tab.screenshot({ path: shots + '/carrinho-endereco.png', fullPage: true });
    await tab.getByRole('button', { name: 'Salvar endereço' }).click();
    await tab.getByRole('button', { name: 'Alterar', exact: true }).waitFor();
    assert.deepStrictEqual(await tab.evaluate(() => window.log), [['insert', 'delivery_addresses', { recipient: 'Ana Souza', postal_code: '41810000',
      street: 'Rua das Flores', number: '10', complement: null, district: 'Pituba', city: 'Salvador', state: 'BA' }]]);
    await tab.close();
    // Falha ao salvar: avisa e mantém o que foi digitado.
    // Entrega com valor fixo: entra no total e no que o banco confere; retirando, sai.
    tab = await cart({ viewer: 'outro', address, items: [['Bolo-v', 2]] });
    await tab.evaluate(async () => { (await window.DokeSupabase.getClient().from('products').select().eq('id', 'Bolo')).data[0].delivery_fee_cents = 700; });
    await tab.getByLabel('Retirar').check();
    await tab.getByLabel(/Entrega na cidade/).check();
    assert.match(await tab.locator('.cart__summary').textContent(), /Produtos.*18,00.*Entrega.*7,00.*Total.*25,00/s);
    await tab.getByLabel('Retirar').check();
    assert.doesNotMatch(await tab.locator('.cart__total').textContent(), /25,00/);
    await tab.getByLabel(/Entrega na cidade/).check();
    await tab.getByRole('button', { name: 'Fazer pedido' }).click();
    await tab.getByRole('heading', { name: 'Pedido enviado! 🎉' }).waitFor();
    assert.deepStrictEqual(await tab.evaluate(() => window.log.at(-1)[2].p_checkout), {
      items: [['Bolo-v', 2, 900]], shipping: { dono: ['delivery', 700] }
    });
    await tab.close();
    tab = await cart({ viewer: 'outro', address, items: [['Bolo-v', 1]], fail: true });
    await tab.getByRole('button', { name: 'Alterar', exact: true }).click();
    await tab.getByLabel('Número').fill('99');
    await tab.getByRole('button', { name: 'Salvar endereço' }).click();
    await tab.getByText('Não foi possível salvar o endereço').waitFor();
    assert.strictEqual(await tab.getByLabel('Número').inputValue(), '99');
    await tab.close();
    // Pedido: sem endereço não sai; com ele, vai com o total que a tela mostrou.
    tab = await cart({ viewer: 'outro', items: [['Bolo-v', 2]] });
    await tab.getByRole('button', { name: 'Fazer pedido' }).click();
    await tab.getByText('Salve o endereço de entrega primeiro.').waitFor();
    assert.deepStrictEqual(await tab.evaluate(() => window.log), []);
    // Retirando, não precisa de endereço.
    await tab.getByLabel('Retirar').check();
    await tab.getByRole('button', { name: 'Fazer pedido' }).click();
    // Janela de confirmação com o visto; a pessoa segue pelo botão.
    await tab.getByRole('heading', { name: 'Pedido enviado! 🎉' }).waitFor();
    assert.strictEqual(await tab.locator('dialog .doke-success-check').count(), 1);
    if (shots) await tab.screenshot({ path: shots + '/pedido-enviado.png' });
    await tab.getByRole('link', { name: 'Ver meu pedido' }).click();
    await tab.waitForFunction(() => window.went.length === 1);
    assert.deepStrictEqual(await tab.evaluate(() => [window.log, window.went]), [[['rpc', 'create_product_orders', {
      p_checkout: { items: [['Bolo-v', 2, 900]], shipping: { dono: ['pickup', 0] } }
    }]], ['produtos.html?ver=pedidos']]);
    await tab.close();
    tab = await cart({ viewer: 'outro', address, items: [['Bolo-v', 1]], fail: true });
    await tab.getByRole('button', { name: 'Fazer pedido' }).click();
    await tab.getByText('O carrinho mudou.').waitFor();
    assert.strictEqual(await tab.locator('dialog[open]').count(), 0, 'falha fecha a janela');
    assert.deepStrictEqual(await tab.evaluate(() => window.went), []);
    await tab.close();
    // Sem conta, o botão leva à tela de entrar e volta para o carrinho.
    tab = await cart({ viewer: null });
    assert.strictEqual(await tab.getByRole('link', { name: 'Entrar' }).getAttribute('href'), 'auth/login.html?next=' + encodeURIComponent('/produtos.html?ver=carrinho'));
    await tab.close();
    // Rua digitada enquanto o CEP responde não é trocada; o que veio vazio é completado.
    tab = await cart({ viewer: 'outro', items: [['Bolo-v', 1]] });
    await tab.getByLabel('CEP').waitFor();
    await tab.evaluate(() => { window.Doke.services.postalCode.lookup = () => new Promise((done) => { window.answer = () => done({ street: 'Rua das Flores', neighborhood: 'Pituba', city: 'Salvador', state: 'BA' }); }); });
    await tab.getByLabel('CEP').fill('41810000');
    await tab.getByLabel('Rua').fill('Minha rua');
    await tab.evaluate(() => window.answer());
    await tab.waitForFunction(() => document.querySelector('[name="city"]').value === 'Salvador');
    assert.strictEqual(await tab.getByLabel('Rua').inputValue(), 'Minha rua');
    await tab.close();
    // Sem rede na quantidade: avisa e os botões voltam.
    tab = await cart({ viewer: 'outro', address, items: [['Bolo-v', 1]], fail: true });
    await tab.getByRole('button', { name: 'Aumentar' }).click();
    await tab.getByText('Não foi possível mudar.').waitFor();
    assert.strictEqual(await tab.getByRole('button', { name: 'Aumentar' }).isDisabled(), false);
    await tab.close();
    // Sem rede ao remover: avisa e o item fica.
    tab = await cart({ viewer: 'outro', address, items: [['Bolo-v', 1]], fail: true });
    await tab.getByRole('button', { name: 'Remover' }).click();
    await tab.getByText('Não foi possível remover.').waitFor();
    assert.strictEqual(await tab.getByRole('button', { name: 'Remover' }).isDisabled(), false);
    await tab.close();
    // Item só de retirada saiu do carrinho: a entrega volta a valer para o que ficou.
    tab = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await tab.goto(origin + '/produtos.html?ver=carrinho');
    await tab.evaluate(fake, { viewer: 'outro', address, items: [['Bolo-v', 1], ['Torta-v', 1]] });
    await tab.evaluate(async () => {
      const client = window.DokeSupabase.getClient();
      const torta = (await client.from('products').select().eq('id', 'Torta')).data[0];
      Object.assign(torta, { paused: false, offers_delivery: false });
      window.DokeSupabase = { getClient: () => client };
    });
    for (const script of ['components/profile-products.js', 'components/store-card.js', 'components/delivery-address.js', 'components/cart.js', 'pages/produtos.js']) await tab.addScriptTag({ url: origin + '/assets/js/' + script });
    await tab.getByText('Só retirada').waitFor();
    await tab.getByRole('button', { name: 'Remover' }).last().click();
    await tab.getByLabel('Entrega na cidade (grátis)').waitFor();
    assert.strictEqual(await tab.getByLabel('Entrega na cidade (grátis)').isChecked(), true);
    await tab.close();
    // Enquanto o banco não responde, o esqueleto ocupa o lugar, sem botão nem sobra lateral.
    for (const width of [1280, 390]) {
      tab = await browser.newPage({ viewport: { width, height: 900 } });
      await tab.goto(origin + '/produtos.html?ver=carrinho');
      await tab.evaluate(fake, { viewer: 'outro' });
      await tab.evaluate(() => { const client = window.DokeSupabase.getClient(); client.auth.getSession = () => new Promise(() => {}); window.DokeSupabase = { getClient: () => client }; });
      for (const script of ['components/profile-products.js', 'components/store-card.js', 'components/delivery-address.js', 'components/cart.js', 'pages/produtos.js']) await tab.addScriptTag({ url: origin + '/assets/js/' + script });
      await tab.locator('.cart[aria-busy="true"] .cart-skeleton__photo').first().waitFor();
      assert.strictEqual(await tab.locator('.cart button').count(), 0);
      assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sem sobra lateral em ' + width);
      if (shots) await tab.screenshot({ path: shots + '/carrinho-esqueleto-' + width + '.png' });
      await tab.close();
    }
    // Primeiro endereço: nome da conta e CEP já informado vêm preenchidos, e o CEP completa a rua.
    tab = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await tab.goto(origin + '/produtos.html?ver=carrinho');
    await tab.evaluate(fake, { viewer: 'outro', items: [['Bolo-v', 1]] });
    await tab.evaluate(() => {
      const client = window.DokeSupabase.getClient();
      const from = client.from;
      const known = { user_profiles: [{ user_id: 'outro', display_name: 'Gabriel Teste' }], users: [{ id: 'outro', settings: { postalCode: '41810000' } }] };
      client.from = (table) => (table !== 'users' ? from(table) : { select: () => ({ eq: async () => ({ data: known.users }) }) });
      const inner = client.from;
      client.from = (table) => (table !== 'user_profiles' ? inner(table) : { select: () => ({ eq: async () => ({ data: known.user_profiles }), in: async () => ({ data: [] }) }) });
      window.DokeSupabase = { getClient: () => client };
    });
    for (const script of ['components/profile-products.js', 'components/store-card.js', 'components/delivery-address.js', 'components/cart.js', 'pages/produtos.js']) await tab.addScriptTag({ url: origin + '/assets/js/' + script });
    await tab.getByLabel('Quem recebe').waitFor();
    assert.strictEqual(await tab.getByLabel('Quem recebe').inputValue(), 'Gabriel Teste');
    assert.strictEqual(await tab.getByLabel('CEP').inputValue(), '41810000');
    await tab.waitForFunction(() => document.querySelector('input[name="street"]').value === 'Rua das Flores');
    assert.strictEqual(await tab.getByLabel('Número').evaluate((input) => input === document.activeElement), false);
    await tab.close();
    console.log('Products cart: PASS');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
