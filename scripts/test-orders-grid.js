'use strict';
// Pedidos: uma coluna no celular, duas no tablet e no computador, e os ícones do cabeçalho no tablet.
// Os dados simulam o banco; nada sai deste computador. SHOTS=<pasta> guarda as imagens.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
const id = (n) => `aaaaaaa${n}-1111-4111-8111-111111111111`;
const CLIENT = id(1), PRO = id(2);
const at = (minute) => new Date(Date.UTC(2026, 11, 23, 15, minute)).toISOString();
const orders = ['requested', 'quoted', 'in_progress', 'completed', 'cancelled'].map((status, n) => ({ id: `aaaaaaa3-1111-4111-8111-${String(n).padStart(12, '0')}`, external_id: `p${n}`, client_id: CLIENT, professional_id: PRO, title: 'Pintura de residências', description: 'Pintar a sala e dois quartos, com massa corrida.', status, city: 'Salvador', state: 'BA', metadata: { serviceImage: '/assets/img/kontrat-favicon.png' }, created_at: at(n), updated_at: at(n) }));
const tables = {
  orders,
  user_profiles: [{ user_id: CLIENT, username: 'ana' }, { user_id: PRO, username: 'carlos' }],
  users: [{ id: CLIENT, name: 'Ana', role: 'client', status: 'active', account_status: 'active' }]
};

const fake = ({ me, tables }) => {
  localStorage.setItem('doke.auth.session.v1', JSON.stringify({ user: { id: me.id, name: me.name, role: me.role }, token: 'x', expiresAt: Date.now() + 9e9 }));
  const user = { id: me.id, email: 'x@exemplo.test', app_metadata: { role: me.role }, user_metadata: { name: me.name }, created_at: '2026-01-01' };
  const session = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 36000, expires_at: Math.floor(Date.now() / 1000) + 36000, user };
  const query = (name) => {
    let rows = (tables[name] || []).slice(); let one = false;
    const proxy = new Proxy({}, { get: (_t, key) => {
      if (key === 'then') return (ok, no) => Promise.resolve({ data: one ? rows[0] || null : JSON.parse(JSON.stringify(rows)), error: null, count: rows.length }).then(ok, no);
      return (column, value) => {
        if (key === 'eq' && rows.length && column in rows[0]) rows = rows.filter((row) => String(row[column]) === String(value));
        if (key === 'in' && rows.length && column in rows[0]) rows = rows.filter((row) => value.includes(row[column]));
        if (key === 'single' || key === 'maybeSingle') one = true;
        return proxy;
      };
    } });
    return proxy;
  };
  const channel = { on: () => channel, subscribe: () => channel, unsubscribe() {}, track() {}, send() {} };
  const client = {
    auth: { getSession: async () => ({ data: { session }, error: null }), getUser: async () => ({ data: { user }, error: null }), refreshSession: async () => ({ data: { session, user }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    from: query, rpc: () => query('_'), channel: () => channel, removeChannel() {}, functions: { invoke: async () => ({ data: null, error: null }) },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }) }) }
  };
  window.supabase = { createClient: () => client };

};

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const failures = [];
  const check = (ok, message) => { if (!ok) failures.push(message); };
  try {
    for (const [width, height, columns] of [[390, 844, 1], [820, 1180, 2], [1180, 820, 2], [1440, 900, 2]]) {
      const size = `${width}x${height}`;
      const touch = width < 1200;
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, locale: 'pt-BR' });
      await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
      await context.addInitScript(fake, { me: { id: CLIENT, name: 'Ana', role: 'client' }, tables });
      const page = await context.newPage();
      await page.goto(`${base}/pedidos.html`);
      await page.locator('.orders-list .order-card:visible').first().waitFor({ timeout: 15000 });
      await page.waitForTimeout(800);
      if (width < 600) {
        // As abas começam na margem dos cartões e o filtro, na mesma linha, termina nela.
        const edges = await page.evaluate(() => {
          const box = (q) => document.querySelector(q).getBoundingClientRect();
          const card = box('.orders-list > .order-card');
          return [Math.round(box('.orders-kind > *').left - card.left), Math.round(box('.orders-head [data-orders-quick-filters]').right - card.right)];
        });
        assert.ok(edges.every((gap) => Math.abs(gap) <= 1), 'abas e filtro na margem dos cartões: ' + edges);
      }
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `pedidos_${size}.png`) });
      const state = await page.evaluate(() => {
        const cards = [...document.querySelectorAll('.orders-list .order-card')].filter((card) => card.getClientRects().length).map((card) => card.getBoundingClientRect());
        const alerts = [...document.querySelectorAll('.app-header--orders .home-side-meta__alert')].filter((node) => node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden').map((node) => node.getAttribute('aria-label'));
        return { columns: new Set(cards.map((r) => Math.round(r.left))).size, cards: cards.length, alerts, overflow: document.documentElement.scrollWidth > innerWidth };
      });
      check(state.cards >= 3, `${size}: ${state.cards} cartões`);
      check(state.columns === columns, `${size}: ${state.columns} coluna(s), esperado ${columns}`);
      check(!state.overflow, `${size}: passa da largura`);
      if (width > 560) for (const name of ['Suporte', 'Notificações']) check(state.alerts.includes(name), `${size}: sem o ícone ${name}`);
      // O cartão de serviço tem o mesmo desenho do de produto e aluguel.
      const wrong = await page.evaluate(() => [...document.querySelectorAll('.orders-list .order-card')].filter((card) => card.getClientRects().length).flatMap((card) => {
        const seen = (selector) => [...card.querySelectorAll(selector)].filter((node) => node.getClientRects().length);
        const text = (selector) => seen(selector).map((node) => node.textContent.trim()).join('|');
        const status = card.dataset.status;
        return [
          text('.order-card__top .orders-product__chip') ? '' : 'sem selo',
          text('.order-card__top .orders-product__muted') ? '' : 'sem a pessoa no canto',
          seen('.orders-product__photo').length === 1 ? '' : 'sem a foto',
          seen('.orders-product__photo').some((node) => Math.round(node.getBoundingClientRect().width) !== 56 || Math.round(node.getBoundingClientRect().height) !== 56) ? 'foto ' + seen('.orders-product__photo').map((node) => Math.round(node.getBoundingClientRect().width)).join() + ' em vez de 56' : '',
          /^Total(R\$|A combinar)/.test(seen('.orders-product__total').map((node) => node.textContent.replace(/\s+(?=R|A)|^\s+|\s+$/g, '')).join('').replace(/\s*(R\$|A combinar)/, '$1')) ? '' : 'sem total: ' + text('.orders-product__total'),
          seen('.order-card__identity').length ? 'bolinha com inicial' : '',
          card.dataset.needsYou !== 'true' && seen('.order-card__note, .order-card__next-action').length ? 'aviso repetido' : '',
          seen('.order-card__actions .doke-btn--primary').length <= 1 ? '' : 'mais de um botão principal',
          seen('.order-card__actions .doke-btn--tonal, .order-card__actions .doke-btn--primary').length === seen('.order-card__actions .doke-btn').length ? '' : 'botão fora do padrão',
          seen('.order-card__actions .doke-btn--ghost').length ? 'botão com contorno' : ''
        ].filter(Boolean).map((problem) => status + ': ' + problem);
      }));
      check(!wrong.length, `${size}: ${[...new Set(wrong)].join('; ')}`);
      // No detalhe, "O que fazer" continua ocupando a linha inteira.
      await page.locator('.orders-list .order-card:visible [data-order-open="details"]').first().click();
      await page.waitForTimeout(400);
      const scope = await page.evaluate(() => { const node = document.querySelector('.orders-detail-row [data-detail-scope]'); return node ? getComputedStyle(node).gridColumnStart + ' / ' + getComputedStyle(node).gridColumnEnd : ''; });
      check(scope === '1 / -1', `${size}: "O que fazer" em ${scope || 'lugar nenhum'}`);
      await context.close();
    }
    assert.deepEqual(failures, []);
    console.log('PASS Pedidos: colunas e cabeçalho por tamanho de tela');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error.message); process.exit(1); });
