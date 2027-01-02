'use strict';
// Perfil: na primeira visita, o anel da reputação e a linha dela aparecem junto com o nome, sem um segundo desenho.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
const id = (n) => `aaaaaaa${n}-1111-4111-8111-111111111111`;
const CLIENT = id(1), PRO = id(2);
const tables = {
  users: [{ id: PRO, name: 'Pessoa A', role: 'professional', status: 'active', account_status: 'active' }, { id: CLIENT, name: 'Ana Souza', role: 'client', status: 'active', account_status: 'active' }],
  user_profiles: [{ user_id: CLIENT, username: 'ana', display_name: 'Ana Souza' }, { user_id: PRO, username: 'pessoaa', display_name: 'Pessoa A', bio: 'Apresentação', city: 'Santos', state: 'SP' }],
  public_profile_role_projection: [{ user_id: CLIENT, role: 'client' }, { user_id: PRO, role: 'professional' }],
  public_professional_profile_projection: [{ user_id: PRO, status: 'active', setup_status: 'active', verification_status: 'verified', short_bio: 'Apresentação', completed_orders_count: 3, reviews_count: 4, average_rating: 4.8, created_at: '2026-07-10T12:00:00Z' }],
  professional_profiles: [{ id: PRO, user_id: PRO, status: 'active', setup_status: 'active', verification_status: 'verified' }],
  services: [{ id: id(5), external_id: id(5), professional_id: PRO, provider_id: PRO, title: 'Pintura de casas', status: 'active', category: 'Pintura', metadata: {}, created_at: '2026-12-01T12:00:00Z' }]
};

const fake = ({ me, tables }) => {
  localStorage.setItem('doke.auth.session.v1', JSON.stringify({ user: me, provider: 'supabase', token: 'x', expiresAt: Date.now() + 9e9 }));
  const user = { id: me.id, email: 'x@exemplo.test', app_metadata: { role: me.role }, user_metadata: { name: me.name }, created_at: '2026-01-01' };
  const session = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 36000, expires_at: Math.floor(Date.now() / 1000) + 36000, user };
  const query = (name, fixed) => {
    let slow = 0;
    let rows = (tables[name] || []).slice(); let one = false;
    const proxy = new Proxy({}, { get: (_t, key) => {
      if (key === 'then') return (ok, no) => new Promise((done) => setTimeout(done, slow)).then(() => ({ data: fixed || (one ? rows[0] || null : JSON.parse(JSON.stringify(rows))), error: null, count: rows.length })).then(ok, no);
      return (column, value) => {
        // Só a leitura da linha de confiança demora, como na primeira visita.
        if (key === 'select' && String(column).includes('average_rating, created_at')) slow = 2500;
        if (key === 'eq' && rows.length && column in rows[0]) rows = rows.filter((row) => String(row[column]) === String(value));
        if (key === 'in' && rows.length && column in rows[0]) rows = rows.filter((row) => value.includes(row[column]));
        if (key === 'single' || key === 'maybeSingle') one = true;
        return proxy;
      };
    } });
    return proxy;
  };
  const channel = { on: () => channel, subscribe: () => channel, unsubscribe() {}, track() {}, send() {} };
  window.supabase = { createClient: () => ({
    auth: { getSession: async () => ({ data: { session }, error: null }), getUser: async () => ({ data: { user }, error: null }), refreshSession: async () => ({ data: { session, user }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    from: (name) => query(name), rpc: (name) => query('_', name === 'follow_counts' ? { followers: 12, following: 3 } : null),
    channel: () => channel, removeChannel() {}, functions: { invoke: async () => ({ data: null, error: null }) },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }) }) }
  }) };
};

// Guarda o que havia na tela no primeiro quadro em que o nome de verdade apareceu.
const watch = () => {
  const look = () => {
    const title = document.querySelector('.profile-heading h1');
    if (title && title.getClientRects().length && getComputedStyle(title).visibility !== 'hidden') {
      const line = document.querySelector('.profile-heading [data-trust-line]');
      window.__primeiro = {
        linha: line && line.getClientRects().length ? line.querySelector('[data-reputation]')?.textContent || '' : '',
        anel: document.querySelector('[data-trust-line]').dataset.trustPhoto && document.querySelector(document.querySelector('[data-trust-line]').dataset.trustPhoto)?.dataset.reputation || ''
      };
      return;
    }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
};

const CASES = [
  ['perfil-profissional.html', { id: PRO, name: 'Pessoa A', role: 'professional' }],
  ['perfil.html?id=' + PRO, { id: CLIENT, name: 'Ana Souza', role: 'client' }]
];
const EXPECTED = { linha: 'Reputação ótima', anel: '5' };

(async () => {
  const server = http.createServer((request, response) => {
    const file = path.join(root, decodeURIComponent(request.url.split('?')[0]).slice(1) || 'inicio.html');
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const open = async (me) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 850 }, locale: 'pt-BR' });
    await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
    await context.addInitScript(fake, { me, tables });
    return { context, page: await context.newPage() };
  };
  const first = async (page) => {
    await page.waitForFunction(() => window.__primeiro, null, { timeout: 20000 });
    return page.evaluate(() => window.__primeiro);
  };
  try {
    for (const [url, me] of CASES) {
      let { context, page } = await open(me);
      await page.addInitScript(watch);
      await page.goto(base + '/' + url);
      assert.deepEqual(await first(page), EXPECTED, 'direto: ' + url);
      await context.close();

      ({ context, page } = await open(me));
      await page.goto(base + '/inicio.html');
      await page.waitForTimeout(2500);
      await page.evaluate((target) => { window.__mesma = true; window.DokeNavigate(target); }, url);
      await page.waitForFunction(() => location.pathname.includes('perfil'));
      await page.evaluate(watch);
      assert.deepEqual(await first(page), EXPECTED, 'por dentro: ' + url);
      assert.equal(await page.evaluate(() => window.__mesma), true, 'navegou sem recarregar');
      await context.close();
    }
    console.log('PASS reputação do perfil já no primeiro desenho');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
