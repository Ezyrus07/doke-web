// Banco lento no celular: os anúncios da home demoram, mas aparecem em vez do aviso de erro.
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

// Anúncios em 3,4 s e perfis em 2,4 s, os tempos medidos no registro do staging.
const slowSupabase = () => {
  const service = {
    id: 'aaaaaaa7-1111-4111-8111-000000000001', owner_id: 'aaaaaaa2-1111-4111-8111-000000000002',
    professional_id: 'aaaaaaa2-1111-4111-8111-000000000002', title: 'Pintura de casa', status: 'published',
    moderation_status: 'approved', price_cents: 26000, city: 'Salvador', state: 'BA', metadata: {}, service_media: [],
    created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z'
  };
  const query = (table) => {
    const delay = { services: 3400, user_profiles: 2400 }[table] || 0;
    const proxy = new Proxy({}, {
      get: (_target, key) => (key === 'then'
        ? (done, fail) => new Promise((ready) => setTimeout(ready, delay))
          .then(() => ({ data: table === 'services' ? [service] : [], error: null }))
          .then(done, fail)
        : () => proxy)
    });
    return proxy;
  };
  const channel = { on: () => channel, subscribe: () => channel, unsubscribe() {} };
  const client = {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      getUser: async () => ({ data: { user: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } })
    },
    from: query, rpc: () => query('rpc'), channel: () => channel, removeChannel() {},
    functions: { invoke: async () => ({ data: null, error: null }) },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }) }) }
  };
  window.supabase = { createClient: () => client };
};

(async () => {
  const server = http.createServer((request, response) => {
    const name = decodeURIComponent(request.url.split('?')[0]);
    const file = path.join(root, name === '/' ? 'inicio.html' : name);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      response.writeHead(404);
      return response.end();
    }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, done));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true });
    await context.route((url) => !url.href.startsWith(origin), (route) => route.abort());
    await context.addInitScript(slowSupabase);
    const page = await context.newPage();
    await page.goto(origin + '/inicio.html');
    // Enquanto espera, o esqueleto tem o tamanho do cartão que vai substituí-lo.
    const box = (selector) => page.locator(selector).first().evaluate((node) => {
      const rect = node.getBoundingClientRect();
      return { left: Math.round(rect.left), width: Math.round(rect.width), height: Math.round(rect.height) };
    });
    await page.waitForTimeout(1500);
    const skeleton = await box('.doke-page-hydration-skeleton__home-grid--featured > *');
    await page.waitForTimeout(7500);
    const card = await box('[data-home-list="featured-services"] > *');
    assert.deepStrictEqual([skeleton.left, skeleton.width], [card.left, card.width]);
    assert.ok(Math.abs(skeleton.height - card.height) <= 8, `altura ${skeleton.height} x ${card.height}`);
    const state = await page.evaluate(() => ({
      cards: document.querySelectorAll('[data-home-list="featured-services"] > *').length,
      error: [...document.querySelectorAll('[data-home-rail-feedback="featured-services"]')].some((node) => !node.hidden)
    }));
    assert.deepStrictEqual(state, { cards: 1, error: false });
    console.log('Home slow catalog: PASS');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
