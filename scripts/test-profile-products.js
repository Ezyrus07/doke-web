// Produtos: publicar na página (sucesso), erros sem deixar resto e quem não tem permissão.
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png' };
const LIST = `<!doctype html><meta charset="utf-8">
<link rel="stylesheet" href="/assets/css/pages/profile-foundation.css">
<body class="profile-page-shell" style="padding:16px">
<section id="profile-products"><button class="doke-btn doke-btn--primary" data-product-add disabled>Vender um produto</button>
<div data-profile-products></div></section>`;
// A página de verdade, sem os scripts do site: entram só os do formulário, com um banco de mentira.
const FORM = () => fs.readFileSync(path.join(root, 'vender-produto.html'), 'utf8')
  .replace(/<script[\s\S]*?<\/script>/g, '')
  .replace(/<section class="doke-document-preloader"[\s\S]*?<\/section>/, '')
  .replace('data-auth-guard="pending"', '');
const PHOTO = { name: 'a.png', mimeType: 'image/png', buffer: fs.readFileSync(path.join(root, 'assets/img/kontrat-favicon.png')) };

// Banco de mentira, só o que a tela usa.
function fake({ viewer, offline = false, rows = [], failUpload = false, seller = true, penalties = [], pauses = [] }) {
  const log = window.log = [];
  const db = { products: rows, product_categories: [{ id: 'comidas', name: 'Comidas e doces' }], product_variants: [], product_media: [], seller_penalties: penalties, seller_suspensions: pauses };
  function query(table) {
    const q = { op: 'select', filters: [], value: null,
      select() { return q; }, order() { return q; },
      in() { return q; },
      eq(key, value) { q.filters.push([key, value]); return q; },
      insert(value) { q.op = 'insert'; q.value = value; return q; },
      update(value) { q.op = 'update'; q.value = value; return q; },
      delete() { q.op = 'delete'; return q; },
      then(resolve) {
        if (table === 'user_profiles') return resolve({ data: [{ user_id: viewer, username: 'maria', avatar_url: null }], error: null });
        const match = (row) => q.filters.every(([k, v]) => row[k] === v);
        if (q.op === 'insert') { const list = [].concat(q.value); log.push(['insert', table, list]);
          db[table].push(...list.map((row) => ({ paused: false, review_status: 'pending', ...row }))); }
        if (q.op === 'delete') { log.push(['delete', table]); db[table] = db[table].filter((row) => !match(row)); }
        // Variações que vieram dentro do produto de teste.
        const stored = () => table === 'product_variants' && !db[table].length ? db.products.flatMap((p) => p.product_variants || []) : db[table];
        let data = stored().filter(match);
        if (q.op === 'update') { log.push(['update', table, q.value]); data.forEach((row) => Object.assign(row, q.value)); }
        if (table === 'products') data = data.map((row) => ({ ...row,
          product_variants: row.product_variants || db.product_variants.filter((v) => v.product_id === row.id),
          product_media: row.product_media || db.product_media.filter((m) => m.product_id === row.id) }));
        resolve({ data: structuredClone(data), error: null });
      } };
    return q;
  }
  window.db = db;
  window.DokePortfolioComposer = { shrink: async (file) => file };
  window.adjustStockInDatabase = (stock) => { db.products[0].product_variants[0].stock = stock; };
  window.DokeSupabase = { getClient: () => ({
    auth: { getSession: async () => ({ data: { session: { user: { id: viewer } } } }) },
    from: query,
    rpc: async (name, args) => {
      if (name !== 'can_sell_products') log.push([name, args]);
      if (name === 'set_product_variant_stock') {
        const product = db.products.find((p) => p.product_variants?.some((v) => v.id === args.p_variant_id));
        if (!product || product.seller_id !== viewer) return { error: new Error('DOKE_PRODUCT_NOT_ALLOWED') };
        const variant = product.product_variants.find((v) => v.id === args.p_variant_id);
        if (variant.stock !== args.p_expected_stock) return { error: new Error('DOKE_STOCK_CHANGED') };
        variant.stock = args.p_stock;
      }
      return offline ? { data: null, error: new Error('sem conexão') } : { data: seller, error: null };
    },
    storage: { from: () => ({
      upload: async (p) => { log.push(['upload', p]); await window.hold; return { error: failUpload ? new Error('falhou') : null }; },
      remove: async (p) => { log.push(['remove', p]); return { error: null }; },
      createSignedUrls: async () => ({ data: [] })
    }) }
  }) };
}

(async () => {
  const server = http.createServer((request, response) => {
    const url = request.url.split('?')[0];
    const html = url === '/lista.html' ? LIST : url === '/vender-produto.html' ? FORM()
      : url === '/perfil-profissional.html' ? 'perfil' : null;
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
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.route((u) => !u.href.startsWith(origin), (route) => route.abort());
    await page.goto(origin + url);
    await page.evaluate(fake, options);
    for (const script of scripts) await page.addScriptTag({ url: origin + '/assets/js/' + script });
    return page;
  };
  const openForm = async (options, width, query = '') => {
    const page = await open('/vender-produto.html' + query, options,
      ['components/profile-products.js', 'components/product-view.js', 'components/submit-dialog.js', 'components/forms/form-guided-progress.js', 'pages/vender-produto.js'], width);
    await page.evaluate(() => { window.DokePortfolioComposer = { shrink: async (file) => file }; });
    // O que é só de vender ou só de alugar fica escondido de verdade, não só marcado.
    await page.waitForTimeout(100);
    assert.deepStrictEqual(await page.evaluate(() => [...document.querySelectorAll('[data-rent-only], [data-sale-only]')]
      .filter((element) => element.hidden && getComputedStyle(element).display !== 'none').map((element) => element.tagName + ' ' + element.textContent.trim().slice(0, 40))), [], 'escondidos aparecendo');
    return page;
  };
  const next = (page) => page.locator('[data-step-next]').click();
  const stepShown = (page) => page.locator('[data-step-panel]:visible').getAttribute('data-step-panel');
  const fill = async (page, price) => {
    await page.getByLabel('Nome do produto').fill('Bolo de pote');
    await page.getByLabel('Descrição').fill('Bolo caseiro de chocolate.');
    await next(page);
    await page.getByLabel('Preço (R$)').fill(price);
    await page.getByLabel('Cidade', { exact: true }).fill('Salvador');
    await page.getByLabel('UF').fill('ba');
    await next(page);
  };
  const pickPhoto = async (page) => {
    await page.locator('[data-product-files]').setInputFiles(PHOTO);
    await next(page);
  };
  const publish = (page) => page.getByRole('button', { name: 'Publicar' }).click();
  const log = (page) => page.evaluate(() => window.log);
  try {
    // Sem conexão: botão para tentar de novo. Quando o motivo não é a conexão, tentar não ajuda e o botão não aparece.
    let page = await openForm({ viewer: 'dono', offline: true });
    const retry = page.locator('[data-product-blocked]').getByRole('button', { name: 'Tentar novamente' });
    assert.strictEqual(await page.locator('[data-product-blocked-message]').textContent(), 'Não foi possível conferir sua conta.');
    await Promise.all([page.waitForNavigation(), retry.click()]);
    await page.close();
    page = await openForm({ viewer: '' });
    assert.strictEqual(await page.locator('[data-product-blocked]').isVisible(), true);
    assert.strictEqual(await page.locator('[data-product-retry]').isVisible(), false);
    await page.close();

    // Erro de preenchimento: nada é gravado e o cursor vai ao campo.
    page = await openForm({ viewer: 'dono' });
    assert.strictEqual(await page.evaluate(() => [window.KontratProfileProducts.cents('1.234,50'),
      window.KontratProfileProducts.cents('35'), Number.isNaN(window.KontratProfileProducts.cents('abc'))].join()), '123450,3500,true');
    await next(page);
    assert.strictEqual(await stepShown(page), '1');
    assert.match(await page.locator('[data-step-error="1"]').textContent(), /nome ao produto/);
    await fill(page, '0,50');
    assert.strictEqual(await stepShown(page), '2');
    assert.match(await page.locator('[data-step-error="2"]').textContent(), /pelo menos R\$ 1,00/);
    assert.strictEqual(await page.evaluate(() => document.activeElement.name), 'price');
    await page.getByLabel('Preço (R$)').fill('12,90');
    await next(page);
    assert.strictEqual(await stepShown(page), '3');
    await next(page);
    assert.match(await page.locator('[data-step-error="3"]').textContent(), /pelo menos uma foto/);
    assert.strictEqual((await log(page)).length, 0);

    // A revisão mostra o que foi digitado antes de enviar.
    await pickPhoto(page);
    assert.strictEqual(await stepShown(page), '4');
    assert.match(await page.locator('[data-preview-ad]').textContent(), /Bolo de pote.*12,90.*@maria.*Retirada.*Salvador.*Descrição/s);
    assert.strictEqual(await page.locator('[data-preview-ad] .product-view__seller').evaluate((node) => node.inert), true);
    assert.strictEqual(await page.locator('[data-preview-ad]').getByRole('button', { name: 'Comprar' }).isDisabled(), true);
    assert.strictEqual(await page.locator('[data-preview-ad] img').isVisible(), true);
    assert.strictEqual(await page.locator('[data-product-form]').locator('xpath=ancestor::section[1]').locator('[data-guided-count]').textContent(), '4 de 4');
    if (shots) await page.screenshot({ path: shots + '/produto-pagina.png', fullPage: true });

    // Sucesso: grava e volta ao perfil.
    await page.evaluate(() => { window.DokeFormAutosave = { clear: () => sessionStorage.setItem('log', JSON.stringify(window.log)) }; });
    await page.evaluate(() => { window.hold = new Promise((go) => { window.release = go; }); });
    await publish(page);
    await page.getByText('Enviando a foto…').waitFor();
    assert.strictEqual(await page.locator('[data-submit-state] .doke-loading-spinner').isVisible(), true);
    // Enquanto envia, Esc não fecha a janela.
    await page.keyboard.press('Escape');
    assert.strictEqual(await page.locator('[data-submit-state]').evaluate((node) => node.open), true);
    assert.strictEqual(await page.locator('[data-step-back]').isDisabled(), true);
    if (shots) await page.screenshot({ path: shots + '/enviando.png' });
    await page.evaluate(() => window.release());
    await page.getByText('Produto enviado para análise').waitFor();
    assert.strictEqual(await page.locator('[data-submit-state] .doke-success-check').isVisible(), true);
    if (shots) await page.screenshot({ path: shots + '/enviado.png' });
    await page.getByRole('link', { name: 'Acompanhar no perfil' }).click();
    await page.waitForURL('**/perfil-profissional.html#profile-products');
    const saved = JSON.parse(await page.evaluate(() => sessionStorage.getItem('log')));
    assert.deepStrictEqual(saved.map((e) => e[0] === 'insert' ? 'insert ' + e[1] : e[0]),
      ['insert products', 'insert product_variants', 'upload', 'insert product_media']);
    assert.strictEqual(saved[0][2][0].state, 'BA');
    assert.strictEqual(saved[1][2][0].price_cents, 1290);
    await page.close();

    // Falha na foto: o produto é desfeito.
    page = await openForm({ viewer: 'dono', failUpload: true }, 390);
    await fill(page, '10');
    await pickPhoto(page);
    if (shots) await page.screenshot({ path: shots + '/produto-celular.png', fullPage: true });
    await publish(page);
    await page.getByText('Não foi possível salvar').waitFor();
    assert.ok((await log(page)).some((e) => e[0] === 'delete' && e[1] === 'products'));
    await page.close();

    // Vindo da aba Aluguel, o formulário já abre em "Alugar".
    page = await openForm({ viewer: 'dono' }, 390, '?tipo=aluguel');
    await page.locator('[data-product-mode] [data-mode="rent"][aria-pressed="true"]').waitFor();
    assert.strictEqual(await page.locator('[data-product-title]').textContent(), 'Alugar um item');
    await page.close();

    // Sem perfil profissional: não vende, mas pode alugar.
    page = await openForm({ viewer: 'cliente', seller: false }, 390);
    await page.locator('[data-product-mode]').waitFor();
    const sale = page.getByRole('button', { name: 'Vender', exact: true });
    const rent = page.getByRole('button', { name: 'Alugar', exact: true });
    assert.strictEqual(await sale.isDisabled(), true);
    assert.strictEqual(await rent.getAttribute('aria-pressed'), 'true');
    assert.match(await page.locator('[data-mode-note]').textContent(), /perfil profissional/);
    assert.strictEqual(await page.locator('[data-product-title]').textContent(), 'Alugar um item');
    if (shots) await page.screenshot({ path: shots + '/aluguel-passo1.png' });
    await page.getByLabel('Nome do produto').fill('Furadeira de impacto');
    await page.getByLabel('Descrição').fill('Furadeira com maleta e brocas.');
    await next(page);
    assert.strictEqual(await page.getByLabel('Preço (R$)').isVisible(), false);
    assert.strictEqual(await page.getByLabel('Eu entrego na minha cidade').isVisible(), false);
    await page.getByLabel('Preço por dia (R$)').fill('35');
    await page.getByLabel('Cidade', { exact: true }).fill('Salvador');
    await page.getByLabel('UF').fill('ba');
    await next(page);
    assert.match(await page.locator('[data-step-error="2"]').textContent(), /caução/);
    await page.getByLabel('Caução (R$)').fill('150');
    // Semana e mês são opcionais, mas não podem sair mais caros que as diárias.
    await page.getByLabel('Por semana (R$, opcional)').fill('300');
    await next(page);
    assert.match(await page.locator('[data-step-error="2"]').textContent(), /7 diárias/);
    await page.getByLabel('Por semana (R$, opcional)').fill('180');
    await next(page);
    await pickPhoto(page);
    assert.match(await page.locator('[data-preview-ad]').textContent(), /35,00.*por dia.*180,00 por semana.*Caução de.*150,00/s);
    assert.doesNotMatch(await page.locator('[data-preview-ad]').textContent(), /Esgotado|disponíveis/);
    if (shots) await page.screenshot({ path: shots + '/aluguel-previa.png', fullPage: true });
    await page.evaluate(() => { window.DokeFormAutosave = { clear: () => { window.sentLog = window.log; } }; });
    await publish(page);
    await page.getByText('Item enviado para análise').waitFor();
    const rented = await page.evaluate(() => window.sentLog);
    assert.deepStrictEqual(rented.map((e) => e[0] === 'insert' ? 'insert ' + e[1] : e[0]), ['insert products', 'upload', 'insert product_media']);
    const item = rented[0][2][0];
    assert.deepStrictEqual([item.rental_week_cents, item.rental_month_cents], [18000, null]);
    assert.deepStrictEqual([item.mode, item.rental_day_cents, item.rental_deposit_cents, item.offers_pickup, item.offers_delivery], ['rent', 3500, 15000, true, false]);
    assert.strictEqual(await page.locator('[data-submit-state] a').textContent(), 'Ver anúncio');
    await page.close();

    // Conta pausada continua sem anunciar nada.
    page = await openForm({ viewer: 'cliente', seller: false, pauses: [{ user_id: 'cliente', lifted_at: null }] });
    await page.locator('[data-product-blocked]').waitFor();
    assert.strictEqual(await page.locator('[data-product-form]').isVisible(), false);
    await page.close();

    // Na lista e na loja o item de aluguel mostra o preço por dia, sem estoque.
    page = await open('/lista.html', { viewer: 'dono', rows: [{ id: 'furadeira', seller_id: 'dono', name: 'Furadeira', mode: 'rent', rental_day_cents: 3500,
      rental_deposit_cents: 15000, offers_pickup: true, city: 'Salvador', review_status: 'approved', paused: false, product_variants: [], product_media: [] }] },
      ['components/profile-products.js', 'components/store-card.js']);
    await page.evaluate(() => window.KontratProfileProducts.mount('dono'));
    const own = page.locator('.profile-products__item');
    await own.waitFor();
    assert.match(await own.textContent(), /35,00 por dia/);
    assert.doesNotMatch(await own.textContent(), /Estoque|Esgotado|Sem preço/);
    const inStore = await page.evaluate(() => window.KontratStoreCard.create(window.db.products[0], new Map()).textContent);
    assert.match(inStore, /Aluguel.*35,00 por dia/s);
    assert.doesNotMatch(inStore, /Esgotado/);
    await page.close();

    const row = (id, review_status, paused) => ({ id, seller_id: 'dono', name: id, review_status, paused,
      product_variants: [{ id: 'v', label: 'Único', price_cents: 500, stock: 1, sort_order: 0 }], product_media: [] });
    // Uma venda enquanto a pessoa edita: a quantidade antiga não volta.
    for (const typed of [null, '9']) {
      const edit = await openForm({ viewer: 'dono', rows: [{ ...row('vendendo', 'approved', false), name: 'Bolo de pote', description: 'Feito no dia, de chocolate.', category_id: 'comidas', city: 'Vitória', state: 'ES', district: 'Centro', offers_pickup: true,
        product_variants: [{ id: 'v', product_id: 'vendendo', label: 'Único', price_cents: 500, stock: 5, sort_order: 0 }], product_media: [{ id: 'm', sort_order: 0 }] }] }, 1280, '?produto=vendendo');
      assert.strictEqual(await edit.locator('[name=stock]').getAttribute('data-autosave'), 'off', 'o rascunho não guarda a quantidade já salva');
      await next(edit);
      await edit.locator('[name=price]').fill('6,00');
      if (typed) await edit.locator('[name=stock]').fill(typed);
      await edit.evaluate(() => { window.db.products[0].product_variants[0].stock = 3; });
      await next(edit);
      await next(edit);
      await edit.getByRole('button', { name: /^Salvar/ }).click();
      if (typed) {
        await edit.getByText('Uma venda mudou a quantidade').waitFor();
        assert.deepStrictEqual((await log(edit)).filter((e) => e[0] === 'update'), [], 'nada é salvo');
      } else {
        await edit.locator('[data-submit-state] .doke-success-check').waitFor();
        assert.deepStrictEqual((await log(edit)).find((e) => e[1] === 'product_variants')[2], { price_cents: 600 }, 'só o que mudou');
      }
      assert.strictEqual(await edit.evaluate(() => window.db.products[0].product_variants[0].stock), 3);
      await edit.close();
    }
    // Produto de outra pessoa não abre para editar.
    page = await openForm({ viewer: 'outro', rows: [row('aprovado', 'approved', false)] }, 1280, '?produto=aprovado');
    await page.locator('[data-product-blocked]').waitFor();
    await page.close();

    // Pediram ajustes: o motivo aparece, o desconto tem limite e salvar reenvia para a análise.
    const back = { ...row('ajustar', 'changes_requested', false), category_id: 'comidas', description: 'Feito em casa, sob encomenda.',
      city: 'Salvador', state: 'BA', offers_pickup: true, offers_delivery: false, review_reason: 'Troque a foto por uma real.',
      product_media: [{ id: 'm', sort_order: 0 }] };
    page = await openForm({ viewer: 'dono', rows: [back] }, 390, '?produto=ajustar');
    assert.match(await page.locator('[data-product-review]').textContent(), /O que ajustar: Troque a foto/);
    await next(page);
    await page.locator('[name=discount]').fill('95');
    await next(page);
    assert.match(await page.locator('[data-step-error="2"]').textContent(), /0 a 90%/);
    await page.locator('[name=discount]').fill('10');
    await page.locator('[name=price]').fill('6,00');
    await next(page);
    await next(page);
    assert.match(await page.locator('[data-preview-ad] .product-view__price').textContent(), /5,40.*6,00-10%/);
    await page.evaluate(() => window.adjustStockInDatabase(0));
    await page.evaluate(() => { window.DokeFormAutosave = { clear: () => sessionStorage.setItem('log', JSON.stringify(window.log)) }; });
    await page.getByRole('button', { name: 'Salvar e reenviar' }).click();
    await page.locator('[data-submit-state] .doke-success-check').waitFor();
    await page.keyboard.press('Escape');
    await page.waitForURL('**/perfil-profissional.html#profile-products');
    const resent = JSON.parse(await page.evaluate(() => sessionStorage.getItem('log')));
    assert.strictEqual(resent.find((e) => e[0] === 'update' && e[1] === 'products')[2].discount_percent, 10);
    assert.deepStrictEqual(resent.find((e) => e[0] === 'update' && e[1] === 'product_variants')[2], { price_cents: 600 });
    assert.strictEqual(resent.some((e) => e[0] === 'set_product_variant_stock'), false);
    assert.deepStrictEqual(resent.at(-1), ['resubmit_product', { p_id: 'ajustar' }]);
    await page.close();

    // Visitante: não publica e só vê o que está à venda.
    page = await open('/lista.html', { viewer: 'outro', rows: [row('aprovado', 'approved', false), row('analise', 'pending', false), row('parado', 'approved', true)] },
      ['components/profile-products.js']);
    await page.evaluate(() => window.KontratProfileProducts.mount('dono'));
    assert.strictEqual(await page.locator('[data-product-add]').isDisabled(), true);
    assert.deepStrictEqual(await page.locator('.profile-products__item strong').allTextContents(), ['aprovado']);
    assert.strictEqual(await page.locator('.profile-products__actions').count(), 0);
    await page.close();

    // Aviso e pausa aparecem só para quem vende; aviso antigo ou já liberado não conta.
    const day = (ago) => new Date(Date.now() - ago * 86400000).toISOString();
    for (const [viewer, pauses, expected] of [['dono', [], /Aviso 1 de 3/], ['dono', [{ user_id: 'dono', lifted_at: null }], /estão pausados/], ['outro', [{ user_id: 'dono', lifted_at: null }], null]]) {
      page = await open('/lista.html', { viewer, rows: [row('aprovado', 'approved', false)], pauses,
        penalties: [{ user_id: 'dono', created_at: day(1) }, { user_id: 'dono', created_at: day(120) }, { user_id: 'dono', created_at: day(2), lifted_at: day(1) }] }, ['components/profile-products.js']);
      await page.evaluate(() => window.KontratProfileProducts.mount('dono'));
      const text = await page.locator('[data-profile-products]').textContent();
      if (expected) assert.match(text, expected);
      else assert.doesNotMatch(text, /pausad|Aviso/);
      await page.close();
    }
    page = await openForm({ viewer: 'dono', seller: false, pauses: [{ user_id: 'dono', lifted_at: null }] });
    await page.getByText('Seus produtos estão pausados.').waitFor();
    await page.close();

    // Dono: linha com selo, estoque e o menu de pausar e apagar.
    page = await open('/lista.html', { viewer: 'dono', rows: [row('analise', 'pending', false)] }, ['components/profile-products.js']);
    await page.evaluate(() => window.KontratProfileProducts.mount('dono'));
    assert.match(await page.locator('.profile-products__item').textContent(), /Em análise · só você vê.*5,00.*analise.*Estoque.*Editar/);
    // Estoque muda no cartão e para em zero.
    await page.getByRole('button', { name: 'Tirar uma unidade' }).click();
    await page.waitForFunction(() => document.querySelector('.profile-products__stock strong').textContent === '0');
    assert.strictEqual(await page.getByRole('button', { name: 'Tirar uma unidade' }).isDisabled(), true);
    assert.strictEqual(await page.getByRole('menuitem', { name: 'Apagar' }).isVisible(), false);
    await page.getByRole('button', { name: 'Mais ações: analise' }).click();
    assert.strictEqual(await page.getByRole('menuitem', { name: 'Apagar' }).isVisible(), true);
    await page.keyboard.press('Escape');
    assert.strictEqual(await page.getByRole('menuitem', { name: 'Pausar' }).isVisible(), false);
    // Os botões do cartão também não passam por cima de uma venda.
    await page.close();
    page = await open('/lista.html', { viewer: 'dono', rows: [{ ...row('vitrine', 'approved', false), product_variants: [{ id: 'v', label: 'Único', price_cents: 500, stock: 5, sort_order: 0 }] }] }, ['components/profile-products.js']);
    await page.evaluate(() => window.KontratProfileProducts.mount('dono'));
    await page.locator('.profile-products__stock strong').waitFor();
    await page.evaluate(() => { window.db.products[0].product_variants[0].stock = 2; });
    await page.getByRole('button', { name: 'Somar uma unidade' }).click();
    await page.getByText('Uma venda mudou a quantidade').waitFor();
    assert.strictEqual(await page.locator('.profile-products__stock strong').textContent(), '2');
    assert.strictEqual(await page.evaluate(() => window.db.products[0].product_variants[0].stock), 2);
    console.log('Profile products: PASS');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
