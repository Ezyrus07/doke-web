'use strict';
// A janela fica no meio do que a pessoa vê: largura, contorno, teclado e etapas, na página real.
// Os dados simulam o banco; nada sai deste computador. SHOTS=<pasta> guarda as imagens.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
const CLIENT = '11111111-1111-4111-8111-111111111111';
const PRO = '22222222-2222-4222-8222-222222222222';
const SERVICE = '55555555-5555-4555-8555-555555555555';

const fake = ({ me, pro, service }) => {
  const at = new Date(Date.UTC(2026, 11, 23, 15)).toISOString();
  const user = { id: me, email: 'x@exemplo.test', app_metadata: {}, user_metadata: { name: 'Ana' }, created_at: at };
  const session = { access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 36000, expires_at: Math.floor(Date.now() / 1000) + 36000, user };
  const tables = {
    services: [{ id: service, external_id: 'svc1', professional_id: pro, title: 'Pintura de residências', description: 'Pintura interna.', category: 'Pintura', status: 'active', price_cents: 26000, price_type: 'fixed', city: 'Salvador', state: 'BA', created_at: at, updated_at: at, service_media: [], metadata: {} }],
    user_profiles: [{ user_id: pro, username: 'carlos' }],
    users: [{ id: me, name: 'Ana', role: 'client', status: 'active', account_status: 'active', email: user.email }]
  };
  const query = (name) => {
    let rows = (tables[name] || []).slice(); let one = false;
    const proxy = new Proxy({}, { get: (_t, key) => {
      if (key === 'then') return (ok, no) => Promise.resolve({ data: one ? rows[0] || null : JSON.parse(JSON.stringify(rows)), error: null, count: rows.length }).then(ok, no);
      return (column, value) => {
        if (key === 'eq' && rows.length && column in rows[0]) rows = rows.filter((row) => String(row[column]) === String(value));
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
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }), getPublicUrl: () => ({ data: { publicUrl: '' } }) }) }
  };
  window.supabase = { createClient: () => client };

  // O teclado do celular encolhe só a área visível; a página continua do mesmo tamanho.
  const area = new EventTarget();
  let keyboard = null;
  Object.defineProperties(area, {
    width: { get: () => innerWidth }, height: { get: () => keyboard?.height ?? innerHeight },
    offsetTop: { get: () => keyboard?.top ?? 0 }, offsetLeft: { get: () => 0 }, scale: { get: () => 1 }
  });
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: area });
  window.__keyboard = (next) => { keyboard = next; area.dispatchEvent(new Event('resize')); };
};

const read = () => {
  const dialog = document.querySelector('#budget-request-dialog');
  const box = (node) => { const r = node.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width }; };
  return {
    width: innerWidth,
    surface: box(dialog.querySelector('.budget-wizard-surface')),
    title: box(dialog.querySelector('.doke-modal-title')),
    next: box(dialog.querySelector('[data-step-next]')),
    outline: getComputedStyle(dialog).outlineStyle,
    steps: [...dialog.querySelectorAll('.doke-stepper__control')].map(box),
    body: getComputedStyle(dialog.querySelector('.doke-guided-modal-body')).gridTemplateColumns.split(' ').length
  };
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
  const check = (name, fn) => { try { fn(); } catch (error) { failures.push(`${name}: ${error.message.split('\n')[0]}`); } };
  try {
    for (const [width, height] of [[390, 844], [820, 1180], [1180, 820]]) {
      const size = `${width}x${height}`;
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, locale: 'pt-BR' });
      await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
      await context.addInitScript(fake, { me: CLIENT, pro: PRO, service: SERVICE });
      const page = await context.newPage();
      await page.goto(`${base}/detalhe-anuncio.html?serviceId=${SERVICE}`);
      await page.waitForFunction(() => window.KontratBudgetModal && window.Doke?.services?.accountAccess, null, { timeout: 15000 });
      await page.evaluate((id) => window.KontratBudgetModal.open(document.querySelector('button'), { id, status: 'active', ownerId: 'outra-pessoa' }), SERVICE);
      await page.locator('#budget-request-dialog [data-step-next]:not([disabled])').waitFor({ timeout: 15000 });

      const open = await page.evaluate(read);
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `modal_${size}.png`) });
      check(size, () => assert.ok(Math.abs(open.surface.left - (open.width - open.surface.right)) <= 1, `fora do centro: ${open.surface.left} à esquerda, ${open.width - open.surface.right} à direita`));
      check(size, () => assert.equal(open.outline, 'none', 'contorno em volta da janela'));
      check(size, () => assert.equal(open.body, 1, 'etapas na lateral'));
      check(size, () => assert.ok(open.steps.every((step) => Math.abs(step.top - open.steps[0].top) <= 1), 'etapas uma embaixo da outra'));

      // Os campos continuam mostrando onde está o foco.
      await page.keyboard.press('Tab');
      await page.locator('#budget-request-dialog textarea').focus();
      const ring = await page.locator('#budget-request-dialog textarea').evaluate((node) => getComputedStyle(node).outlineStyle);
      check(size, () => assert.notEqual(ring, 'none', 'campo sem foco visível'));

      const keyboard = { height: Math.round(height * 0.5), top: 90 };
      await page.evaluate((next) => window.__keyboard(next), keyboard);
      await page.waitForTimeout(200);
      const typing = await page.evaluate(read);
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `modal_${size}_teclado.png`) });
      const limit = keyboard.top + keyboard.height;
      check(size, () => assert.ok(typing.title.top >= keyboard.top, `título acima da área visível (${typing.title.top})`));
      check(size, () => assert.ok(typing.next.bottom <= limit, `botão atrás do teclado (${typing.next.bottom} > ${limit})`));

      // A janela do sistema usa a mesma leitura da área visível.
      await page.evaluate(() => { document.querySelector('#budget-request-dialog').close(); });
      await page.waitForFunction(() => window.DokeDialog);
      await page.evaluate(() => { window.DokeDialog.prompt('Qual o seu nome?', '', {}); });
      await page.evaluate((next) => window.__keyboard(next), keyboard);
      await page.waitForTimeout(200);
      const system = await page.locator('.doke-system-dialog:not([hidden]) .doke-system-dialog__surface').boundingBox();
      check(size, () => assert.ok(system.y >= keyboard.top && system.y + system.height <= limit, 'janela do sistema fora da área visível'));
      // O título dos detalhes recebe o foco sozinho; não é um controle.
      await page.keyboard.press('Tab');
      const titleRing = await page.evaluate(() => {
        const title = document.querySelector('.doke-system-dialog:not([hidden]) .doke-system-dialog__title');
        title.tabIndex = -1;
        title.focus();
        return getComputedStyle(title).outlineStyle;
      });
      check(size, () => assert.equal(titleRing, 'none', 'contorno no título'));
      await context.close();
    }
    assert.deepEqual(failures, []);
    console.log('PASS janelas no meio da área visível, sem contorno, com etapas no topo');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error.message); process.exit(1); });
