// Faixa "Produtos" do início: aparece com o que está à venda; vazia ou com erro, fica escondida.
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const home = fs.readFileSync(path.join(root, 'inicio.html'), 'utf8');
// A seção de verdade, tirada do início.
const section = home.match(/<section class="home-products[\s\S]*?<\/section>/)[0];
const page = `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/assets/css/pages/home/products-row.css">${section}`;

(async () => {
  // Anúncios em destaque, vídeos, publicações, profissionais e só então produtos.
  const order = ['data-home-list-region="featured-services"', 'data-home-list-region="workers"', 'data-home-list-region="publications"',
    'data-home-list-region="professionals"', 'data-home-products hidden', 'data-home-list-region="more-services"'].map((mark) => home.indexOf(mark));
  assert.ok(order.every((at, i) => at > 0 && (!i || at > order[i - 1])), 'Ordem das faixas do início mudou.');

  const server = http.createServer((request, response) => {
    const url = request.url.split('?')[0];
    if (url === '/') { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return response.end(page); }
    const file = path.join(root, decodeURIComponent(url));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': file.endsWith('.css') ? 'text/css' : 'text/javascript' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const open = async (answer, search = '') => {
    const tab = await browser.newPage();
    await tab.goto(origin + '/' + search);
    await tab.evaluate((result) => {
      window.asked = [];
      const query = { select: () => query, order: () => query, limit: (n) => { window.asked.push(['limit', n]); return query; },
        eq: (k, v) => { window.asked.push([k, v]); return query; }, ilike: (k, v) => { window.asked.push([k, v]); return query; }, then: (ok) => ok(result) };
      window.DokeSupabase = { getClient: () => ({ from: () => query, storage: { from: () => ({ createSignedUrls: async () => ({ data: [] }) }) } }) };
    }, answer);
    for (const script of ['components/profile-products.js', 'components/store-card.js', 'pages/home/products-row.js']) {
      await tab.addScriptTag({ url: origin + '/assets/js/' + script });
    }
    await tab.waitForTimeout(200);
    return tab;
  };
  try {
    let tab = await open({ error: null, data: [{ id: 'bolo', seller_id: 'dono', name: 'Bolo', city: 'Salvador', offers_pickup: true,
      offers_delivery: false, product_media: [], product_variants: [{ price_cents: 1200, stock: 5, sort_order: 0 }] }] });
    assert.strictEqual(await tab.locator('[data-home-products]').isVisible(), true);
    assert.strictEqual(await tab.locator('.store-card a').getAttribute('href'), 'produto.html?id=bolo');
    // Só o que está à venda.
    assert.deepStrictEqual(await tab.evaluate(() => window.asked), [['review_status', 'approved'], ['paused', false], ['mode', 'sale'], ['limit', 10]]);
    await tab.close();
    // Faixa própria de aluguel: pede só aluguel e leva à aba dele.
    assert.ok(/data-products-mode="rent"[\s\S]*?Para alugar[\s\S]*?produtos\.html\?ver=aluguel/.test(home), 'Falta a faixa de aluguel no início.');
    for (const answer of [{ data: [], error: null }, { data: null, error: { message: 'fora do ar' } }]) {
      tab = await open(answer);
      assert.strictEqual(await tab.locator('[data-home-products]').isVisible(), false);
      await tab.close();
    }
    // Na busca, só o que combina com o termo; sem termo ou em outra aba da busca, nada.
    const found = { error: null, data: [{ id: 'bolo', seller_id: 'dono', name: 'Bolo', city: 'Salvador', offers_pickup: true,
      offers_delivery: false, product_media: [], product_variants: [{ price_cents: 1200, stock: 5, sort_order: 0 }] }] };
    const results = fs.readFileSync(path.join(root, 'resultados.html'), 'utf8');
    assert.ok(/data-home-products data-products-search/.test(results) && results.includes('pages/home/products-row.js'), 'A busca não carrega a faixa de produtos.');
    for (const [search, shown] of [['?q=50%25', true], ['', false], ['?q=bolo&type=workers', false]]) {
      tab = await open(found, search);
      await tab.locator('[data-home-products]').evaluate((node) => { node.removeAttribute('data-products-mode'); node.setAttribute('data-products-search', ''); node.hidden = true; delete node.querySelector('[data-home-products-track]').dataset.loaded; window.asked.length = 0; document.dispatchEvent(new CustomEvent('doke:route-ready')); });
      await tab.waitForTimeout(150);
      assert.strictEqual(await tab.locator('[data-home-products]').isVisible(), shown, search);
      if (shown) assert.deepStrictEqual(await tab.evaluate(() => window.asked[2]), ['name', '%50\\%%']);
      await tab.close();
    }
    // No anúncio de serviço, só o que a mesma pessoa vende; sem anúncio carregado, nada.
    const detail = fs.readFileSync(path.join(root, 'detalhe-anuncio.html'), 'utf8');
    assert.ok(/data-home-products data-products-seller/.test(detail) && detail.includes('pages/home/products-row.js'), 'O anúncio não carrega os produtos de quem anuncia.');
    tab = await open(found);
    await tab.locator('[data-home-products]').evaluate((node) => { node.removeAttribute('data-products-mode'); node.setAttribute('data-products-seller', ''); node.hidden = true; delete node.querySelector('[data-home-products-track]').dataset.loaded; window.asked.length = 0; document.dispatchEvent(new CustomEvent('doke:route-ready')); });
    await tab.waitForTimeout(150);
    assert.strictEqual(await tab.locator('[data-home-products]').isVisible(), false);
    await tab.evaluate(() => document.dispatchEvent(new CustomEvent('doke:detail-ad-hydrated', { detail: { service: { professionalId: 'dono' } } })));
    await tab.waitForTimeout(150);
    assert.strictEqual(await tab.locator('[data-home-products]').isVisible(), true);
    assert.deepStrictEqual(await tab.evaluate(() => window.asked[2]), ['seller_id', 'dono']);
    await tab.close();
    console.log('Home products row: PASS');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
