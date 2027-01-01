'use strict';
// Foto e vídeo de produto: publicar pelo item, "Ver produto" na publicação e cada busca com o que é seu.
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const html = read('perfil-profissional.html').replace(/<script[\s\S]*?<\/script>/g, '')
  .replace(/<section class="doke-document-preloader"[\s\S]*?<\/section>/, '');

// Banco falso: guarda os filtros; sem a coluna, devolve o erro do Postgres.
async function recent(options, { column = true } = {}) {
  const calls = [];
  const query = () => {
    let bad = false;
    const q = {
      select: () => q, order: () => q, eq: (c, v) => { calls.push(['eq', c, v]); return q; },
      is: (c, v) => { calls.push(['is', c, v]); bad ||= !column && c === 'product_id'; return q; },
      not: (c, o, v) => { calls.push(['not', c, o, v]); bad ||= !column && c === 'product_id'; return q; },
      limit: async () => (bad ? { error: { code: '42703' } } : { data: [] })
    };
    return q;
  };
  const window = { DokeSupabase: { getClient: () => ({ from: query }) } };
  vm.runInNewContext(read('assets/js/repositories/professional-portfolio-repository.js'), { window });
  await window.DokeProfessionalPortfolioRepository.listRecent(...options);
  return calls.map((call) => call.join());
}

(async () => {
  assert.deepStrictEqual(await recent([8]), ['is,product_id,'], 'o Início não mostra produto');
  assert.deepStrictEqual(await recent([8, undefined, { products: true, video: true }]), ['eq,has_video,true', 'not,product_id,is,'], 'a busca de Produtos só mostra produto');
  assert.deepStrictEqual(await recent([1, 'p1']), ['eq,id,p1'], 'pelo link abre qualquer publicação');
  assert.deepStrictEqual(await recent([8], { column: false }), ['is,product_id,'], 'sem a coluna no banco, o Início continua abrindo');
  await recent([8, undefined, { products: true }], { column: false }); // e a de Produtos fica vazia, sem erro

  const server = http.createServer((request, response) => {
    const url = decodeURIComponent(request.url.split('?')[0]);
    if (url === '/t.html') { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return response.end(html); }
    const file = path.join(root, url);
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': { '.js': 'text/javascript', '.css': 'text/css' }[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 780 } })).newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route((url) => !url.href.startsWith(origin), (route) => route.abort());
    await page.goto(origin + '/t.html');
    await page.evaluate(() => {
      document.documentElement.removeAttribute('data-auth-guard');
      const row = (id, name, extra) => ({ id, seller_id: 'eu', name, description: 'Descrição do item.', city: 'Salvador', state: 'BA', offers_pickup: true,
        review_status: 'approved', paused: false, mode: 'sale', product_media: [], product_variants: [{ id: 'v' + id, price_cents: 1000, stock: 2 }], ...extra });
      const rows = [row('bolo', 'Bolo', {}), row('torta', 'Torta', { review_status: 'pending' }), row('pao', 'Pão', { paused: true })];
      window.inserted = [];
      const chain = (table) => {
        const q = new Proxy({}, { get: (_, key) => {
          if (key === 'then') return (done) => done({ data: table === 'products' ? rows : [], error: null });
          if (key === 'insert') return async (value) => { window.inserted.push([table, value]); return { error: null }; };
          return () => q;
        } });
        return q;
      };
      const me = { id: 'eu' };
      window.DokeSupabase = { getClient: () => ({ from: chain, rpc: async () => ({ error: true }),
        auth: { getSession: async () => ({ data: { session: { user: me } } }), getUser: async () => ({ data: { user: me }, error: null }) },
        storage: { from: () => ({ upload: async () => ({}), createSignedUrls: async () => ({ data: [] }), remove: async () => ({}) }) } }) };
    });
    for (const file of ['ui/system-dialog', 'repositories/professional-portfolio-repository', 'repositories/publication-comments-repository', 'components/comment-panel', 'components/load-failed', 'pages/profile/portfolio-composer',
      'pages/profile/professional-portfolio', 'components/profile-products', 'components/publication-modal']) {
      await page.addScriptTag({ url: '/assets/js/' + file + '.js' });
    }
    // Vende, mas não é profissional verificado.
    await page.evaluate(async () => {
      window.DokeProfessionalPortfolio.setProfile('eu', { canPublish: false });
      await window.KontratProfileProducts.mount('eu');
    });
    const section = page.locator('#profile-products');
    await section.evaluate((node) => { for (let el = node; el; el = el.parentElement) { el.hidden = false; el.removeAttribute('inert'); el.style.display = 'block'; } });
    const entries = async (name) => {
      await page.getByRole('button', { name: 'Mais ações: ' + name }).click();
      const labels = await page.locator('.profile-products__popover:visible [role="menuitem"]').allTextContents();
      await page.keyboard.press('Escape');
      return labels;
    };
    assert.ok((await entries('Bolo')).includes('Publicar foto ou vídeo'), 'item aprovado pode ser publicado');
    assert.ok(!(await entries('Torta')).includes('Publicar foto ou vídeo'), 'em análise não');
    assert.ok(!(await entries('Pão')).includes('Publicar foto ou vídeo'), 'pausado não');

    const publish = async () => {
      const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 200; c.getContext('2d').fillRect(0, 0, 200, 200); return c.toDataURL('image/png').split(',')[1]; });
      await page.setInputFiles('input[name="media"]', { name: 'f.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
      await page.locator('[data-portfolio-next]').click();
    };
    await page.getByRole('button', { name: 'Mais ações: Bolo' }).click();
    await page.getByRole('menuitem', { name: 'Publicar foto ou vídeo' }).click();
    const dialog = page.locator('[data-portfolio-dialog]');
    await dialog.waitFor({ state: 'visible' });
    assert.ok((await dialog.textContent()).includes('Publicar sobre Bolo'), 'o título diz qual item');
    await publish();
    assert.ok(!(await dialog.textContent()).includes('Descrição do trabalho'), 'sem texto de serviço');
    await dialog.locator('textarea[name="description"]').fill('Saiu do forno');
    await dialog.getByRole('button', { name: 'Publicar', exact: true }).click();
    await page.waitForFunction(() => window.inserted.length === 1);
    const [table, value] = await page.evaluate(() => window.inserted[0]);
    assert.strictEqual(table, 'professional_portfolio_posts');
    assert.strictEqual(value.product_id, 'bolo');
    await dialog.waitFor({ state: 'hidden' });

    // Na publicação aberta, o produto fica a um toque.
    await page.evaluate(() => window.DokePublicationModal.open({ id: 'p', professional_id: 'x', description: 'Saiu do forno', product_id: 'bolo' }, {}));
    const link = page.locator('.doke-publication-modal a.doke-publication-product');
    assert.strictEqual(await link.getAttribute('href'), 'produto.html?id=bolo');
    assert.strictEqual(await link.textContent(), 'Ver produto');
    await page.evaluate(() => document.querySelector('.doke-publication-modal').remove());
    await page.evaluate(() => window.DokePublicationModal.open({ id: 'q', professional_id: 'x', description: 'Pintura' }, {}));
    assert.strictEqual(await page.locator('.doke-publication-modal a.doke-publication-product').count(), 0, 'serviço não tem');
    assert.deepStrictEqual(errors, []);
    console.log('PASS foto e vídeo de produto nas publicações');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
