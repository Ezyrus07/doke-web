// No celular, o topo e a barra de baixo já são reservados no body: nada pode somar uma tela inteira por cima.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
const id = (n) => `aaaaaaa${n}-1111-4111-8111-111111111111`;
const CLIENT = id(1), PRO = id(2), ORDER = id(3), CONV = id(4);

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
  const handlers = {};
  const channel = {
    on: (type, filter, handler) => { handlers[type + ':' + filter.event] = handler; return channel; },
    subscribe: (done) => { setTimeout(() => done(window.__refuse ? 'CHANNEL_ERROR' : 'SUBSCRIBED'), 0); return channel; },
    presenceState: () => window.__peers || {}, track: async () => 'ok', send: async (message) => { window.__sent = (window.__sent || 0) + 1; (window.__log = window.__log || []).push(message.payload); return 'ok'; }, unsubscribe() {}
  };
  const silent = { on: () => silent, subscribe: () => silent, unsubscribe() {} };
  window.__emit = (name, payload) => handlers[name]?.({ payload });
  const client = {
    auth: { getSession: async () => ({ data: { session }, error: null }), getUser: async () => ({ data: { user }, error: null }), refreshSession: async () => ({ data: { session, user }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    from: query, rpc: (name) => name === 'peer_last_seen' ? Promise.resolve({ data: window.__seen || null, error: null })
      : name === 'touch_last_seen' ? Promise.resolve({ data: null, error: null }) : query('_'), channel: (topic, options) => { if (!topic.startsWith('doke:conversation:')) return silent; window.__topic = topic; window.__private = options.config.private; return channel; }, removeChannel() {}, functions: { invoke: async () => ({ data: null, error: null }) },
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
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const at = new Date().toISOString();
  const order = { id: ORDER, external_id: ORDER, client_id: CLIENT, professional_id: PRO, title: 'Pintura de residências', status: 'in_progress', created_at: at, updated_at: at, metadata: { clientName: 'Ana', professionalName: 'Carlos' } };
  const tables = {
    orders: [order],
    conversations: [{ id: CONV, external_id: CONV, order_id: ORDER, client_id: CLIENT, professional_id: PRO, status: 'active', metadata: {}, created_at: at, last_message_at: at, linked_order: order }],
    messages: [{ id: id(5), conversation_id: CONV, sender_id: PRO, message_type: 'text', body: 'Oi! Posso ir na sexta.', status: 'sent', metadata: {}, created_at: at }],
    user_profiles: [{ user_id: CLIENT, username: 'ana' }, { user_id: PRO, username: 'carlos' }],
    users: [{ id: CLIENT, name: 'Ana', role: 'client', status: 'active', account_status: 'active' }]
  };
  try {
    tables.products = []; tables.rental_requests = []; tables.product_orders = []; tables.orders = []; tables.rental_hidden = [];
    // Página com pouco conteúdo não pode rolar para uma área vazia.
    const context = await browser.newContext({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true, locale: 'pt-BR' });
    await context.route((url) => !url.href.startsWith(base), (route) => route.abort());
    await context.addInitScript(fake, { me: { id: CLIENT, name: 'Ana', role: 'client' }, tables });
    const extra = {};
    for (const name of ['pedidos', 'mensagens', 'notificacoes', 'novidades', 'comunidade', 'produtos', 'configuracoes']) {
      const page = await context.newPage();
      await page.goto(base + '/' + name + '.html');
      await page.waitForTimeout(3500);
      extra[name] = await page.evaluate(() => document.scrollingElement.scrollHeight - innerHeight);
      await page.close();
    }
    assert.deepStrictEqual(Object.entries(extra).filter(([, value]) => value > 1), [], 'sobra de rolagem no celular');
    console.log('Mobile scroll end: PASS');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
