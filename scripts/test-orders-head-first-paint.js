// Pedidos: o cabeçalho (lados, Carteira e nome das abas) já nasce completo junto do esqueleto,
// sem esperar os scripts da lista. Abrindo direto e navegando por dentro do site.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
const LATE = /\/(pedidos|orders-products|product-orders|rental-box)\.js/;

const head = (page) => page.evaluate(() => {
  const shown = (selector) => Boolean(document.querySelector(selector)?.getClientRects().length);
  return {
    lados: shown('[data-orders-side]'),
    carteira: shown('[data-orders-wallet]'),
    marcado: document.querySelector('[data-orders-side] [aria-current="page"]')?.textContent || '',
    aba: document.querySelector('[data-orders-kind-label]')?.textContent || ''
  };
});

const CASES = [
  ['professional', '?aba=vendas', { lados: true, carteira: true, marcado: 'Me pediram', aba: 'Vendas e aluguéis' }],
  ['professional', '', { lados: true, carteira: false, marcado: 'Eu pedi', aba: 'Compras e aluguéis' }],
  ['client', '', { lados: false, carteira: false, marcado: 'Eu pedi', aba: 'Compras e aluguéis' }]
];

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
  const open = async (role) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'pt-BR' });
    await context.route('**/*', (route) => route.request().url().startsWith(base) ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
    await context.addInitScript((value) => {
      localStorage.setItem('doke.auth.session.v1', JSON.stringify({ user: { id: 'u1', name: 'Ana', role: value }, provider: 'supabase', token: 'x', expiresAt: Date.now() + 9e9 }));
    }, role);
    return context;
  };
  try {
    for (const [role, query, expected] of CASES) {
      // Direto: nada dos scripts da lista chegou ainda.
      let context = await open(role);
      let page = await context.newPage();
      await page.route((url) => LATE.test(url.pathname), () => {});
      await page.goto(base + '/pedidos.html' + query, { waitUntil: 'commit' });
      await page.locator('[data-orders-kind]').waitFor({ state: 'attached' });
      await page.waitForTimeout(800);
      await page.evaluate(() => { document.querySelector('.doke-document-preloader')?.remove(); document.documentElement.removeAttribute('data-auth-guard'); document.body.style.visibility = 'visible'; });
      assert.deepEqual(await head(page), expected, 'direto, ' + role + ' ' + query);
      await context.close();

      // Por dentro do site: a tela de Pedidos entra antes dos scripts dela.
      context = await open(role);
      page = await context.newPage();
      await page.route((url) => LATE.test(url.pathname), () => {});
      await page.goto(base + '/inicio.html');
      await page.waitForTimeout(2500);
      await page.evaluate((target) => { window.__mesma = true; window.DokeNavigate(target); }, 'pedidos.html' + query);
      await page.locator('[data-orders-kind]').waitFor({ state: 'attached', timeout: 15000 });
      assert.equal(await page.evaluate(() => window.__mesma), true, 'navegou sem recarregar');
      if (process.env.SHOTS && query) await page.screenshot({ path: process.env.SHOTS + '/pedidos-carregando.png' });
      assert.deepEqual(await head(page), expected, 'por dentro, ' + role + ' ' + query);
      await context.close();
    }
    console.log('PASS cabeçalho de Pedidos completo desde o início');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
