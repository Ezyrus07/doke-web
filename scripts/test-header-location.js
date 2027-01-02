// Cidade no topo do celular: aparece já na abertura da tela seguinte. Banco de mentira; nada sai deste computador.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
const ME = 'aaaaaaa1-1111-4111-8111-111111111111';

const fake = ({ me, address, fail, logged }) => {
  const account = { id: me, name: 'Ana', role: 'client' };
  if (logged) localStorage.setItem('doke.auth.session.v1', JSON.stringify({ user: account, provider: 'supabase', token: 'x', expiresAt: Date.now() + 9e9 }));
  const user = { id: me, email: 'x@exemplo.test', app_metadata: { role: 'client' }, user_metadata: { name: 'Ana' }, created_at: '2026-01-01' };
  const session = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 36000, expires_at: Math.floor(Date.now() / 1000) + 36000, user };
  const tables = {
    users: [{ id: me, name: 'Ana', role: 'client', status: 'active', account_status: 'active', settings: {} }],
    user_profiles: [{ user_id: me, username: 'ana', display_name: 'Ana Souza' }],
    delivery_addresses: address ? [{ user_id: me, ...address }] : []
  };
  window.__log = [];
  const query = (name) => {
    let rows = (tables[name] || []).slice(); let one = false; let write = null;
    const proxy = new Proxy({}, { get: (_t, key) => {
      if (key === 'then') return (ok, no) => {
        if (write && name === 'delivery_addresses') window.__log.push(write);
        const error = fail && name === 'delivery_addresses' && (fail === 'all' || write) ? { message: 'fora do ar' } : null;
        return Promise.resolve({ data: error ? null : one ? rows[0] || null : rows, error }).then(ok, no);
      };
      return (column, value) => {
        if (key === 'insert' || key === 'update') write = [key, column];
        if (key === 'eq' && rows.length && column in rows[0]) rows = rows.filter((row) => String(row[column]) === String(value));
        if (key === 'single' || key === 'maybeSingle') one = true;
        return proxy;
      };
    } });
    return proxy;
  };
  const channel = { on: () => channel, subscribe: () => channel, unsubscribe() {}, track() {}, send() {} };
  const current = logged ? session : null;
  window.supabase = { createClient: () => ({
    auth: { getSession: async () => ({ data: { session: current }, error: null }), getUser: async () => ({ data: { user: logged ? user : null }, error: null }), refreshSession: async () => ({ data: { session: current, user }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    from: query, rpc: () => query('_'), channel: () => channel, removeChannel() {}, functions: { invoke: async () => ({ data: { userId: me, user_id: me, profile: { displayName: 'Ana Souza', username: 'ana' }, user: { id: me, name: 'Ana', role: 'client', settings: {} }, settings: {} }, error: null }) },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }) }) }
  }) };
};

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
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'pt-BR' });
  await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
  await context.addInitScript(fake, { me: ME, logged: true });
  const LABEL = '.doke-mobile-shell__location-label';
  try {
    const page = await context.newPage();
    await page.goto(base + '/inicio.html');
    await page.waitForSelector(LABEL, { state: 'attached' });
    // O perfil chega do banco: o topo passa a mostrar a cidade.
    await page.evaluate((me) => window.Doke.setHeaderProfileLocation(me, { city: 'Salvador', state: 'BA' }), ME);
    await page.waitForFunction((q) => document.querySelector(q)?.textContent === 'Salvador, BA', LABEL);
    // Na tela seguinte a cidade já aparece, sem esperar o banco responder de novo.
    await page.goto(base + '/inicio.html');
    await page.waitForSelector(LABEL, { state: 'attached' });
    assert.equal(await page.locator(LABEL).textContent(), 'Salvador, BA');
    console.log('PASS cidade no topo já na abertura');
  } finally {
    await browser.close();
    server.close();
    server.closeAllConnections();
  }
})().catch((error) => { console.error(error); process.exit(1); });
