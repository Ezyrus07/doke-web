// Produtos do perfil: publicar (sucesso), erros sem deixar resto e visitante sem permissão.
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
const PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="/assets/css/pages/profile-foundation.css">
<link rel="stylesheet" href="/assets/css/components/overlays/system-dialog.css">
<body class="profile-page-shell" style="padding:16px">
<section id="profile-products"><button class="doke-btn doke-btn--primary" data-product-add disabled>Vender um produto</button>
<div data-profile-products></div></section>`;

// Banco de mentira, só o que a tela usa.
function fake({ viewer, rows = [], failUpload = false }) {
  const log = window.log = [];
  const db = { products: rows, product_categories: [{ id: 'comidas', name: 'Comidas e doces' }], product_variants: [], product_media: [] };
  function query(table) {
    const q = { op: 'select', filters: [], value: null,
      select() { return q; }, order() { return q; },
      eq(key, value) { q.filters.push([key, value]); return q; },
      insert(value) { q.op = 'insert'; q.value = value; return q; },
      update(value) { q.op = 'update'; q.value = value; return q; },
      delete() { q.op = 'delete'; return q; },
      then(resolve) {
        const match = (row) => q.filters.every(([k, v]) => row[k] === v);
        if (q.op === 'insert') { const list = [].concat(q.value); log.push(['insert', table, list]);
          db[table].push(...list.map((row) => ({ paused: false, review_status: 'pending', ...row }))); }
        if (q.op === 'delete') { log.push(['delete', table]); db[table] = db[table].filter((row) => !match(row)); }
        if (q.op === 'update') { log.push(['update', table, q.value]); db[table].filter(match).forEach((row) => Object.assign(row, q.value)); }
        let data = db[table].filter(match);
        if (table === 'products') data = data.map((row) => ({ ...row,
          product_variants: row.product_variants || db.product_variants.filter((v) => v.product_id === row.id),
          product_media: row.product_media || db.product_media.filter((m) => m.product_id === row.id) }));
        resolve({ data, error: null });
      } };
    return q;
  }
  window.DokePortfolioComposer = { shrink: async (file) => file };
  window.DokeSupabase = { getClient: () => ({
    auth: { getSession: async () => ({ data: { session: { user: { id: viewer } } } }) },
    from: query,
    storage: { from: () => ({
      upload: async (p) => { log.push(['upload', p]); return { error: failUpload ? new Error('falhou') : null }; },
      remove: async (p) => { log.push(['remove', p]); return { error: null }; },
      createSignedUrls: async () => ({ data: [] })
    }) }
  }) };
}

(async () => {
  const server = http.createServer((request, response) => {
    const url = request.url.split('?')[0];
    if (url === '/t.html') { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return response.end(PAGE); }
    const file = path.join(root, decodeURIComponent(url));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const shots = process.env.SHOTS;
  const open = async (options, width = 1100) => {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.goto(origin + '/t.html');
    await page.addScriptTag({ url: origin + '/assets/js/ui/system-dialog.js' });
    await page.evaluate(fake, options);
    await page.addScriptTag({ url: origin + '/assets/js/components/profile-products.js' });
    await page.evaluate(() => window.KontratProfileProducts.mount('dono'));
    return page;
  };
  const fill = async (page, price) => {
    await page.click('[data-product-add]');
    await page.getByLabel('Nome do produto').fill('Bolo de pote');
    await page.getByLabel('Descrição').fill('Bolo caseiro de chocolate.');
    await page.getByLabel('Preço (R$)').fill(price);
    await page.getByLabel('Cidade').fill('Salvador');
    await page.getByLabel('UF').fill('ba');
    await page.locator('input[type=file]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('x') });
  };
  const publish = (page) => page.getByRole('button', { name: 'Publicar' }).click();
  try {
    let page = await open({ viewer: 'dono' });
    assert.strictEqual(await page.evaluate(() => [window.KontratProfileProducts.cents('1.234,50'),
      window.KontratProfileProducts.cents('35'), Number.isNaN(window.KontratProfileProducts.cents('abc'))].join()), '123450,3500,true');

    // Erro de preenchimento: nada é gravado.
    await fill(page, '0,50');
    await publish(page);
    assert.match(await page.locator('dialog [role=status]').textContent(), /pelo menos R\$ 1,00/);
    assert.strictEqual(await page.evaluate(() => window.log.length), 0);
    if (shots) await page.screenshot({ path: shots + '/produto-form.png' });

    // Sucesso.
    await page.getByLabel('Preço (R$)').fill('12,90');
    await publish(page);
    await page.locator('.profile-products__item').waitFor();
    const log = await page.evaluate(() => window.log);
    assert.deepStrictEqual(log.map((e) => e[0] + ' ' + (e[0] === 'insert' ? e[1] : '')).map((s) => s.trim()),
      ['insert products', 'insert product_variants', 'upload', 'insert product_media']);
    assert.strictEqual(log[0][2][0].state, 'BA');
    assert.strictEqual(log[1][2][0].price_cents, 1290);
    assert.match(await page.locator('.profile-products__item').textContent(), /Bolo de pote.*12,90.*Em análise/s);
    if (shots) await page.screenshot({ path: shots + '/produto-lista.png' });
    await page.close();

    // Falha na foto: o produto é desfeito.
    page = await open({ viewer: 'dono', failUpload: true }, 390);
    await fill(page, '10');
    if (shots) await page.screenshot({ path: shots + '/produto-celular.png', fullPage: true });
    await publish(page);
    await page.getByText('Não foi possível salvar').waitFor();
    assert.ok((await page.evaluate(() => window.log)).some((e) => e[0] === 'delete' && e[1] === 'products'));
    await page.close();

    // Visitante: não publica e só vê o que está à venda.
    const row = (id, review_status, paused) => ({ id, seller_id: 'dono', name: id, review_status, paused,
      product_variants: [{ id: 'v', label: 'Único', price_cents: 500, stock: 1, sort_order: 0 }], product_media: [] });
    page = await open({ viewer: 'outro', rows: [row('aprovado', 'approved', false), row('analise', 'pending', false), row('parado', 'approved', true)] });
    assert.strictEqual(await page.locator('[data-product-add]').isDisabled(), true);
    assert.deepStrictEqual(await page.locator('.profile-products__item strong').allTextContents(), ['aprovado']);
    assert.strictEqual(await page.locator('.profile-products__actions').count(), 0);
    console.log('Profile products: PASS');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
