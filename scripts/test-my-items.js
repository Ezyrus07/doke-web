// Meus itens no perfil: à venda e para alugar, a situação de cada aluguel e a agenda no cartão.
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png' };
const PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/assets/css/pages/profile-foundation.css">
<link rel="stylesheet" href="/assets/css/components/rental-box.css">
<body class="profile-page-shell" style="padding:16px">
<section id="profile-products"><button class="doke-btn doke-btn--primary" data-product-add disabled>Anunciar item</button>
<div data-profile-products></div></section>`;
const SCRIPTS = ['core/order-turn.js', 'components/profile-products.js', 'components/rental-calendar.js', 'components/rental-box.js'];
const isoDay = (ahead) => new Date(Date.now() + ahead * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const short = (ahead) => isoDay(ahead).slice(8, 10) + '/' + isoDay(ahead).slice(5, 7);

const item = (id, mode) => ({ id, seller_id: 'dono', name: id, mode, review_status: 'approved', paused: false, city: 'Salvador', offers_pickup: true,
  rental_day_cents: mode === 'rent' ? 3000 : null, product_media: [],
  product_variants: mode === 'rent' ? [] : [{ id: 'v-' + id, label: 'Único', price_cents: 500, stock: 2, sort_order: 0 }] });
const rental = (id, productId, status, from, to, extra) => ({ id, product_id: productId, owner_id: 'dono', renter_id: 'ana', status,
  starts_on: isoDay(from), ends_on: isoDay(to), ...extra });

function fake({ viewer, rows, requests = [], failRequests = false }) {
  const db = { products: rows, rental_requests: requests, rental_blocked_days: [], seller_penalties: [], seller_suspensions: [] };
  window.log = [];
  const query = (table) => {
    const tests = [];
    const q = { select: () => q, order: () => q, limit: () => q,
      eq: (k, v) => { tests.push((r) => r[k] === v); return q; },
      in: (k, v) => { tests.push((r) => v.includes(r[k])); return q; },
      then: (resolve) => {
        if (table === 'rental_requests') { window.log.push(['read', table]); if (failRequests) return resolve({ data: null, error: { message: 'fora do ar' } }); }
        resolve({ data: (db[table] || []).filter((r) => tests.every((t) => t(r))).map((r) => structuredClone(r)), error: null });
      } };
    return q;
  };
  window.DokeSupabase = { getClient: () => ({
    auth: { getSession: async () => ({ data: { session: viewer ? { user: { id: viewer } } : null } }) },
    from: query,
    storage: { from: () => ({ createSignedUrls: async () => ({ data: [] }) }) },
    rpc: async (name, args) => {
      if (name !== 'sync_rentals') window.log.push([name, args]);
      return { data: null, error: null };
    }
  }) };
}

// A página do dono carrega o que a agenda precisa.
const profile = fs.readFileSync(path.join(root, 'perfil-profissional.html'), 'utf8');
for (const part of ['components/rental-calendar.js', 'components/rental-box.js', 'components/rental-box.css']) assert.ok(profile.includes(part), 'perfil: ' + part);
assert.ok(profile.includes('Meus itens'), 'perfil: o título é Meus itens');

(async () => {
  const server = http.createServer((request, response) => {
    const url = decodeURIComponent(request.url.split('?')[0]);
    if (url === '/itens.html') { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return response.end(PAGE); }
    const file = path.join(root, url);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const open = async (options, width = 390) => {
    const tab = await browser.newPage({ viewport: { width, height: 900 } });
    await tab.route((u) => !u.href.startsWith(origin), (route) => route.abort());
    await tab.goto(origin + '/itens.html');
    await tab.evaluate(fake, options);
    for (const script of SCRIPTS) await tab.addScriptTag({ url: origin + '/assets/js/' + script });
    await tab.evaluate(() => window.KontratProfileProducts.mount('dono'));
    await tab.locator('.profile-products__item').first().waitFor();
    return tab;
  };
  const rows = [item('Bolo', 'sale'), item('Furadeira', 'rent'), item('Escada', 'rent'), item('Betoneira', 'rent')];
  const requests = [
    rental('r1', 'Furadeira', 'accepted', -1, 3, { paid_at: '2026-01-01T00:00:00Z' }),
    rental('r2', 'Furadeira', 'requested', 10, 11),
    rental('r3', 'Escada', 'accepted', 5, 7, { paid_at: '2026-01-01T00:00:00Z' }),
    // Sem pagamento e com o prazo vencido não segura o item.
    rental('r4', 'Betoneira', 'accepted', 2, 4, { pay_by: '2026-01-01T00:00:00Z' })
  ];
  try {
    const tab = await open({ viewer: 'dono', rows, requests });
    const card = (name) => tab.locator('.profile-products__item', { hasText: name });
    const sale = tab.getByRole('button', { name: 'À venda', exact: true });
    const rent = tab.getByRole('button', { name: 'Para alugar', exact: true });
    assert.strictEqual(await sale.getAttribute('aria-pressed'), 'true');
    assert.match(await sale.getAttribute('class'), /is-active/);
    assert.strictEqual(await card('Bolo').isVisible(), true);
    assert.strictEqual(await card('Furadeira').isVisible(), false);
    await rent.click();
    assert.strictEqual(await rent.getAttribute('aria-pressed'), 'true');
    assert.strictEqual(await card('Bolo').isVisible(), false);
    assert.match(await card('Furadeira').textContent(), new RegExp('Alugado até ' + short(3)));
    const waiting = card('Furadeira').getByRole('link', { name: '1 pedido esperando' });
    assert.strictEqual(await waiting.getAttribute('href'), 'pedidos.html?aba=vendas&tipo=alugueis');
    assert.match(await card('Escada').textContent(), new RegExp('Reservado a partir de ' + short(5)));
    assert.match(await card('Betoneira').textContent(), /Sem aluguel no momento/);
    assert.strictEqual(await card('Betoneira').getByRole('link', { name: /esperando/ }).count(), 0);

    // A agenda abre no próprio cartão e o dia alugado não muda.
    const agenda = card('Furadeira').getByRole('button', { name: 'Agenda' });
    assert.strictEqual(await card('Furadeira').locator('.rental-calendar').isVisible(), false);
    await agenda.click();
    assert.strictEqual(await agenda.getAttribute('aria-expanded'), 'true');
    assert.strictEqual(await card('Furadeira').locator('[data-day="' + isoDay(0) + '"]').isDisabled(), true);
    const free = card('Furadeira').locator('[data-day="' + isoDay(8) + '"]');
    if (!await free.count()) await card('Furadeira').getByRole('button', { name: 'Próximo mês' }).click();
    await free.click();
    await card('Furadeira').locator('[data-day="' + isoDay(8) + '"].is-blocked').waitFor();
    assert.deepStrictEqual((await tab.evaluate(() => window.log)).filter((e) => e[0] === 'set_rental_blocked'),
      [['set_rental_blocked', { p_product_id: 'Furadeira', p_day: isoDay(8), p_blocked: true }]]);
    assert.strictEqual(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (process.env.SHOTS) {
      await tab.screenshot({ path: process.env.SHOTS + '/meus-itens-agenda.png', fullPage: true });
      await agenda.click();
      for (const [width, name] of [[390, 'celular'], [820, 'tablet'], [1280, 'computador']]) {
        await tab.setViewportSize({ width, height: 900 });
        await tab.screenshot({ path: process.env.SHOTS + '/meus-itens-' + name + '.png', fullPage: true });
      }
    }
    await tab.close();

    // Só um tipo: não há o que escolher.
    const single = await open({ viewer: 'dono', rows: [item('Furadeira', 'rent')] });
    assert.strictEqual(await single.getByRole('button', { name: 'À venda' }).count(), 0);
    assert.strictEqual(await single.locator('.profile-products__item').isVisible(), true);
    await single.close();

    // Visitante: sem agenda, situação ou leitura dos aluguéis.
    const visitor = await open({ viewer: 'ana', rows, requests });
    await visitor.getByRole('button', { name: 'Para alugar' }).click();
    assert.strictEqual(await visitor.getByRole('button', { name: 'Agenda' }).count(), 0);
    assert.strictEqual(await visitor.getByText('Sem aluguel no momento').count(), 0);
    assert.strictEqual((await visitor.evaluate(() => window.log)).length, 0);
    await visitor.close();

    // Os aluguéis falharam: os itens continuam e a falha é dita.
    const broken = await open({ viewer: 'dono', rows, failRequests: true });
    await broken.getByText('Não foi possível carregar os aluguéis.').waitFor();
    assert.strictEqual(await broken.locator('.profile-products__item').count(), 4);
    assert.strictEqual(await broken.getByText('Sem aluguel no momento').count(), 0);
    await broken.close();
    console.log('my items: ok');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
