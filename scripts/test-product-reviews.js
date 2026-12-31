'use strict';
// A avaliação do produto tem o mesmo desenho da avaliação do serviço: resumo com a nota e um cartão por pessoa.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const settings = fs.readFileSync(path.join(ROOT, 'scripts/test-settings-address.js'), 'utf8').replace(/\r\n/g, '\n');
const fake = new Function('return (' + settings.slice(settings.indexOf('const fake = ') + 13, settings.indexOf('\nconst saved = ')).trim().replace(/;$/, '') + ')')();
const ME = '11111111-1111-4111-8111-111111111111';
const SELLER = '22222222-2222-4222-8222-222222222222';
const PRODUCT = '33333333-3333-4333-8333-333333333333';
const rows = `products: [{ id: '${PRODUCT}', seller_id: '${SELLER}', category_id: 'comidas', name: 'Bolo de pote', description: 'Feito no dia, bem recheado.', price_cents: 1500, stock: 3, mode: 'sale', review_status: 'approved', paused: false, offers_pickup: true, offers_delivery: false, city: 'Recife', state: 'PE', product_media: [], product_variants: [], created_at: '2026-01-01' }],
  product_reviews: [
    { id: 'r1', reviewer_id: me, rating: 5, comment: 'Chegou fresco e <b>gostoso</b>.', photos: [], created_at: '2026-03-02', removed_at: null },
    { id: 'r2', reviewer_id: '${SELLER}', rating: 4, comment: '', photos: [], created_at: '2026-03-01', removed_at: null },
    { id: 'r3', reviewer_id: me, rating: 1, comment: 'ocultada', photos: [], created_at: '2026-02-01', removed_at: '2026-02-02' }], user_profiles:`;
const store = new Function('return (' + String(fake).replace('user_profiles:', () => rows) + ')')();

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(ROOT, decodeURIComponent(request.url.split('?')[0]).slice(1));
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.webp': 'image/webp' }[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    for (const width of [390, 1366]) {
      const context = await browser.newContext({ viewport: { width, height: 800 } });
      await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
      await context.addInitScript(store, { me: ME, logged: true });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(base + '/produto.html?id=' + PRODUCT);
      const area = page.locator('#avaliacoes');
      await area.locator('.profile-reviews-item').first().waitFor({ timeout: 10000 });
      await page.evaluate(() => document.querySelector('.doke-document-preloader')?.remove());
      assert.equal(await area.locator('.profile-reviews-item').count(), 2, 'a ocultada pela equipe não aparece');
      assert.equal(await area.locator('.profile-reviews-summary__score > strong').textContent(), '4,5');
      assert.match(await area.locator('.profile-reviews-summary__score').textContent(), /2 avaliações/);
      const first = area.locator('.profile-reviews-item').first();
      assert.match(await first.textContent(), /Compra verificada/);
      assert.equal(await first.locator('.profile-reviews-item__text').textContent(), 'Chegou fresco e <b>gostoso</b>.', 'o comentário é texto, não código');
      // Só dá para denunciar a avaliação de outra pessoa.
      assert.equal(await first.locator('.product-view__report').count(), 0);
      assert.equal(await area.locator('.profile-reviews-item').nth(1).locator('.product-view__report').count(), 1);
      assert.notEqual(await first.evaluate((node) => getComputedStyle(node).backgroundColor), 'rgba(0, 0, 0, 0)');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
      if (process.argv[2]) { await area.scrollIntoViewIfNeeded(); await page.screenshot({ path: process.argv[2] + '/avaliacao-produto-' + width + '.png' }); }
      assert.deepEqual(errors, []);
      await context.close();
    }
    console.log('PASS avaliação do produto igual à do serviço');
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections();
  }
})().catch((error) => { console.error(error); process.exit(1); });
