// Comparar propostas: só com duas ou mais esperando decisão; mais barata primeiro; erro ou visitante não mostra nada.
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'pedidos.html'), 'utf8');
assert.ok(html.includes('data-compare-proposals') && html.includes('components/compare-proposals.js'), 'Pedidos não carrega a comparação.');
const PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/assets/css/pages/pedidos-foundation.css"><link rel="stylesheet" href="/assets/css/components/compare-proposals.css">
<div class="compare-slot" data-compare-proposals hidden></div>`;

function fake({ viewer, orders, budgets, fail, approved = [] }) {
  window.went = [];
  window.DokeNavigate = (address) => window.went.push(address);
  const db = { orders, budgets, user_profiles: [{ user_id: 'p1', username: 'joao' }, { user_id: 'p2', username: 'maria' }] };
  const query = (table) => {
    const tests = [];
    const q = { select: () => q, order: () => q,
      eq: (k, v) => { tests.push((r) => r[k] === v); return q; },
      in: (k, v) => { tests.push((r) => v.includes(r[k])); return q; },
      then: (resolve, reject) => (fail ? reject(new Error('fora do ar')) : resolve({ data: db[table].filter((r) => tests.every((t) => t(r))), error: null })) };
    return q;
  };
  window.DokeSupabase = { getClient: () => ({ auth: { getSession: async () => ({ data: { session: viewer ? { user: { id: viewer } } : null } }) }, from: query,
    rpc: async (name, args) => ({ data: approved.includes(args.p_order_id) ? { budgetId: 'x' } : null, error: null }) }) };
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
    const tab = await browser.newPage({ viewport: { width, height: 844 } });
    await tab.goto(origin + '/');
    await tab.evaluate(fake, data);
    await tab.addScriptTag({ url: origin + '/assets/js/components/compare-proposals.js' });
    await tab.waitForTimeout(250);
    return tab;
  };
  const order = (id, professional_id) => ({ id, title: 'Pintura ' + id, professional_id, client_id: 'eu', status: 'quoted' });
  const budget = (order_id, amount_cents, extra) => ({ order_id, amount_cents, details: null, declined_at: null, status: 'sent', valid_until: null, ...extra });
  const data = { viewer: 'eu', orders: [order('a', 'p1'), order('b', 'p2')],
    budgets: [budget('a', 30000, { details: { included: 'Duas demãos', material: 'incluso', days: 1, excluded: 'Massa' } }), budget('b', 20000)] };
  try {
    for (const width of [1280, 390]) {
      const tab = await open(data, width);
      await tab.getByRole('button', { name: 'Comparar 2 propostas' }).click();
      const text = await tab.locator('dialog').textContent();
      assert.match(text, /@maria.*200,00.*Não informado.*@joao.*300,00.*Duas demãos.*Incluso.*1 dia.*Massa/s);
      assert.strictEqual(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      if (process.env.SHOTS) await tab.screenshot({ path: process.env.SHOTS + '/comparar-' + width + '.png' });
      await tab.getByRole('button', { name: 'Abrir conversa' }).first().click();
      assert.deepStrictEqual(await tab.evaluate(() => window.went), ['mensagens.html?order=b']);
      await tab.locator('dialog').waitFor({ state: 'detached' });
      await tab.close();
    }
    const hidden = [
      { ...data, viewer: null },
      { ...data, fail: true },
      { ...data, orders: [order('a', 'p1')] },
      // Uma recusada não conta.
      { ...data, budgets: [budget('a', 30000), budget('b', 20000, { declined_at: '2026-01-01' })] },
      // Aprovada (ainda sem pagar) e vencida não contam.
      { ...data, approved: ['a'] },
      { ...data, budgets: [budget('a', 30000), budget('b', 20000, { valid_until: '2026-01-01' })] },
      // Pedido de outra pessoa não entra.
      { ...data, viewer: 'outra' }
    ];
    for (const variant of hidden) {
      const tab = await open(variant);
      assert.strictEqual(await tab.locator('[data-compare-proposals]').isVisible(), false);
      await tab.close();
    }
    console.log('Compare proposals: PASS');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
